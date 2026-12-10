import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildShortUrl } from "./short-url";

describe("buildShortUrl", () => {
  it("includes protocol and domain with the slug path", () => {
    expect(buildShortUrl("https://short.example", "launch")).toBe(
      "https://short.example/launch",
    );
  });

  it("strips a trailing slash from the origin", () => {
    expect(buildShortUrl("http://localhost:3000/", "abc")).toBe(
      "http://localhost:3000/abc",
    );
  });

  it("joins origin and slug with exactly one slash at the boundary", () => {
    const originArb = fc
      .tuple(fc.constantFrom("http", "https"), fc.domain())
      .map(([scheme, domain]) => `${scheme}://${domain}`);
    const slugArb = fc.stringMatching(/^[A-Za-z0-9_-]+$/);

    fc.assert(
      fc.property(originArb, slugArb, fc.boolean(), (origin, slug, slash) => {
        const withSlash = slash ? `${origin}/` : origin;
        const result = buildShortUrl(withSlash, slug);
        expect(result).toBe(`${origin}/${slug}`);
        expect(result.startsWith(`${origin}/`)).toBe(true);
        expect(result.slice(origin.length)).toBe(`/${slug}`);
      }),
    );
  });
});
