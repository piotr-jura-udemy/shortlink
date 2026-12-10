"use server";

import { and, eq, lte } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { db } from "./db";
import { invitation, member, organization } from "./schema";
import { AuthError, requireSession } from "./session";
import { isSqliteUniqueConstraintError } from "./sqlite-errors";
import {
  INVITE_TTL_MS,
  inviteUrlFor,
  type TeamInvite,
} from "./team-invite-types";
import { canAssignRole, canManageMembers } from "./team-permissions";
import {
  acceptTeamInviteSchema,
  cancelTeamInviteSchema,
  createTeamInviteSchema,
} from "./team-schemas";
import { zodErrorMessage } from "./workspace-helpers";
import { switchWorkspace } from "./workspaces";

export type TeamInviteActionResult =
  | { success: true; invite: TeamInvite }
  | { success: false; error: string };

export type AcceptTeamInviteResult =
  | { success: true; organizationId: string }
  | { success: false; error: string };

type DbClient = Pick<typeof db, "select" | "insert" | "update">;

class InviteActionError extends Error {}

function authFailure(error: unknown): { success: false; error: string } {
  if (!(error instanceof AuthError)) {
    throw error;
  }
  return { success: false, error: error.message };
}

async function loadCallerMembership(
  client: DbClient,
  userId: string,
  organizationId: string,
): Promise<{ role: string; isPersonal: boolean } | null> {
  const rows = await client
    .select({
      role: member.role,
      isPersonal: organization.isPersonal,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(
      and(
        eq(member.userId, userId),
        eq(member.organizationId, organizationId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

function toInvite(row: {
  id: string;
  organizationId: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date;
  createdAt: Date;
}): TeamInvite {
  return {
    ...row,
    inviteUrl: inviteUrlFor(row.id),
  };
}

export async function createTeamInvite(
  input: unknown,
): Promise<TeamInviteActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = createTeamInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const { organizationId, email, role } = parsed.data;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
  const id = nanoid();

  let created: TeamInvite;
  try {
    created = await db.transaction(async (tx) => {
      const caller = await loadCallerMembership(
        tx,
        session.user.id,
        organizationId,
      );
      if (!caller) {
        throw new InviteActionError("Organization not found");
      }
      if (caller.isPersonal) {
        throw new InviteActionError("Personal workspaces cannot have invites");
      }
      if (!canManageMembers(caller.role)) {
        throw new InviteActionError(
          "You do not have permission to invite members",
        );
      }
      if (!canAssignRole(caller.role, role)) {
        throw new InviteActionError("You cannot assign that role");
      }

      // Free the pending unique slot when a prior invite has expired but is
      // still marked pending (list hides these; cancel would otherwise be stuck).
      await tx
        .update(invitation)
        .set({ status: "canceled" })
        .where(
          and(
            eq(invitation.organizationId, organizationId),
            eq(invitation.email, email),
            eq(invitation.status, "pending"),
            lte(invitation.expiresAt, now),
          ),
        );

      const [row] = await tx
        .insert(invitation)
        .values({
          id,
          organizationId,
          email,
          role,
          status: "pending",
          expiresAt,
          createdAt: now,
          inviterId: session.user.id,
        })
        .returning({
          id: invitation.id,
          organizationId: invitation.organizationId,
          email: invitation.email,
          role: invitation.role,
          status: invitation.status,
          expiresAt: invitation.expiresAt,
          createdAt: invitation.createdAt,
        });

      // INSERT … RETURNING always yields the row on success in SQLite.
      return toInvite(row!);
    });
  } catch (error) {
    if (error instanceof InviteActionError) {
      return { success: false, error: error.message };
    }
    if (isSqliteUniqueConstraintError(error)) {
      return {
        success: false,
        error: "A pending invite already exists for that email",
      };
    }
    throw error;
  }

  revalidatePath("/app");
  revalidatePath("/app/team");
  return { success: true, invite: created };
}

export async function cancelTeamInvite(
  input: unknown,
): Promise<TeamInviteActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = cancelTeamInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const { organizationId, invitationId } = parsed.data;

  const result = await db.transaction(async (tx) => {
    const caller = await loadCallerMembership(tx, session.user.id, organizationId);
    if (!caller) {
      return { success: false as const, error: "Organization not found" };
    }
    if (caller.isPersonal) {
      return {
        success: false as const,
        error: "Personal workspaces cannot have invites",
      };
    }
    if (!canManageMembers(caller.role)) {
      return {
        success: false as const,
        error: "You do not have permission to cancel invites",
      };
    }

    const updated = await tx
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.id, invitationId),
          eq(invitation.organizationId, organizationId),
          eq(invitation.status, "pending"),
        ),
      )
      .returning({
        id: invitation.id,
        organizationId: invitation.organizationId,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      });

    const row = updated[0];
    if (!row) {
      return { success: false as const, error: "Invitation not found" };
    }

    return { success: true as const, invite: toInvite(row) };
  });

  if (!result.success) {
    return { success: false, error: result.error };
  }

  revalidatePath("/app");
  revalidatePath("/app/team");
  return { success: true, invite: result.invite };
}

export async function acceptTeamInvite(
  input: unknown,
): Promise<AcceptTeamInviteResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = acceptTeamInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: zodErrorMessage(parsed.error) };
  }

  const token = parsed.data.token;
  const sessionEmail = session.user.email.trim().toLowerCase();

  const acceptResult = await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: invitation.id,
        organizationId: invitation.organizationId,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        isPersonal: organization.isPersonal,
      })
      .from(invitation)
      .innerJoin(organization, eq(invitation.organizationId, organization.id))
      .where(eq(invitation.id, token))
      .limit(1);

    const invite = rows[0];
    if (!invite) {
      return { success: false as const, error: "Invitation not found" };
    }
    if (invite.isPersonal) {
      return {
        success: false as const,
        error: "Personal workspaces cannot have invites",
      };
    }
    if (invite.status === "canceled") {
      return { success: false as const, error: "This invite was canceled" };
    }
    if (invite.status === "accepted" || invite.status === "rejected") {
      return { success: false as const, error: "This invite was already used" };
    }
    // After canceled/accepted/rejected, CHECK only allows pending.
    if (invite.expiresAt.getTime() <= Date.now()) {
      return { success: false as const, error: "This invite has expired" };
    }
    if (invite.email !== sessionEmail) {
      return {
        success: false as const,
        error: "Sign in with the invited email address to join",
      };
    }

    const existing = await tx
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.organizationId, invite.organizationId),
          eq(member.userId, session.user.id),
        ),
      )
      .limit(1);

    if (existing[0]) {
      await tx
        .update(invitation)
        .set({ status: "accepted" })
        .where(
          and(eq(invitation.id, invite.id), eq(invitation.status, "pending")),
        );
      return {
        success: true as const,
        organizationId: invite.organizationId,
      };
    }

    await tx.insert(member).values({
      id: nanoid(),
      organizationId: invite.organizationId,
      userId: session.user.id,
      role: invite.role,
      createdAt: new Date(),
    });

    await tx
      .update(invitation)
      .set({ status: "accepted" })
      .where(
        and(eq(invitation.id, invite.id), eq(invitation.status, "pending")),
      );

    return {
      success: true as const,
      organizationId: invite.organizationId,
    };
  });

  if (!acceptResult.success) {
    return { success: false, error: acceptResult.error };
  }

  // Membership + accepted status are already committed. Switching workspace is
  // best-effort — a failed switch must not look like a failed join (retry would
  // hit "already used").
  const switched = await switchWorkspace({
    organizationId: acceptResult.organizationId,
  });
  if (switched.success === false) {
    console.error("Joined team but could not switch active workspace", {
      organizationId: acceptResult.organizationId,
      error: switched.error,
    });
  }

  revalidatePath("/app");
  revalidatePath("/app/team");
  revalidatePath(`/invite/${token}`);

  return { success: true, organizationId: acceptResult.organizationId };
}
