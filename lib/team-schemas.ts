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

const inviteEmailSchema = z
  .string()
  .trim()
  .min(1, "Email is required")
  .email("Enter a valid email")
  .transform((value) => value.toLowerCase());

export const createTeamInviteSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
  email: inviteEmailSchema,
  role: z
    .enum(TEAM_ROLES, {
      error: "Role must be owner, admin, or member",
    })
    .optional()
    .default("member"),
});

export const cancelTeamInviteSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
  invitationId: z.string().trim().min(1, "Invitation is required"),
});

export const acceptTeamInviteSchema = z.object({
  token: z.string().trim().min(1, "Invite token is required"),
});
