import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { serializeLink } from "./serialize";
import type { Link } from "./schema";

describe("serializeLink", () => {
  it("converts Date fields to ISO strings", () => {
    const createdAt = new Date("2026-01-15T12:00:00.000Z");
    const updatedAt = new Date("2026-01-16T08:30:00.000Z");
    const link: Link = {
      id: "id_1",
      url: "https://example.com",
      slug: "ex",
      clicks: 3,
      organizationId: "org_1",
      createdAt,
      updatedAt,
    };

    expect(serializeLink(link)).toEqual({
      id: "id_1",
      url: "https://example.com",
      slug: "ex",
      clicks: 3,
      organizationId: "org_1",
      createdAt: "2026-01-15T12:00:00.000Z",
      updatedAt: "2026-01-16T08:30:00.000Z",
    });
  });

  it("round-trips Date fields through ISO strings for any link", () => {
    const linkArb = fc.record({
      id: fc.string({ minLength: 1 }),
      url: fc.webUrl(),
      slug: fc.stringMatching(/^[A-Za-z0-9_-]+$/),
      clicks: fc.nat(),
      organizationId: fc.string({ minLength: 1 }),
      createdAt: fc.date({ noInvalidDate: true }),
      updatedAt: fc.date({ noInvalidDate: true }),
    });

    fc.assert(
      fc.property(linkArb, (link) => {
        const serialized = serializeLink(link);
        expect(serialized.createdAt).toBe(link.createdAt.toISOString());
        expect(serialized.updatedAt).toBe(link.updatedAt.toISOString());
        expect(new Date(serialized.createdAt).getTime()).toBe(
          link.createdAt.getTime(),
        );
        expect(new Date(serialized.updatedAt).getTime()).toBe(
          link.updatedAt.getTime(),
        );
        expect(serialized.id).toBe(link.id);
        expect(serialized.url).toBe(link.url);
        expect(serialized.slug).toBe(link.slug);
        expect(serialized.clicks).toBe(link.clicks);
        expect(serialized.organizationId).toBe(link.organizationId);
      }),
    );
  });
});
