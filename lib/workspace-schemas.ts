import { z } from "zod";

export const createTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Team name is required")
    .max(80, "Team name must be 80 characters or fewer"),
});

export const switchWorkspaceSchema = z.object({
  organizationId: z.string().trim().min(1, "Organization is required"),
});
