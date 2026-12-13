import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { db as Db } from "../db";
import type * as ApiTokensModule from "../api-tokens";
import type * as SchemaModule from "../schema";
import type * as McpServerModule from "./server";
import type * as McpAuthModule from "./auth";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-mcp-server-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("mcp server tools", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let apiTokens: typeof ApiTokensModule;
  let mcpServer: typeof McpServerModule;
  let mcpAuth: typeof McpAuthModule;

  const ownerA = "user-owner-a";
  const ownerB = "user-owner-b";
  const orgA = "org-a";
  const orgB = "org-b";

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
    ({ db } = await import("../db"));
    schema = await import("../schema");
    apiTokens = await import("../api-tokens");
    mcpServer = await import("./server");
    mcpAuth = await import("./auth");

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerA,
        name: "Owner A",
        email: "owner-a-mcp@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: ownerB,
        name: "Owner B",
        email: "owner-b-mcp@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.organization).values([
      {
        id: orgA,
        name: "Org A",
        slug: "org-a-mcp",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: orgB,
        name: "Org B",
        slug: "org-b-mcp",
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
    }>,
  ) {
    const now = new Date();
    await db.insert(schema.links).values(
      rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        url: row.url,
        organizationId: row.organizationId ?? orgA,
        clicks: row.clicks ?? 0,
        createdAt: now,
        updatedAt: now,
      })),
    );
  }

  describe("listLinksForMcp / getLinkForMcp", () => {
    it("lists only the authenticated workspace links and serializes dates", async () => {
      await seed([
        {
          id: "a1",
          slug: "alpha",
          url: "https://example.com/a",
          organizationId: orgA,
          clicks: 3,
        },
        {
          id: "b1",
          slug: "beta",
          url: "https://example.com/b",
          organizationId: orgB,
        },
        {
          id: "a2",
          slug: "gamma",
          url: "https://example.com/g",
          organizationId: orgA,
        },
      ]);

      const listed = await mcpServer.listLinksForMcp(orgA);
      expect(listed).toHaveLength(2);
      expect(listed.map((l) => l.id).sort()).toEqual(["a1", "a2"]);
      expect(listed.every((l) => l.organizationId === orgA)).toBe(true);
      expect(listed[0]?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(listed.find((l) => l.id === "a1")?.clicks).toBe(3);
    });

    it("filters by search and applies limit other than 1", async () => {
      await seed([
        { id: "1", slug: "docs", url: "https://example.com/docs" },
        { id: "2", slug: "blog", url: "https://example.com/blog" },
        { id: "3", slug: "docs-api", url: "https://example.com/api" },
        { id: "4", slug: "other", url: "https://other.test/x" },
      ]);

      const searched = await mcpServer.listLinksForMcp(orgA, {
        search: "docs",
      });
      expect(searched.map((l) => l.id).sort()).toEqual(["1", "3"]);

      const limited = await mcpServer.listLinksForMcp(orgA, {
        search: "example.com",
        limit: 2,
      });
      expect(limited).toHaveLength(2);

      const uncapped = await mcpServer.listLinksForMcp(orgA, {
        search: "example.com",
      });
      expect(uncapped.length).toBeGreaterThan(2);
    });

    it("caps list_links results at LIST_LINKS_MAX_LIMIT even if a larger limit is passed", async () => {
      const overflow = 3;
      const total = mcpServer.LIST_LINKS_MAX_LIMIT + overflow;
      await seed(
        Array.from({ length: total }, (_, i) => ({
          id: `cap-${i}`,
          slug: `cap-${i}`,
          url: `https://example.com/${i}`,
        })),
      );

      const cappedAtMax = await mcpServer.listLinksForMcp(orgA, {
        limit: mcpServer.LIST_LINKS_MAX_LIMIT + overflow,
      });
      expect(cappedAtMax).toHaveLength(mcpServer.LIST_LINKS_MAX_LIMIT);

      const all = await mcpServer.listLinksForMcp(orgA);
      expect(all).toHaveLength(total);
    });

    it("gets a link by id and isolates cross-workspace ids", async () => {
      await seed([
        { id: "mine", slug: "mine", url: "https://example.com/mine" },
        {
          id: "theirs",
          slug: "theirs",
          url: "https://example.com/theirs",
          organizationId: orgB,
        },
      ]);

      const found = await mcpServer.getLinkForMcp(orgA, { id: "mine" });
      expect(found).toMatchObject({
        id: "mine",
        slug: "mine",
        url: "https://example.com/mine",
        organizationId: orgA,
      });
      expect(found?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      expect(await mcpServer.getLinkForMcp(orgA, { id: "theirs" })).toBeNull();
      expect(await mcpServer.getLinkForMcp(orgA, { id: "missing" })).toBeNull();
    });
  });

  describe("handleMcpHttpRequest", () => {
    async function mintToken(organizationId: string, userId: string) {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId,
        organizationId,
      });
      expect(created.success).toBe(true);
      if (!created.success) throw new Error("expected token");
      return created.token;
    }

    async function mcpPost(token: string, id: number, method: string, params: unknown) {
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

    it("returns 401 with WWW-Authenticate when the bearer token is missing", async () => {
      const response = await mcpServer.handleMcpHttpRequest(
        new Request("http://localhost:3000/api/mcp", { method: "POST" }),
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe(
        mcpAuth.MCP_WWW_AUTHENTICATE_MISSING,
      );
      expect(response.headers.get("Content-Type")).toBe("application/json");
      await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    });

    it("closes the transport and server after each request", async () => {
      const token = await mintToken(orgA, ownerA);
      const transportClose = vi.spyOn(
        WebStandardStreamableHTTPServerTransport.prototype,
        "close",
      );
      const serverClose = vi.spyOn(McpServer.prototype, "close");
      try {
        const response = await mcpPost(token, 1, "initialize", {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        });
        expect(response.status).toBe(200);
        expect(transportClose).toHaveBeenCalled();
        expect(serverClose).toHaveBeenCalled();
      } finally {
        transportClose.mockRestore();
        serverClose.mockRestore();
      }
    });

    it("exposes list_links and get_link metadata via tools/list", async () => {
      const token = await mintToken(orgA, ownerA);
      const response = await mcpPost(token, 1, "tools/list", {});
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        result?: {
          tools?: Array<{
            name?: string;
            title?: string;
            description?: string;
            inputSchema?: {
              properties?: Record<string, { description?: string }>;
            };
          }>;
        };
      };
      const tools = body.result?.tools ?? [];
      const listLinks = tools.find((t) => t.name === "list_links");
      const getLink = tools.find((t) => t.name === "get_link");

      expect(listLinks?.title).toBe("List links");
      expect(listLinks?.description).toBe(
        "List short links in the authenticated workspace. Optional search matches slug or URL; optional limit caps how many rows are returned.",
      );
      expect(listLinks?.inputSchema?.properties?.search?.description).toBe(
        "Case-sensitive substring match against slug or URL",
      );
      expect(listLinks?.inputSchema?.properties?.limit?.description).toBe(
        `Max rows to return (1–${mcpServer.LIST_LINKS_MAX_LIMIT})`,
      );

      expect(getLink?.title).toBe("Get link");
      expect(getLink?.description).toBe(
        "Fetch one short link by id in the authenticated workspace. Returns not found for unknown or cross-workspace ids.",
      );
      expect(getLink?.inputSchema?.properties?.id?.description).toBe("Link id");
    });

    it("initializes and calls list_links / get_link scoped to the token workspace", async () => {
      await seed([
        { id: "a1", slug: "alpha", url: "https://example.com/a" },
        { id: "a2", slug: "alpha-two", url: "https://example.com/a2" },
        { id: "a3", slug: "gamma", url: "https://example.com/g" },
        {
          id: "b1",
          slug: "beta",
          url: "https://example.com/b",
          organizationId: orgB,
        },
      ]);
      const token = await mintToken(orgA, ownerA);

      const initResponse = await mcpPost(token, 1, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      });
      expect(initResponse.status).toBe(200);
      const initBody = (await initResponse.json()) as {
        result?: { serverInfo?: { name?: string } };
      };
      expect(initBody.result?.serverInfo?.name).toBe(mcpServer.MCP_SERVER_NAME);

      const listResponse = await mcpPost(token, 2, "tools/call", {
        name: "list_links",
        arguments: { search: "alpha", limit: 2 },
      });
      expect(listResponse.status).toBe(200);
      const listBody = (await listResponse.json()) as {
        result?: { content?: Array<{ text?: string }>; isError?: boolean };
      };
      expect(listBody.result?.isError).toBeFalsy();
      const listPayload = JSON.parse(
        listBody.result?.content?.[0]?.text ?? "null",
      ) as { links: Array<{ id: string }> };
      expect(listPayload.links.map((l) => l.id).sort()).toEqual(["a1", "a2"]);

      const getOkResponse = await mcpPost(token, 3, "tools/call", {
        name: "get_link",
        arguments: { id: "a1" },
      });
      expect(getOkResponse.status).toBe(200);
      const getOkBody = (await getOkResponse.json()) as {
        result?: { content?: Array<{ text?: string }>; isError?: boolean };
      };
      expect(getOkBody.result?.isError).toBeFalsy();
      const getOkPayload = JSON.parse(
        getOkBody.result?.content?.[0]?.text ?? "null",
      ) as { link: { id: string; slug: string } };
      expect(getOkPayload.link).toMatchObject({ id: "a1", slug: "alpha" });

      const getResponse = await mcpPost(token, 4, "tools/call", {
        name: "get_link",
        arguments: { id: "b1" },
      });
      expect(getResponse.status).toBe(200);
      const getBody = (await getResponse.json()) as {
        result?: { content?: Array<{ text?: string }>; isError?: boolean };
      };
      expect(getBody.result?.isError).toBe(true);
      expect(getBody.result?.content?.[0]?.text).toBe("Link not found");

      const rows = await db
        .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, orgA));
      expect(rows[0]?.lastUsedAt).toBeInstanceOf(Date);
    });
  });
});
