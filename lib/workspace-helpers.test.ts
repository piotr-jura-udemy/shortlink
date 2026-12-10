import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  slugifyTeam,
  teamSlugCandidates,
  zodErrorMessage,
} from "./workspace-helpers";

describe("workspace-helpers", () => {
  it("slugifyTeam lowercases, collapses punctuation, trims hyphens, and caps length", () => {
    expect(slugifyTeam("--Hello!!!World--")).toBe("hello-world");
    expect(slugifyTeam("!!!")).toBe("team");
    expect(slugifyTeam("MiXeD Case")).toBe("mixed-case");
    const longSlug = slugifyTeam(`prefix-${"a".repeat(60)}`);
    expect(longSlug.length).toBe(48);
    expect(longSlug.startsWith("prefix-")).toBe(true);
    expect(longSlug).toBe(`prefix-${"a".repeat(60)}`.slice(0, 48));
  });

  it("zodErrorMessage reads the first issue and rejects an empty list", () => {
    expect(() => zodErrorMessage({ issues: [] })).toThrow(
      "Missing validation issue",
    );
    expect(
      zodErrorMessage({
        issues: [{ message: "Team name is required" }],
      }),
    ).toBe("Team name is required");
  });

  it("teamSlugCandidates returns the base slug then unique suffixes", () => {
    const slugs = teamSlugCandidates("hello-world");
    expect(slugs).toHaveLength(8);
    expect(slugs[0]).toBe("hello-world");
    expect(
      slugs.slice(1).every((slug) => slug.startsWith("hello-world-")),
    ).toBe(true);
    expect(
      slugs.slice(1).every((slug) => slug.length > "hello-world-".length),
    ).toBe(true);
    expect(new Set(slugs).size).toBe(8);
  });

  it("slugifyTeam always yields a bounded lowercase slug token", () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        const slug = slugifyTeam(input);
        expect(slug.length).toBeGreaterThan(0);
        expect(slug.length).toBeLessThanOrEqual(48);
        expect(slug).toBe(slug.toLowerCase());
        expect(slug.startsWith("-")).toBe(false);
        expect(slug.endsWith("-")).toBe(false);
        expect(/^[a-z0-9]+(?:-[a-z0-9]+)*$|^team$/.test(slug)).toBe(true);
      }),
    );
  });

  it("slugifyTeam is idempotent on its own outputs", () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        const once = slugifyTeam(input);
        expect(slugifyTeam(once)).toBe(once);
      }),
    );
  });
});
