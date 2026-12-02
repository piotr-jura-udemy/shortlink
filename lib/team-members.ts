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

function authFailure(error: unknown): { success: false; error: string } {
  if (error instanceof AuthError) {
    return { success: false, error: error.message };
  }
  throw error;
}

async function loadCallerMembership(
  userId: string,
  organizationId: string,
): Promise<{
  role: string;
  isPersonal: boolean;
} | null> {
  const rows = await db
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

async function countOwners(organizationId: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)` })
    .from(member)
    .where(
      and(eq(member.organizationId, organizationId), eq(member.role, "owner")),
    );
  return Number(rows[0]?.count ?? 0);
}

async function loadMemberRow(
  organizationId: string,
  memberId: string,
): Promise<TeamMember | null> {
  const rows = await db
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
      error: parsed.error.issues[0]?.message ?? "Invalid organization",
    };
  }

  const caller = await loadCallerMembership(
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
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const { organizationId, memberId, role: nextRole } = parsed.data;
  const caller = await loadCallerMembership(session.user.id, organizationId);
  if (!caller) {
    return { success: false, error: "Organization not found" };
  }
  if (caller.isPersonal) {
    return {
      success: false,
      error: "Personal workspaces cannot be managed as a team",
    };
  }
  if (!canManageMembers(caller.role)) {
    return { success: false, error: "You do not have permission to change roles" };
  }

  const target = await loadMemberRow(organizationId, memberId);
  if (!target) {
    return { success: false, error: "Member not found" };
  }

  if (!canMutateMember(caller.role, target.role)) {
    return { success: false, error: "You cannot change this member's role" };
  }
  if (!canAssignRole(caller.role, nextRole)) {
    return { success: false, error: "You cannot assign that role" };
  }

  if (target.role === "owner" && nextRole !== "owner") {
    const owners = await countOwners(organizationId);
    if (isLastOwner(target.role, owners)) {
      return {
        success: false,
        error: "Cannot demote the last owner",
      };
    }
  }

  if (target.role === nextRole) {
    return { success: true, member: target };
  }

  await db
    .update(member)
    .set({ role: nextRole })
    .where(
      and(eq(member.id, memberId), eq(member.organizationId, organizationId)),
    );

  revalidatePath("/app");
  revalidatePath("/app/team");

  return {
    success: true,
    member: { ...target, role: nextRole },
  };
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
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const { organizationId, memberId } = parsed.data;
  const caller = await loadCallerMembership(session.user.id, organizationId);
  if (!caller) {
    return { success: false, error: "Organization not found" };
  }
  if (caller.isPersonal) {
    return {
      success: false,
      error: "Personal workspaces cannot be managed as a team",
    };
  }
  if (!canManageMembers(caller.role)) {
    return {
      success: false,
      error: "You do not have permission to remove members",
    };
  }

  const target = await loadMemberRow(organizationId, memberId);
  if (!target) {
    return { success: false, error: "Member not found" };
  }

  if (!canMutateMember(caller.role, target.role)) {
    return { success: false, error: "You cannot remove this member" };
  }

  if (target.role === "owner") {
    const owners = await countOwners(organizationId);
    if (isLastOwner(target.role, owners)) {
      return {
        success: false,
        error: "Cannot remove the last owner",
      };
    }
  }

  await db
    .delete(member)
    .where(
      and(eq(member.id, memberId), eq(member.organizationId, organizationId)),
    );

  revalidatePath("/app");
  revalidatePath("/app/team");

  return { success: true, member: target };
}
