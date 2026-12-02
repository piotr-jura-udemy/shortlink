import { z } from "zod";
import { TEAM_ROLES } from "./team-permissions";

export const teamOrganizationIdSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
});

export const updateMemberRoleSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
  memberId: z.string().trim().min(1, "Member is required"),
  role: z.enum(TEAM_ROLES, {
    error: "Role must be owner, admin, or member",
  }),
});

export const removeTeamMemberSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
  memberId: z.string().trim().min(1, "Member is required"),
});
