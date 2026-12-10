export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type TeamInvite = {
  id: string;
  organizationId: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date;
  createdAt: Date;
  inviteUrl: string;
};

export type InvitePreview =
  | { state: "missing" }
  | {
      state: "expired" | "canceled" | "accepted" | "pending";
      token: string;
      teamName: string;
      email: string;
      role: string;
    };

export function inviteUrlFor(id: string): string {
  return `/invite/${id}`;
}
