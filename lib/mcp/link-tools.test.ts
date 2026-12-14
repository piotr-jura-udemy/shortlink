import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { db as Db } from "../db";
import type * as ApiTokensModule from "../api-tokens";
import type * as SchemaModule from "../schema";
import type * as LinkToolsModule from "./link-tools";
import type * as McpServerModule from "./server";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-mcp-link-tools-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

const SLUG_64 = "a".repeat(64);
const SLUG_65 = "a".repeat(65);

describe("mcp link management tools", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let apiTokens: typeof ApiTokensModule;
  let linkTools: typeof LinkToolsModule;
  let mcpServer: typeof McpServerModule;

  const ownerA = "user-owner-a";
  const ownerB = "user-owner-b";
  const orgA = "org-a";
  const orgB = "org-b";

  beforeAll(async () => {
    process.env.SQLITE_PATH = dbPath;
    process.env.BETTER_AUTH_SECRET =
      process.env.BETTER_AUTH_SECRET ??
      "test-secret-at-least-32-characters-long";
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
    ({ db } = await import("../db"));
    schema = await import("../schema");
    apiTokens = await import("../api-tokens");
    linkTools = await import("./link-tools");
    mcpServer = await import("./server");

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerA,
        name: "Owner A",
        email: "owner-a-mcp-tools@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: ownerB,
        name: "Owner B",
        email: "owner-b-mcp-tools@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.organization).values([
      {
        id: orgA,
        name: "Org A",
        slug: "org-a-mcp-tools",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: orgB,
        name: "Org B",
        slug: "org-b-mcp-tools",
        createdAt: now,
        isPersonal: false,
      },
    ]);
    await db.insert(schema.member).values([
      {
        id: "mem-a",
        organizationId: orgA,
        userId: ownerA,
        role: "owner",
        createdAt: now,
      },
      {
        id: "mem-b",
        organizationId: orgB,
        userId: ownerB,
        role: "owner",
        createdAt: now,
      },
    ]);
  });

  beforeEach(async () => {
    await db.delete(schema.links);
    await db.delete(schema.workspaceApiToken);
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
    const now = new Date("2026-06-01T00:00:00.000Z");
    await db.insert(schema.links).values(
      rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        url: row.url,
        organizationId: row.organizationId ?? orgA,
        clicks: row.clicks ?? 0,
        createdAt: row.createdAt ?? now,
        updatedAt: now,
      })),
    );
  }

  async function storedLinks() {
    return db.select().from(schema.links);
  }

  describe("createLinkForMcp", () => {
    it("stores a trimmed custom slug in the given workspace and ignores a client organization id", async () => {
      const created = await linkTools.createLinkForMcp(orgA, {
        url: "http://example.com/a?b=c",
        slug: "  Brand-New  ",
        organizationId: orgB,
      });

      expect(created.success).toBe(true);
      if (!created.success) return;
      expect(created.link).toMatchObject({
        url: "http://example.com/a?b=c",
        slug: "Brand-New",
        organizationId: orgA,
        clicks: 0,
      });
      expect(created.link.id.length).toBeGreaterThan(0);
      expect(typeof created.link.createdAt).toBe("string");
      expect(created.link.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(created.link.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        slug: "Brand-New",
        organizationId: orgA,
      });
    });

    it("generates distinct slugs when the slug is omitted or blank", async () => {
      const omitted = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/omit",
      });
      const blank = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/blank",
        slug: "   ",
      });
      const empty = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/empty",
        slug: "",
      });

      expect(omitted.success).toBe(true);
      expect(blank.success).toBe(true);
      expect(empty.success).toBe(true);
      if (!omitted.success || !blank.success || !empty.success) return;

      const slugs = [omitted.link.slug, blank.link.slug, empty.link.slug];
      expect(new Set(slugs).size).toBe(3);
      for (const slug of slugs) {
        expect(slug).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(slug).not.toBe("");
      }
      expect(await storedLinks()).toHaveLength(3);
    });

    it("rejects an invalid url and a reserved slug without inserting", async () => {
      const badUrl = await linkTools.createLinkForMcp(orgA, {
        url: "not-a-url",
      });
      expect(badUrl).toEqual({
        success: false,
        error: "Enter a valid http(s) URL",
      });

      const reserved = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/reserved",
        slug: "  API  ",
      });
      expect(reserved).toEqual({
        success: false,
        error: "This slug is reserved",
      });

      const characters = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/chars",
        slug: "hello world",
      });
      expect(characters).toEqual({
        success: false,
        error:
          "Slug can only contain letters, numbers, hyphens, and underscores",
      });

      expect(await storedLinks()).toHaveLength(0);
    });

    it("accepts a 64-character slug and rejects 65", async () => {
      const accepted = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/boundary",
        slug: SLUG_64,
      });
      expect(accepted.success).toBe(true);
      if (!accepted.success) return;
      expect(accepted.link.slug).toBe(SLUG_64);

      const rejected = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/too-long",
        slug: SLUG_65,
      });
      expect(rejected).toEqual({
        success: false,
        error: "Slug must be 64 characters or fewer",
      });

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.slug).toBe(SLUG_64);
    });

    it("maps a slug conflict to an error and leaves the existing row unchanged", async () => {
      await seed([
        {
          id: "taken-b",
          slug: "taken",
          url: "https://example.com/theirs",
          organizationId: orgB,
          clicks: 4,
        },
      ]);

      const conflict = await linkTools.createLinkForMcp(orgA, {
        url: "https://example.com/mine",
        slug: "taken",
      });
      expect(conflict).toEqual({
        success: false,
        error: "This slug is already taken",
      });

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: "taken-b",
        slug: "taken",
        url: "https://example.com/theirs",
        organizationId: orgB,
        clicks: 4,
      });
    });
  });

  describe("updateLinkForMcp", () => {
    it("updates url and trimmed slug, preserving clicks and createdAt", async () => {
      const createdAt = new Date("2026-04-01T12:00:00.000Z");
      await seed([
        {
          id: "upd-1",
          slug: "before",
          url: "https://example.com/before",
          clicks: 7,
          createdAt,
        },
      ]);

      const updated = await linkTools.updateLinkForMcp(orgA, {
        id: "upd-1",
        url: "https://example.com/after",
        slug: "  After_Slug  ",
        organizationId: orgB,
      });

      expect(updated.success).toBe(true);
      if (!updated.success) return;
      expect(updated.link).toMatchObject({
        id: "upd-1",
        url: "https://example.com/after",
        slug: "After_Slug",
        organizationId: orgA,
        clicks: 7,
        createdAt: createdAt.toISOString(),
      });
      expect(updated.link.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        slug: "After_Slug",
        url: "https://example.com/after",
        organizationId: orgA,
        clicks: 7,
      });
    });

    it("allows keeping the same slug while changing the url", async () => {
      await seed([
        { id: "same", slug: "keep", url: "https://example.com/old" },
      ]);

      const updated = await linkTools.updateLinkForMcp(orgA, {
        id: "same",
        url: "https://example.com/new",
        slug: "keep",
      });
      expect(updated.success).toBe(true);
      if (!updated.success) return;
      expect(updated.link).toMatchObject({
        id: "same",
        slug: "keep",
        url: "https://example.com/new",
      });
    });

    it("returns not found for another workspace's id and does not change that row", async () => {
      await seed([
        {
          id: "foreign",
          slug: "foreign",
          url: "https://example.com/foreign",
          organizationId: orgB,
          clicks: 2,
        },
      ]);

      const updated = await linkTools.updateLinkForMcp(orgA, {
        id: "foreign",
        url: "https://example.com/hijack",
        slug: "hijack",
      });
      expect(updated).toEqual({ success: false, error: "Link not found" });

      const missing = await linkTools.updateLinkForMcp(orgA, {
        id: "missing",
        url: "https://example.com/missing",
        slug: "missing",
      });
      expect(missing).toEqual({ success: false, error: "Link not found" });

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: "foreign",
        slug: "foreign",
        url: "https://example.com/foreign",
        organizationId: orgB,
        clicks: 2,
      });
    });

    it("rejects empty id, missing slug, invalid url, reserved slug, and an over-long slug without writing", async () => {
      await seed([
        { id: "upd-1", slug: "before", url: "https://example.com/before" },
      ]);

      expect(
        await linkTools.updateLinkForMcp(orgA, {
          id: "",
          url: "https://example.com/before",
          slug: "before",
        }),
      ).toEqual({
        success: false,
        error: "Too small: expected string to have >=1 characters",
      });

      expect(
        await linkTools.updateLinkForMcp(orgA, {
          id: "upd-1",
          url: "https://example.com/before",
        }),
      ).toEqual({
        success: false,
        error: "Invalid input: expected string, received undefined",
      });

      expect(
        await linkTools.updateLinkForMcp(orgA, {
          id: "upd-1",
          url: "https://example.com/before",
          slug: "",
        }),
      ).toEqual({
        success: false,
        error: "Slug is required",
      });

      expect(
        await linkTools.updateLinkForMcp(orgA, {
          id: "upd-1",
          url: "javascript:alert(1)",
          slug: "before",
        }),
      ).toEqual({
        success: false,
        error: "Enter a valid http(s) URL",
      });

      expect(
        await linkTools.updateLinkForMcp(orgA, {
          id: "upd-1",
          url: "https://example.com/before",
          slug: "login",
        }),
      ).toEqual({
        success: false,
        error: "This slug is reserved",
      });

      expect(
        await linkTools.updateLinkForMcp(orgA, {
          id: "upd-1",
          url: "https://example.com/before",
          slug: SLUG_65,
        }),
      ).toEqual({
        success: false,
        error: "Slug must be 64 characters or fewer",
      });

      const unchanged = await storedLinks();
      expect(unchanged).toHaveLength(1);
      expect(unchanged[0]).toMatchObject({
        id: "upd-1",
        slug: "before",
        url: "https://example.com/before",
      });

      const accepted = await linkTools.updateLinkForMcp(orgA, {
        id: "upd-1",
        url: "https://example.com/boundary",
        slug: SLUG_64,
      });
      expect(accepted.success).toBe(true);
      if (!accepted.success) return;
      expect(accepted.link.slug).toBe(SLUG_64);
    });

    it("maps a slug conflict to an error and leaves both rows unchanged", async () => {
      await seed([
        { id: "u1", slug: "keep", url: "https://example.com/a", clicks: 3 },
        {
          id: "u2",
          slug: "taken",
          url: "https://example.com/b",
          organizationId: orgB,
          clicks: 1,
        },
      ]);

      const updated = await linkTools.updateLinkForMcp(orgA, {
        id: "u1",
        url: "https://example.com/changed",
        slug: "taken",
      });
      expect(updated).toEqual({
        success: false,
        error: "This slug is already taken",
      });

      const rows = await storedLinks();
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === "u1")).toMatchObject({
        slug: "keep",
        url: "https://example.com/a",
        clicks: 3,
      });
      expect(rows.find((row) => row.id === "u2")).toMatchObject({
        slug: "taken",
        url: "https://example.com/b",
        organizationId: orgB,
        clicks: 1,
      });
    });
  });

  describe("deleteLinkForMcp", () => {
    it("deletes only the requested link and returns its id", async () => {
      await seed([
        { id: "del-1", slug: "gone", url: "https://example.com/gone" },
        { id: "del-2", slug: "stay", url: "https://example.com/stay" },
      ]);

      const deleted = await linkTools.deleteLinkForMcp(orgA, "del-1");
      expect(deleted).toEqual({ success: true, id: "del-1" });

      const rows = await storedLinks();
      expect(rows.map((row) => row.id)).toEqual(["del-2"]);

      const missing = await linkTools.deleteLinkForMcp(orgA, "del-1");
      expect(missing).toEqual({ success: false, error: "Link not found" });
      expect(await storedLinks()).toHaveLength(1);
    });

    it("returns not found for another workspace's id and leaves that row", async () => {
      await seed([
        {
          id: "foreign",
          slug: "foreign",
          url: "https://example.com/foreign",
          organizationId: orgB,
        },
      ]);

      const deleted = await linkTools.deleteLinkForMcp(orgA, "foreign");
      expect(deleted).toEqual({ success: false, error: "Link not found" });

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: "foreign",
        organizationId: orgB,
      });
    });

    it("rejects an empty id without deleting", async () => {
      await seed([
        { id: "keep", slug: "keep", url: "https://example.com/keep" },
      ]);

      expect(await linkTools.deleteLinkForMcp(orgA, "")).toEqual({
        success: false,
        error: "Missing link id",
      });

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.id).toBe("keep");
    });
  });

  describe("tools/call", () => {
    async function mintToken(organizationId: string, userId: string) {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId,
        organizationId,
      });
      expect(created.success).toBe(true);
      if (!created.success) throw new Error("expected token");
      return created.token;
    }

    async function mcpPost(
      token: string,
      id: number,
      method: string,
      params: unknown,
    ) {
      return mcpServer.handleMcpHttpRequest(
        new Request("http://localhost:3000/api/mcp", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id,
            method,
            params,
          }),
        }),
      );
    }

    type ToolBody = {
      result?: {
        content?: Array<{ text?: string }>;
        isError?: boolean;
        tools?: Array<{
          name?: string;
          title?: string;
          description?: string;
          inputSchema?: {
            required?: string[];
            properties?: Record<
              string,
              {
                description?: string;
                type?: string;
                format?: string;
                pattern?: string;
                minLength?: number;
                maxLength?: number;
              }
            >;
          };
        }>;
      };
      error?: { code?: number; message?: string };
    };

    async function readBody(response: Response): Promise<ToolBody> {
      expect(response.status).toBe(200);
      return (await response.json()) as ToolBody;
    }

    function toolText(body: ToolBody): string {
      return body.result?.content?.[0]?.text ?? "";
    }

    it("publishes create_link, update_link, and delete_link schemas", async () => {
      const token = await mintToken(orgA, ownerA);
      const body = await readBody(await mcpPost(token, 1, "tools/list", {}));
      const tools = body.result?.tools ?? [];
      const createLink = tools.find((tool) => tool.name === "create_link");
      const updateLink = tools.find((tool) => tool.name === "update_link");
      const deleteLink = tools.find((tool) => tool.name === "delete_link");

      expect(createLink?.title).toBe("Create link");
      expect(createLink?.description).toBe(
        "Create a short link in the authenticated workspace. Omit the slug to generate one. Invalid input and slug conflicts return an error.",
      );
      expect(createLink?.inputSchema?.required).toEqual(["url"]);
      expect(createLink?.inputSchema?.properties?.url).toMatchObject({
        type: "string",
        format: "uri",
        description: "Destination http(s) URL",
      });
      expect(createLink?.inputSchema?.properties?.slug?.description).toBe(
        "Optional custom slug. Letters, numbers, hyphens, and underscores",
      );

      expect(updateLink?.title).toBe("Update link");
      expect(updateLink?.description).toBe(
        "Update the URL and slug of a short link in the authenticated workspace. Unknown ids and other workspaces return not found. Invalid input and slug conflicts return an error.",
      );
      expect([...(updateLink?.inputSchema?.required ?? [])].sort()).toEqual([
        "id",
        "slug",
        "url",
      ]);
      expect(updateLink?.inputSchema?.properties?.id).toMatchObject({
        type: "string",
        minLength: 1,
        description: "Link id",
      });
      expect(updateLink?.inputSchema?.properties?.slug).toMatchObject({
        pattern: "^[a-zA-Z0-9_-]+$",
        minLength: 1,
        maxLength: 64,
        description: "Slug. Letters, numbers, hyphens, and underscores",
      });
      expect(updateLink?.inputSchema?.properties?.url?.description).toBe(
        "Destination http(s) URL",
      );

      expect(deleteLink?.title).toBe("Delete link");
      expect(deleteLink?.description).toBe(
        "Delete a short link by id in the authenticated workspace. Unknown ids and other workspaces return not found.",
      );
      expect(deleteLink?.inputSchema?.required).toEqual(["id"]);
      expect(deleteLink?.inputSchema?.properties?.id).toMatchObject({
        type: "string",
        minLength: 1,
        description: "Link id",
      });
    });

    it("creates, updates, and deletes only inside the token workspace", async () => {
      await seed([
        {
          id: "b1",
          slug: "theirs",
          url: "https://example.com/theirs",
          organizationId: orgB,
          clicks: 9,
        },
      ]);
      const tokenA = await mintToken(orgA, ownerA);
      const tokenB = await mintToken(orgB, ownerB);

      const createResponse = await mcpPost(tokenA, 2, "tools/call", {
        name: "create_link",
        arguments: {
          url: "https://example.com/from-mcp",
          slug: "  from-mcp  ",
          organizationId: orgB,
        },
      });
      const createBody = await readBody(createResponse);
      expect(createBody.result?.isError).toBeFalsy();
      const created = JSON.parse(toolText(createBody)) as {
        link: { id: string; slug: string; organizationId: string; clicks: number };
      };
      expect(created.link).toMatchObject({
        slug: "from-mcp",
        organizationId: orgA,
        clicks: 0,
        url: "https://example.com/from-mcp",
      });

      const conflictBody = await readBody(
        await mcpPost(tokenA, 3, "tools/call", {
          name: "create_link",
          arguments: {
            url: "https://example.com/again",
            slug: "from-mcp",
          },
        }),
      );
      expect(conflictBody.result?.isError).toBe(true);
      expect(toolText(conflictBody)).toBe("This slug is already taken");

      const reservedBody = await readBody(
        await mcpPost(tokenA, 4, "tools/call", {
          name: "create_link",
          arguments: {
            url: "https://example.com/reserved",
            slug: "signup",
          },
        }),
      );
      expect(reservedBody.error).toBeUndefined();
      expect(reservedBody.result?.isError).toBe(true);
      expect(toolText(reservedBody)).toBe(
        "MCP error -32602: Input validation error: Invalid arguments for tool create_link: This slug is reserved at slug",
      );

      const foreignUpdate = await readBody(
        await mcpPost(tokenA, 5, "tools/call", {
          name: "update_link",
          arguments: {
            id: "b1",
            url: "https://example.com/hijack",
            slug: "hijack",
          },
        }),
      );
      expect(foreignUpdate.result?.isError).toBe(true);
      expect(toolText(foreignUpdate)).toBe("Link not found");

      const updateBody = await readBody(
        await mcpPost(tokenA, 6, "tools/call", {
          name: "update_link",
          arguments: {
            id: created.link.id,
            url: "http://example.com/renamed",
            slug: "  renamed  ",
          },
        }),
      );
      expect(updateBody.result?.isError).toBeFalsy();
      const updated = JSON.parse(toolText(updateBody)) as {
        link: { id: string; slug: string; url: string; organizationId: string };
      };
      expect(updated.link).toMatchObject({
        id: created.link.id,
        slug: "renamed",
        url: "http://example.com/renamed",
        organizationId: orgA,
      });

      const foreignDelete = await readBody(
        await mcpPost(tokenA, 7, "tools/call", {
          name: "delete_link",
          arguments: { id: "b1" },
        }),
      );
      expect(foreignDelete.result?.isError).toBe(true);
      expect(toolText(foreignDelete)).toBe("Link not found");

      const deleteBody = await readBody(
        await mcpPost(tokenA, 8, "tools/call", {
          name: "delete_link",
          arguments: { id: created.link.id },
        }),
      );
      expect(deleteBody.result?.isError).toBeFalsy();
      expect(JSON.parse(toolText(deleteBody))).toEqual({
        deleted: true,
        id: created.link.id,
      });

      const gone = await readBody(
        await mcpPost(tokenA, 9, "tools/call", {
          name: "get_link",
          arguments: { id: created.link.id },
        }),
      );
      expect(gone.result?.isError).toBe(true);
      expect(toolText(gone)).toBe("Link not found");

      const rows = await storedLinks();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: "b1",
        slug: "theirs",
        url: "https://example.com/theirs",
        organizationId: orgB,
        clicks: 9,
      });

      const listedByB = await readBody(
        await mcpPost(tokenB, 10, "tools/call", {
          name: "list_links",
          arguments: {},
        }),
      );
      const listed = JSON.parse(toolText(listedByB)) as {
        links: Array<{ id: string }>;
      };
      expect(listed.links.map((link) => link.id)).toEqual(["b1"]);

      const used = await db
        .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, orgA));
      expect(used[0]?.lastUsedAt).toBeInstanceOf(Date);
    });

    it("rejects an empty delete id as invalid params and does not delete", async () => {
      await seed([
        { id: "keep", slug: "keep", url: "https://example.com/keep" },
      ]);
      const token = await mintToken(orgA, ownerA);
      const body = await readBody(
        await mcpPost(token, 1, "tools/call", {
          name: "delete_link",
          arguments: { id: "" },
        }),
      );
      expect(body.error).toBeUndefined();
      expect(body.result?.isError).toBe(true);
      expect(toolText(body)).toBe(
        "MCP error -32602: Input validation error: Invalid arguments for tool delete_link: Too small: expected string to have >=1 characters at id",
      );
      expect(await storedLinks()).toHaveLength(1);
    });
  });
});
