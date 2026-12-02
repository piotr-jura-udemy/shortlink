import { describe, expect, it } from "vitest";
import {
  createTeamSchema,
  switchWorkspaceSchema,
} from "./workspace-schemas";

describe("createTeamSchema", () => {
  it("accepts a trimmed team name", () => {
    const parsed = createTeamSchema.safeParse({ name: "  Acme Team  " });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("Acme Team");
    }
  });

  it("rejects an empty name", () => {
    const parsed = createTeamSchema.safeParse({ name: "   " });
    expect(parsed.success).toBe(false);
  });

  it("rejects a name longer than 80 characters", () => {
    const parsed = createTeamSchema.safeParse({ name: "a".repeat(81) });
    expect(parsed.success).toBe(false);
  });
});

describe("switchWorkspaceSchema", () => {
  it("accepts a non-empty organization id", () => {
    const parsed = switchWorkspaceSchema.safeParse({
      organizationId: " org-1 ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.organizationId).toBe("org-1");
    }
  });

  it("rejects an empty organization id", () => {
    const parsed = switchWorkspaceSchema.safeParse({ organizationId: "  " });
    expect(parsed.success).toBe(false);
  });
});
