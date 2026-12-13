import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nanoid } from "nanoid";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type {
  createLinkForOrganization as CreateLinkForOrganization,
  deleteLinkForOrganization as DeleteLinkForOrganization,
  getLinkForOrganization as GetLinkForOrganization,
  getLinksForOrganization as GetLinksForOrganization,
  updateLinkForOrganization as UpdateLinkForOrganization,
} from "./links-org";
import type { db as Db } from "./db";
import type { links as LinksTable } from "./schema";
import type { organization as OrganizationTable } from "./schema";

vi.mock("nanoid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("nanoid")>();
  return { ...actual, nanoid: vi.fn(actual.nanoid) };
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-links-org-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

const orgA = "org-a";
const orgB = "org-b";

describe("org-scoped link DAL", () => {
  let getLinksForOrganization: typeof GetLinksForOrganization;
  let getLinkForOrganization: typeof GetLinkForOrganization;
  let createLinkForOrganization: typeof CreateLinkForOrganization;
  let updateLinkForOrganization: typeof UpdateLinkForOrganization;
  let deleteLinkForOrganization: typeof DeleteLinkForOrganization;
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
    ({
      getLinksForOrganization,
      getLinkForOrganization,
      createLinkForOrganization,
      updateLinkForOrganization,
      deleteLinkForOrganization,
    } = await import("./links-org"));

    const now = new Date();
    await db.insert(organization).values([
      { id: orgA, name: "Org A", slug: "org-a", createdAt: now },
      { id: orgB, name: "Org B", slug: "org-b", createdAt: now },
    ]);
  });

  beforeEach(async () => {
    await db.delete(links);
    vi.mocked(nanoid).mockImplementation(
      (await vi.importActual<typeof import("nanoid")>("nanoid")).nanoid,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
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
    }>,
  ) {
    const now = new Date();
    await db.insert(links).values(
      rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        url: row.url,
        organizationId: row.organizationId ?? orgA,
        clicks: 0,
        createdAt: now,
        updatedAt: now,
      })),
    );
  }

  it("lists only links for the given organization", async () => {
    await seed([
      { id: "1", slug: "mine", url: "https://example.com/a", organizationId: orgA },
      { id: "2", slug: "theirs", url: "https://example.com/b", organizationId: orgB },
      { id: "3", slug: "also-mine", url: "https://example.com/c", organizationId: orgA },
    ]);

    const forA = await getLinksForOrganization(orgA);
    expect(forA.map((l) => l.slug).sort()).toEqual(["also-mine", "mine"]);

    const forB = await getLinksForOrganization(orgB);
    expect(forB.map((l) => l.slug)).toEqual(["theirs"]);
  });

  it("searches within the given organization only", async () => {
    await seed([
      {
        id: "1",
        slug: "docs-api",
        url: "https://example.com/docs",
        organizationId: orgA,
      },
      {
        id: "2",
        slug: "docs-other",
        url: "https://example.com/other",
        organizationId: orgB,
      },
    ]);

    const results = await getLinksForOrganization(orgA, { query: "docs" });
    expect(results.map((l) => l.slug)).toEqual(["docs-api"]);
  });

  it("returns all org links when query is empty or whitespace", async () => {
    await seed([
      { id: "1", slug: "alpha", url: "https://example.com/a" },
      { id: "2", slug: "beta", url: "https://example.com/b" },
    ]);

    expect(await getLinksForOrganization(orgA)).toHaveLength(2);
    expect(await getLinksForOrganization(orgA, { query: "   " })).toHaveLength(
      2,
    );
    // options present but query undefined — must not throw on .trim()
    expect(
      await getLinksForOrganization(orgA, { query: undefined }),
    ).toHaveLength(2);
    expect(await getLinksForOrganization(orgA, {})).toHaveLength(2);
  });

  it("gets a link by id within the organization", async () => {
    await seed([
      { id: "link-1", slug: "alpha", url: "https://example.com/a" },
    ]);

    const found = await getLinkForOrganization(orgA, "link-1");
    expect(found).toMatchObject({
      id: "link-1",
      slug: "alpha",
      organizationId: orgA,
    });
  });

  it("returns null for missing id, empty id, or wrong organization", async () => {
    await seed([
      {
        id: "foreign",
        slug: "foreign",
        url: "https://example.com/x",
        organizationId: orgB,
      },
    ]);

    expect(await getLinkForOrganization(orgA, "foreign")).toBeNull();
    expect(await getLinkForOrganization(orgA, "missing")).toBeNull();
    expect(await getLinkForOrganization(orgA, "")).toBeNull();
  });

  it("creates under the explicit organization and keeps custom slug", async () => {
    const created = await createLinkForOrganization(orgB, {
      url: "https://example.com/new",
      slug: "Brand-New",
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.link.organizationId).toBe(orgB);
      expect(created.link.slug).toBe("Brand-New");
      expect(created.link.url).toBe("https://example.com/new");
    }
  });

  it("rejects invalid create input with the Zod issue message", async () => {
    const created = await createLinkForOrganization(orgA, {
      url: "not-a-url",
    });
    expect(created).toEqual({
      success: false,
      error: "Enter a valid http(s) URL",
    });
  });

  it("rejects a custom slug that is already taken", async () => {
    await seed([{ id: "1", slug: "taken", url: "https://example.com/a" }]);

    const created = await createLinkForOrganization(orgA, {
      url: "https://example.com/b",
      slug: "taken",
    });
    expect(created).toEqual({
      success: false,
      error: "This slug is already taken",
    });
  });

  it("auto-generates a slug when none is provided", async () => {
    const created = await createLinkForOrganization(orgA, {
      url: "https://example.com/auto",
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.link.slug.length).toBeGreaterThan(0);
      expect(created.link.organizationId).toBe(orgA);
    }
  });

  it("retries auto-generated slugs after a unique collision", async () => {
    await seed([
      { id: "1", slug: "collide", url: "https://example.com/taken" },
    ]);

    let slugCalls = 0;
    let idCalls = 0;
    vi.mocked(nanoid).mockImplementation(((size?: number) => {
      if (size === 7) {
        slugCalls += 1;
        return slugCalls === 1 ? "collide" : "unique1";
      }
      idCalls += 1;
      return `auto-id-${idCalls}`;
    }) as typeof nanoid);

    const created = await createLinkForOrganization(orgA, {
      url: "https://example.com/retry",
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.link.slug).toBe("unique1");
    }
    expect(slugCalls).toBe(2);
  });

  it("stops after five auto-slug attempts when every slug collides", async () => {
    await seed([
      { id: "1", slug: "collide", url: "https://example.com/taken" },
    ]);

    let slugCalls = 0;
    let idCalls = 0;
    vi.mocked(nanoid).mockImplementation(((size?: number) => {
      if (size === 7) {
        slugCalls += 1;
        return "collide";
      }
      idCalls += 1;
      return `auto-id-${idCalls}`;
    }) as typeof nanoid);

    const created = await createLinkForOrganization(orgA, {
      url: "https://example.com/exhausted",
    });
    expect(created).toEqual({
      success: false,
      error: "Could not generate a unique slug. Try again.",
    });
    expect(slugCalls).toBe(5);
  });

  it("returns Could not create link when insert returns no row", async () => {
    const insertSpy = vi.spyOn(db, "insert").mockReturnValue({
      values: () => ({
        returning: async () => [],
      }),
    } as never);

    const created = await createLinkForOrganization(orgA, {
      url: "https://example.com/empty",
      slug: "empty-row",
    });
    expect(created).toEqual({
      success: false,
      error: "Could not create link",
    });
    insertSpy.mockRestore();
  });

  it("rethrows non-unique errors from create", async () => {
    const insertSpy = vi.spyOn(db, "insert").mockReturnValue({
      values: () => ({
        returning: async () => {
          throw new Error("disk I/O error");
        },
      }),
    } as never);

    await expect(
      createLinkForOrganization(orgA, {
        url: "https://example.com/io",
        slug: "io-fail",
      }),
    ).rejects.toThrow("disk I/O error");
    insertSpy.mockRestore();
  });

  it("updates a link in the given organization", async () => {
    await seed([
      { id: "upd-1", slug: "before", url: "https://example.com/before" },
    ]);

    const updated = await updateLinkForOrganization(orgA, {
      id: "upd-1",
      url: "https://example.com/after",
      slug: "after",
    });
    expect(updated.success).toBe(true);
    if (updated.success) {
      expect(updated.link).toMatchObject({
        id: "upd-1",
        url: "https://example.com/after",
        slug: "after",
        organizationId: orgA,
      });
    }
  });

  it("rejects update and delete across organizations", async () => {
    await seed([
      {
        id: "foreign",
        slug: "foreign",
        url: "https://example.com/x",
        organizationId: orgB,
      },
    ]);

    const updated = await updateLinkForOrganization(orgA, {
      id: "foreign",
      url: "https://example.com/y",
      slug: "foreign",
    });
    expect(updated).toEqual({ success: false, error: "Link not found" });

    const deleted = await deleteLinkForOrganization(orgA, "foreign");
    expect(deleted).toEqual({ success: false, error: "Link not found" });

    const stillThere = await getLinkForOrganization(orgB, "foreign");
    expect(stillThere).not.toBeNull();
  });

  it("rejects update when the new slug is already taken", async () => {
    await seed([
      { id: "u1", slug: "keep", url: "https://example.com/a" },
      { id: "u2", slug: "taken", url: "https://example.com/b" },
    ]);

    const updated = await updateLinkForOrganization(orgA, {
      id: "u1",
      url: "https://example.com/a",
      slug: "taken",
    });
    expect(updated).toEqual({
      success: false,
      error: "This slug is already taken",
    });
  });

  it("rejects invalid update input with the Zod issue message", async () => {
    const updated = await updateLinkForOrganization(orgA, {
      id: "",
      url: "https://example.com/a",
      slug: "ok",
    });
    expect(updated).toEqual({
      success: false,
      error: "Too small: expected string to have >=1 characters",
    });
  });

  it("rethrows non-unique errors from update", async () => {
    await seed([
      { id: "upd-io", slug: "io", url: "https://example.com/io" },
    ]);

    const updateSpy = vi.spyOn(db, "update").mockReturnValue({
      set: () => ({
        where: () => ({
          returning: async () => {
            throw new Error("disk I/O error");
          },
        }),
      }),
    } as never);

    await expect(
      updateLinkForOrganization(orgA, {
        id: "upd-io",
        url: "https://example.com/io2",
        slug: "io",
      }),
    ).rejects.toThrow("disk I/O error");
    updateSpy.mockRestore();
  });

  it("deletes a link only in the given organization", async () => {
    await seed([
      { id: "del-1", slug: "gone", url: "https://example.com/gone" },
    ]);

    const deleted = await deleteLinkForOrganization(orgA, "del-1");
    expect(deleted).toEqual({ success: true });

    const remaining = await db.select().from(links);
    expect(remaining).toHaveLength(0);

    const missing = await deleteLinkForOrganization(orgA, "del-1");
    expect(missing).toEqual({
      success: false,
      error: "Link not found",
    });
  });

  it("rejects delete with a missing link id", async () => {
    expect(await deleteLinkForOrganization(orgA, "")).toEqual({
      success: false,
      error: "Missing link id",
    });
  });
});
