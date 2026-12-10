"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "./db";
import { member, organization, user } from "./schema";
import { AuthError, requireSession } from "./session";
import {
  canAssignRole,
  canManageMembers,
  canMutateMember,
  isLastOwner,
} from "./team-permissions";
import {
  removeTeamMemberSchema,
  teamOrganizationIdSchema,
  updateMemberRoleSchema,
} from "./team-schemas";

export type TeamMember = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
};

export type TeamMemberActionResult =
  | { success: true; member: TeamMember }
  | { success: false; error: string };

export type ListTeamMembersResult =
  | { success: true; members: TeamMember[] }
  | { success: false; error: string };

type DbClient = Pick<typeof db, "select" | "update" | "delete">;

function authFailure(error: unknown): { success: false; error: string } {
  if (error instanceof AuthError) {
    return { success: false, error: error.message };
  }
  throw error;
}

async function loadCallerMembership(
  client: DbClient,
  userId: string,
  organizationId: string,
): Promise<{
  role: string;
  isPersonal: boolean;
} | null> {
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

async function countOwners(
  client: DbClient,
  organizationId: string,
): Promise<number> {
  // COUNT(*) always returns exactly one row.
  const rows = await client
    .select({ count: sql<number>`count(*)` })
    .from(member)
    .where(
      and(eq(member.organizationId, organizationId), eq(member.role, "owner")),
    );
  return Number(rows[0].count);
}

async function loadMemberRow(
  client: DbClient,
  organizationId: string,
  memberId: string,
): Promise<TeamMember | null> {
  const rows = await client
    .select({
      id: member.id,
      userId: member.userId,
      name: user.name,
      email: user.email,
      role: member.role,
    })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(
      and(eq(member.id, memberId), eq(member.organizationId, organizationId)),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function listTeamMembers(
  input: unknown,
): Promise<ListTeamMembersResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = teamOrganizationIdSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0].message,
    };
  }

  const caller = await loadCallerMembership(
    db,
    session.user.id,
    parsed.data.organizationId,
  );
  if (!caller) {
    return { success: false, error: "Organization not found" };
  }
  if (caller.isPersonal) {
    return {
      success: false,
      error: "Personal workspaces do not have team members",
    };
  }

  const members = await db
    .select({
      id: member.id,
      userId: member.userId,
      name: user.name,
      email: user.email,
      role: member.role,
    })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, parsed.data.organizationId))
    .orderBy(asc(user.name), asc(user.email));

  return { success: true, members };
}

export async function updateMemberRole(
  input: unknown,
): Promise<TeamMemberActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = updateMemberRoleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0].message,
    };
  }

  const { organizationId, memberId, role: nextRole } = parsed.data;

  const result = await db.transaction(async (tx) => {
    const caller = await loadCallerMembership(tx, session.user.id, organizationId);
    if (!caller) {
      return { success: false as const, error: "Organization not found" };
    }
    if (caller.isPersonal) {
      return {
        success: false as const,
        error: "Personal workspaces cannot be managed as a team",
      };
    }
    if (!canManageMembers(caller.role)) {
      return {
        success: false as const,
        error: "You do not have permission to change roles",
      };
    }

    const target = await loadMemberRow(tx, organizationId, memberId);
    if (!target) {
      return { success: false as const, error: "Member not found" };
    }

    if (!canMutateMember(caller.role, target.role)) {
      return {
        success: false as const,
        error: "You cannot change this member's role",
      };
    }
    if (!canAssignRole(caller.role, nextRole)) {
      return { success: false as const, error: "You cannot assign that role" };
    }

    if (
      nextRole !== "owner" &&
      isLastOwner(target.role, await countOwners(tx, organizationId))
    ) {
      return {
        success: false as const,
        error: "Cannot demote the last owner",
      };
    }

    if (target.role === nextRole) {
      return { success: true as const, member: target, mutated: false };
    }

    const updated = await tx
      .update(member)
      .set({ role: nextRole })
      .where(
        and(
          eq(member.id, memberId),
          eq(member.organizationId, organizationId),
          eq(member.role, target.role),
        ),
      )
      .returning({ id: member.id });

    if (updated.length === 0) {
      return { success: false as const, error: "Member not found" };
    }

    return {
      success: true as const,
      member: { ...target, role: nextRole },
      mutated: true,
    };
  });

  if (!result.success) {
    return { success: false, error: result.error };
  }

  if (result.mutated) {
    revalidatePath("/app");
    revalidatePath("/app/team");
  }

  return { success: true, member: result.member };
}

export async function removeTeamMember(
  input: unknown,
): Promise<TeamMemberActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = removeTeamMemberSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0].message,
    };
  }

  const { organizationId, memberId } = parsed.data;

  const result = await db.transaction(async (tx) => {
    const caller = await loadCallerMembership(tx, session.user.id, organizationId);
    if (!caller) {
      return { success: false as const, error: "Organization not found" };
    }
    if (caller.isPersonal) {
      return {
        success: false as const,
        error: "Personal workspaces cannot be managed as a team",
      };
    }
    if (!canManageMembers(caller.role)) {
      return {
        success: false as const,
        error: "You do not have permission to remove members",
      };
    }

    const target = await loadMemberRow(tx, organizationId, memberId);
    if (!target) {
      return { success: false as const, error: "Member not found" };
    }

    if (!canMutateMember(caller.role, target.role)) {
      return {
        success: false as const,
        error: "You cannot remove this member",
      };
    }

    if (isLastOwner(target.role, await countOwners(tx, organizationId))) {
      return {
        success: false as const,
        error: "Cannot remove the last owner",
      };
    }

    const deleted = await tx
      .delete(member)
      .where(
        and(
          eq(member.id, memberId),
          eq(member.organizationId, organizationId),
          eq(member.role, target.role),
        ),
      )
      .returning({ id: member.id });

    if (deleted.length === 0) {
      return { success: false as const, error: "Member not found" };
    }

    return { success: true as const, member: target };
  });

  if (!result.success) {
    return { success: false, error: result.error };
  }

  revalidatePath("/app");
  revalidatePath("/app/team");

  return { success: true, member: result.member };
}
