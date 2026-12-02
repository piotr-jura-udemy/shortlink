import { describe, expect, it } from "vitest";
import {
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
