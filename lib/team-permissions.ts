export const TEAM_ROLES = ["owner", "admin", "member"] as const;

export type TeamRole = (typeof TEAM_ROLES)[number];

export function isTeamRole(role: string): role is TeamRole {
  return (TEAM_ROLES as readonly string[]).includes(role);
}

/** Only owner and admin may invite, change roles, or remove members. */
export function canManageMembers(role: string): boolean {
  return role === "owner" || role === "admin";
}

/**
 * Whether the actor may change or remove a member who currently holds
 * `targetRole`. Admins cannot touch owners; members cannot manage anyone.
 */
export function canMutateMember(
  actorRole: string,
  targetRole: string,
): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return targetRole !== "owner";
  return false;
}

/**
 * Whether the actor may assign `nextRole`. Only owners may grant `owner`;
 * admins may assign `admin` or `member`.
 */
export function canAssignRole(actorRole: string, nextRole: TeamRole): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "admin") {
    return nextRole === "admin" || nextRole === "member";
  }
  return false;
}

/** True when demoting or removing this owner would leave the team with zero owners. */
export function isLastOwner(
  targetRole: string,
  ownerCount: number,
): boolean {
  return targetRole === "owner" && ownerCount <= 1;
}
