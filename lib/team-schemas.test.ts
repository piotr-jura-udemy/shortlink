import { describe, expect, it } from "vitest";
import {
  acceptTeamInviteSchema,
  cancelTeamInviteSchema,
  createTeamInviteSchema,
  removeTeamMemberSchema,
  teamOrganizationIdSchema,
  updateMemberRoleSchema,
} from "./team-schemas";

describe("teamOrganizationIdSchema", () => {
  it("accepts a trimmed organization id", () => {
    const parsed = teamOrganizationIdSchema.safeParse({
      organizationId: " org-1 ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.organizationId).toBe("org-1");
    }
  });

  it("rejects an empty organization id", () => {
    const parsed = teamOrganizationIdSchema.safeParse({
      organizationId: "  ",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("updateMemberRoleSchema", () => {
  it("accepts a valid role update", () => {
    const parsed = updateMemberRoleSchema.safeParse({
      organizationId: "org-1",
      memberId: "mem-1",
      role: "admin",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an unknown role", () => {
    const parsed = updateMemberRoleSchema.safeParse({
      organizationId: "org-1",
      memberId: "mem-1",
      role: "guest",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a missing member id", () => {
    const parsed = updateMemberRoleSchema.safeParse({
      organizationId: "org-1",
      memberId: "  ",
      role: "member",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("removeTeamMemberSchema", () => {
  it("accepts organization and member ids", () => {
    const parsed = removeTeamMemberSchema.safeParse({
      organizationId: "org-1",
      memberId: "mem-1",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects empty member id", () => {
    const parsed = removeTeamMemberSchema.safeParse({
      organizationId: "org-1",
      memberId: "",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("createTeamInviteSchema", () => {
  it("normalizes email and defaults role to member", () => {
    const parsed = createTeamInviteSchema.safeParse({
      organizationId: " org-1 ",
      email: "  Alex@Example.COM ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        organizationId: "org-1",
        email: "alex@example.com",
        role: "member",
      });
    }
  });

  it("rejects an invalid email", () => {
    const parsed = createTeamInviteSchema.safeParse({
      organizationId: "org-1",
      email: "not-an-email",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown role", () => {
    const parsed = createTeamInviteSchema.safeParse({
      organizationId: "org-1",
      email: "a@example.com",
      role: "guest",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("cancelTeamInviteSchema", () => {
  it("accepts organization and invitation ids", () => {
    const parsed = cancelTeamInviteSchema.safeParse({
      organizationId: "org-1",
      invitationId: "inv-1",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects empty invitation id", () => {
    const parsed = cancelTeamInviteSchema.safeParse({
      organizationId: "org-1",
      invitationId: "  ",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("acceptTeamInviteSchema", () => {
  it("accepts a trimmed token", () => {
    const parsed = acceptTeamInviteSchema.safeParse({ token: " tok-1 " });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.token).toBe("tok-1");
    }
  });

  it("rejects an empty token", () => {
    const parsed = acceptTeamInviteSchema.safeParse({ token: "" });
    expect(parsed.success).toBe(false);
  });
});
