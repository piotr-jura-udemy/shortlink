import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import fc from "fast-check";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type * as AnalyticsModule from "./analytics";
import type { db as Db } from "./db";
import type { links as LinksTable } from "./schema";
import type { organization as OrganizationTable } from "./schema";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-analytics-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

const orgA = "org-a";
const orgB = "org-b";

describe("workspace click analytics", () => {
  let analytics: typeof AnalyticsModule;
  let db: typeof Db;
  let links: typeof LinksTable;
  let organization: typeof OrganizationTable;

  beforeAll(async () => {
    process.env.SQLITE_PATH = dbPath;
    process.env.BETTER_AUTH_SECRET =
      process.env.BETTER_AUTH_SECRET ?? "test-secret-at-least-32-characters-long";
    process.env.BETTER_AUTH_URL =
      process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
    for (const suffix of ["", "-wal", "-shm"]) {
      const p = `${dbPath}${suffix}`;
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    execSync("npx drizzle-kit migrate", {
      stdio: "pipe",
      env: { ...process.env, SQLITE_PATH: dbPath },
      cwd: process.cwd(),
    });
    ({ db } = await import("./db"));
    ({ links, organization } = await import("./schema"));
    analytics = await import("./analytics");

    const now = new Date();
    await db.insert(organization).values([
      { id: orgA, name: "Org A", slug: "org-a-analytics", createdAt: now },
      { id: orgB, name: "Org B", slug: "org-b-analytics", createdAt: now },
    ]);
  });

  beforeEach(async () => {
    await db.delete(links);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function seed(
    rows: Array<{
      id: string;
      slug: string;
      url: string;
      organizationId?: string;
      clicks?: number;
      createdAt?: Date;
    }>,
  ) {
    const now = new Date("2026-01-01T00:00:00.000Z");
    await db.insert(links).values(
      rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        url: row.url,
        organizationId: row.organizationId ?? orgA,
        clicks: row.clicks ?? 0,
        createdAt: row.createdAt ?? now,
        updatedAt: row.createdAt ?? now,
      })),
    );
  }

  it("pins the top-links cap and clamps only above it", () => {
    expect(analytics.TOP_LINKS_MAX_LIMIT).toBe(100);
    expect(analytics.resolveTopLinksLimit(undefined)).toBe(100);
    expect(analytics.resolveTopLinksLimit(0)).toBe(100);
    expect(analytics.resolveTopLinksLimit(-1)).toBe(100);
    expect(analytics.resolveTopLinksLimit(1.5)).toBe(100);
    expect(analytics.resolveTopLinksLimit(1)).toBe(1);
    expect(analytics.resolveTopLinksLimit(100)).toBe(100);
    expect(analytics.resolveTopLinksLimit(101)).toBe(100);

    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100 }), (limit) => {
        expect(analytics.resolveTopLinksLimit(limit)).toBe(limit);
      }),
    );
    fc.assert(
      fc.property(fc.integer({ min: 101, max: 10_000 }), (limit) => {
        expect(analytics.resolveTopLinksLimit(limit)).toBe(100);
      }),
    );
    fc.assert(
      fc.property(fc.integer({ min: -10_000, max: 0 }), (limit) => {
        expect(analytics.resolveTopLinksLimit(limit)).toBe(100);
      }),
    );
  });

  it("returns click totals for the workspace link, including zero", async () => {
    await seed([
      {
        id: "seven",
        slug: "seven",
        url: "https://example.com/seven",
        clicks: 7,
      },
      {
        id: "zero",
        slug: "zero",
        url: "https://example.com/zero",
        clicks: 0,
      },
      {
        id: "other",
        slug: "other",
        url: "https://example.com/other",
        organizationId: orgB,
        clicks: 42,
      },
    ]);

    await expect(
      analytics.getLinkClicksForOrganization(orgA, "seven"),
    ).resolves.toEqual({
      id: "seven",
      slug: "seven",
      url: "https://example.com/seven",
      clicks: 7,
    });
    await expect(
      analytics.getLinkClicksForOrganization(orgA, "zero"),
    ).resolves.toEqual({
      id: "zero",
      slug: "zero",
      url: "https://example.com/zero",
      clicks: 0,
    });
  });

  it("hides other workspaces and missing ids", async () => {
    await seed([
      {
        id: "mine",
        slug: "mine",
        url: "https://example.com/mine",
        clicks: 3,
      },
      {
        id: "theirs",
        slug: "theirs",
        url: "https://example.com/theirs",
        organizationId: orgB,
        clicks: 42,
      },
    ]);

    expect(await analytics.getLinkClicksForOrganization(orgA, "theirs")).toBeNull();
    expect(await analytics.getLinkClicksForOrganization(orgA, "missing")).toBeNull();
    expect(await analytics.getLinkClicksForOrganization(orgB, "mine")).toBeNull();
  });

  it("summarizes an empty workspace as zero links and zero clicks", async () => {
    await expect(analytics.getWorkspaceClickSummary(orgA)).resolves.toEqual({
      totalLinks: 0,
      totalClicks: 0,
    });
  });

  it("counts zero-click links without adding clicks", async () => {
    await seed([
      { id: "a", slug: "a", url: "https://example.com/a", clicks: 0 },
      { id: "b", slug: "b", url: "https://example.com/b", clicks: 0 },
    ]);

    await expect(analytics.getWorkspaceClickSummary(orgA)).resolves.toEqual({
      totalLinks: 2,
      totalClicks: 0,
    });
  });

  it("sums only the requested workspace", async () => {
    await seed([
      { id: "a", slug: "a", url: "https://example.com/a", clicks: 3 },
      { id: "b", slug: "b", url: "https://example.com/b", clicks: 4 },
      {
        id: "other",
        slug: "other",
        url: "https://example.com/other",
        organizationId: orgB,
        clicks: 100,
      },
    ]);

    await expect(analytics.getWorkspaceClickSummary(orgA)).resolves.toEqual({
      totalLinks: 2,
      totalClicks: 7,
    });
    await expect(analytics.getWorkspaceClickSummary(orgB)).resolves.toEqual({
      totalLinks: 1,
      totalClicks: 100,
    });
  });

  it("ranks by clicks, breaks ties by id, and excludes other workspaces", async () => {
    await seed([
      {
        id: "b",
        slug: "b",
        url: "https://example.com/b",
        clicks: 5,
        createdAt: new Date("2026-06-02T00:00:00.000Z"),
      },
      {
        id: "a",
        slug: "a",
        url: "https://example.com/a",
        clicks: 5,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        id: "c",
        slug: "c",
        url: "https://example.com/c",
        clicks: 1,
        createdAt: new Date("2026-06-03T00:00:00.000Z"),
      },
      {
        id: "d",
        slug: "d",
        url: "https://example.com/d",
        clicks: 9,
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
      },
      {
        id: "z",
        slug: "z",
        url: "https://example.com/z",
        organizationId: orgB,
        clicks: 100,
      },
    ]);

    const ranked = await analytics.getTopLinksForOrganization(orgA);
    expect(ranked.map((link) => link.id)).toEqual(["d", "a", "b", "c"]);
    expect(ranked).toHaveLength(4);

    const topTwo = await analytics.getTopLinksForOrganization(orgA, 2);
    expect(topTwo.map((link) => link.id)).toEqual(["d", "a"]);
    expect(topTwo[0]).toEqual({
      id: "d",
      slug: "d",
      url: "https://example.com/d",
      clicks: 9,
    });

    const topOne = await analytics.getTopLinksForOrganization(orgA, 1);
    expect(topOne.map((link) => link.id)).toEqual(["d"]);
  });

  it("returns no rows for an empty workspace", async () => {
    await expect(analytics.getTopLinksForOrganization(orgA)).resolves.toEqual([]);
    await expect(analytics.getTopLinksForOrganization(orgA, 5)).resolves.toEqual(
      [],
    );
  });

  it("caps top links at 100 in SQL for omitted and oversized limits", async () => {
    const total = analytics.TOP_LINKS_MAX_LIMIT + 1;
    await seed(
      Array.from({ length: total }, (_, index) => ({
        id: String(index).padStart(3, "0"),
        slug: `cap-${index}`,
        url: `https://example.com/${index}`,
        clicks: index,
      })),
    );
    await seed([
      {
        id: "foreign",
        slug: "foreign",
        url: "https://example.com/foreign",
        organizationId: orgB,
        clicks: 10_000,
      },
    ]);

    const uncapped = await analytics.getTopLinksForOrganization(orgA);
    expect(uncapped).toHaveLength(analytics.TOP_LINKS_MAX_LIMIT);
    expect(uncapped[0]?.id).toBe("100");
    expect(uncapped[1]?.id).toBe("099");
    expect(uncapped.at(-1)?.id).toBe("001");
    expect(uncapped.some((link) => link.id === "000")).toBe(false);
    expect(uncapped.some((link) => link.id === "foreign")).toBe(false);

    const atCap = await analytics.getTopLinksForOrganization(
      orgA,
      analytics.TOP_LINKS_MAX_LIMIT,
    );
    expect(atCap).toHaveLength(analytics.TOP_LINKS_MAX_LIMIT);
    expect(atCap.map((link) => link.id)).toEqual(uncapped.map((link) => link.id));

    const overCap = await analytics.getTopLinksForOrganization(
      orgA,
      analytics.TOP_LINKS_MAX_LIMIT + 1,
    );
    expect(overCap).toHaveLength(analytics.TOP_LINKS_MAX_LIMIT);
    expect(overCap.map((link) => link.id)).toEqual(uncapped.map((link) => link.id));

    const two = await analytics.getTopLinksForOrganization(orgA, 2);
    expect(two.map((link) => link.id)).toEqual(["100", "099"]);

    const negative = await analytics.getTopLinksForOrganization(orgA, -1);
    expect(negative).toHaveLength(analytics.TOP_LINKS_MAX_LIMIT);
    expect(negative.map((link) => link.id)).toEqual(
      uncapped.map((link) => link.id),
    );

    const zero = await analytics.getTopLinksForOrganization(orgA, 0);
    expect(zero).toHaveLength(analytics.TOP_LINKS_MAX_LIMIT);
  });
});
