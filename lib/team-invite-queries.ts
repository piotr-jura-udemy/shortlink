import "server-only";

import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "./db";
import { invitation, member, organization } from "./schema";
import { AuthError, requireSession } from "./session";
import {
  inviteUrlFor,
  type InvitePreview,
  type TeamInvite,
} from "./team-invite-types";
import { canManageMembers } from "./team-permissions";
import { teamOrganizationIdSchema } from "./team-schemas";

export type ListTeamInvitesResult =
  | { success: true; invites: TeamInvite[] }
  | { success: false; error: string };

function toTeamInvite(row: {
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

export async function listPendingTeamInvites(
  input: unknown,
): Promise<ListTeamInvitesResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (!(error instanceof AuthError)) {
      throw error;
    }
    return { success: false, error: error.message };
  }

  const parsed = teamOrganizationIdSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0].message,
    };
  }

  const callerRows = await db
    .select({
      role: member.role,
      isPersonal: organization.isPersonal,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(
      and(
        eq(member.userId, session.user.id),
        eq(member.organizationId, parsed.data.organizationId),
      ),
    )
    .limit(1);

  const caller = callerRows[0];
  if (!caller) {
    return { success: false, error: "Organization not found" };
  }
  if (caller.isPersonal) {
    return {
      success: false,
      error: "Personal workspaces cannot have invites",
    };
  }
  if (!canManageMembers(caller.role)) {
    return {
      success: false,
      error: "You do not have permission to view invites",
    };
  }

  const now = new Date();
  const rows = await db
    .select({
      id: invitation.id,
      organizationId: invitation.organizationId,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, parsed.data.organizationId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, now),
      ),
    )
    .orderBy(asc(invitation.createdAt), asc(invitation.email));

  return {
    success: true,
    invites: rows.map(toTeamInvite),
  };
}

/**
 * Public preview for `/invite/[token]`. Token is unguessable; revealing
 * team name + invited email to holders of the link is intentional.
 */
export async function getInvitePreview(token: string): Promise<InvitePreview> {
  const trimmed = token.trim();

  const rows = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      teamName: organization.name,
    })
    .from(invitation)
    .innerJoin(organization, eq(invitation.organizationId, organization.id))
    .where(eq(invitation.id, trimmed))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { state: "missing" };
  }

  const base = {
    token: row.id,
    teamName: row.teamName,
    email: row.email,
    role: row.role,
  };

  if (row.status === "canceled") {
    return { state: "canceled", ...base };
  }
  if (row.status === "accepted" || row.status === "rejected") {
    return { state: "accepted", ...base };
  }
  // After canceled/accepted/rejected, CHECK only allows pending.
  if (row.expiresAt.getTime() <= Date.now()) {
    return { state: "expired", ...base };
  }

  return { state: "pending", ...base };
}
