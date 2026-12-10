import fc from "fast-check";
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

describe("workspace schema properties", () => {
  it("createTeamSchema accepts trimmed names within 1..80 chars", () => {
    fc.assert(
      fc.property(
        fc
          .string({ minLength: 1, maxLength: 80 })
          .filter((name) => name.trim().length >= 1 && name.trim().length <= 80),
        (name) => {
          const parsed = createTeamSchema.safeParse({ name });
          expect(parsed.success).toBe(true);
          if (parsed.success) {
            expect(parsed.data.name).toBe(name.trim());
          }
        },
      ),
    );
  });

  it("createTeamSchema rejects blank or oversized names", () => {
    const blank = fc.stringMatching(/^\s*$/);
    const oversized = fc.string({ minLength: 81, maxLength: 120 }).map((s) =>
      s.trim().length === 0 ? `${s}x`.padEnd(81, "x") : s,
    );

    fc.assert(
      fc.property(fc.oneof(blank, oversized), (name) => {
        const trimmed = name.trim();
        fc.pre(trimmed.length === 0 || trimmed.length > 80);
        expect(createTeamSchema.safeParse({ name }).success).toBe(false);
      }),
    );
  });

  it("switchWorkspaceSchema trims and rejects blank organization ids", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (id) => {
        const parsed = switchWorkspaceSchema.safeParse({
          organizationId: `  ${id}  `,
        });
        if (id.trim().length === 0) {
          expect(parsed.success).toBe(false);
        } else {
          expect(parsed.success).toBe(true);
          if (parsed.success) {
            expect(parsed.data.organizationId).toBe(id.trim());
          }
        }
      }),
    );
  });
});
