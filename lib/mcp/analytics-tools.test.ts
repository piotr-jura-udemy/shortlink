import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type * as ApiTokensModule from "../api-tokens";
import type { db as Db } from "../db";
import type * as SchemaModule from "../schema";
import type * as AnalyticsToolsModule from "./analytics-tools";
import type * as McpServerModule from "./server";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-mcp-analytics-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("mcp analytics tools", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let apiTokens: typeof ApiTokensModule;
  let analyticsTools: typeof AnalyticsToolsModule;
  let mcpServer: typeof McpServerModule;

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
    analyticsTools = await import("./analytics-tools");
    mcpServer = await import("./server");

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerA,
        name: "Owner A",
        email: "owner-a-analytics@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: ownerB,
        name: "Owner B",
        email: "owner-b-analytics@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.organization).values([
      {
        id: orgA,
        name: "Org A",
        slug: "org-a-mcp-analytics",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: orgB,
        name: "Org B",
        slug: "org-b-mcp-analytics",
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
    const now = new Date("2026-01-01T00:00:00.000Z");
    await db.insert(schema.links).values(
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

  function toolText(result: { content: Array<{ text: string }> }): unknown {
    return JSON.parse(result.content[0]?.text ?? "null");
  }

  describe("tool handlers", () => {
    it("returns a link click total and a not-found error", async () => {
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
          id: "theirs",
          slug: "theirs",
          url: "https://example.com/theirs",
          organizationId: orgB,
          clicks: 42,
        },
      ]);

      const found = await analyticsTools.getLinkClicksForMcp(orgA, "seven");
      expect(found.isError).toBeUndefined();
      expect(toolText(found)).toEqual({
        link: {
          id: "seven",
          slug: "seven",
          url: "https://example.com/seven",
          clicks: 7,
        },
      });

      const zero = await analyticsTools.getLinkClicksForMcp(orgA, "zero");
      expect(zero.isError).toBeUndefined();
      expect(toolText(zero)).toEqual({
        link: {
          id: "zero",
          slug: "zero",
          url: "https://example.com/zero",
          clicks: 0,
        },
      });

      const missing = await analyticsTools.getLinkClicksForMcp(orgA, "missing");
      expect(missing.isError).toBe(true);
      expect(missing.content[0]?.text).toBe("Link not found");

      const foreign = await analyticsTools.getLinkClicksForMcp(orgA, "theirs");
      expect(foreign.isError).toBe(true);
      expect(foreign.content[0]?.text).toBe("Link not found");
    });

    it("summarizes the token workspace, including an empty one", async () => {
      const empty = await analyticsTools.workspaceClickSummaryForMcp(orgA);
      expect(empty.isError).toBeUndefined();
      expect(toolText(empty)).toEqual({
        summary: { totalLinks: 0, totalClicks: 0 },
      });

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

      const summary = await analyticsTools.workspaceClickSummaryForMcp(orgA);
      expect(toolText(summary)).toEqual({
        summary: { totalLinks: 2, totalClicks: 7 },
      });
    });

    it("ranks with a limit other than 1 and with no limit", async () => {
      const empty = await analyticsTools.topLinksForMcp(orgA);
      expect(empty.isError).toBeUndefined();
      expect(toolText(empty)).toEqual({ links: [] });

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
        },
        {
          id: "z",
          slug: "z",
          url: "https://example.com/z",
          organizationId: orgB,
          clicks: 100,
        },
      ]);

      const unlimited = await analyticsTools.topLinksForMcp(orgA);
      expect(unlimited.isError).toBeUndefined();
      const unlimitedPayload = toolText(unlimited) as {
        links: Array<{ id: string }>;
      };
      expect(unlimitedPayload.links.map((link) => link.id)).toEqual([
        "a",
        "b",
        "c",
      ]);

      const limited = await analyticsTools.topLinksForMcp(orgA, 2);
      const limitedPayload = toolText(limited) as {
        links: Array<{ id: string; clicks: number }>;
      };
      expect(limitedPayload.links.map((link) => link.id)).toEqual(["a", "b"]);
      expect(limitedPayload.links[0]?.clicks).toBe(5);

      const foreign = await analyticsTools.topLinksForMcp(orgB);
      expect(toolText(foreign)).toEqual({
        links: [
          {
            id: "z",
            slug: "z",
            url: "https://example.com/z",
            clicks: 100,
          },
        ],
      });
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

    type ToolListBody = {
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

    type ToolCallBody = {
      result?: { content?: Array<{ text?: string }>; isError?: boolean };
      error?: { message?: string };
    };

    it("lists analytics tool metadata", async () => {
      const token = await mintToken(orgA, ownerA);
      const response = await mcpPost(token, 1, "tools/list", {});
      expect(response.status).toBe(200);
      const body = (await response.json()) as ToolListBody;
      const tools = body.result?.tools ?? [];

      const getClicks = tools.find((tool) => tool.name === "get_link_clicks");
      const summary = tools.find((tool) => tool.name === "workspace_click_summary");
      const top = tools.find((tool) => tool.name === "top_links");

      expect(getClicks?.title).toBe("Get link clicks");
      expect(getClicks?.description).toBe(
        "Return the click total for one short link in the authenticated workspace. Unknown ids and links in other workspaces are not found. A link with no clicks returns zero.",
      );
      expect(getClicks?.inputSchema?.properties?.id?.description).toBe("Link id");

      expect(summary?.title).toBe("Workspace click summary");
      expect(summary?.description).toBe(
        "Return how many short links the authenticated workspace has and the sum of their click totals.",
      );

      expect(top?.title).toBe("Top links");
      expect(top?.description).toBe(
        "Return short links in the authenticated workspace ordered by click total, highest first. Ties break by link id. Optional limit caps the rows.",
      );
      expect(top?.inputSchema?.properties?.limit?.description).toBe(
        "Max rows to return (1–100). Omit to use that cap.",
      );
    });

    it("calls analytics tools scoped to the token workspace", async () => {
      await seed([
        {
          id: "b",
          slug: "b-link",
          url: "https://example.com/b",
          clicks: 5,
          createdAt: new Date("2026-06-02T00:00:00.000Z"),
        },
        {
          id: "a",
          slug: "a-link",
          url: "https://example.com/a",
          clicks: 5,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        },
        {
          id: "c",
          slug: "c-link",
          url: "https://example.com/c",
          clicks: 1,
        },
        {
          id: "z",
          slug: "z-link",
          url: "https://example.com/z",
          organizationId: orgB,
          clicks: 100,
        },
      ]);
      const token = await mintToken(orgA, ownerA);

      const clicksResponse = await mcpPost(token, 2, "tools/call", {
        name: "get_link_clicks",
        arguments: { id: "a", organizationId: orgB },
      });
      expect(clicksResponse.status).toBe(200);
      const clicksBody = (await clicksResponse.json()) as ToolCallBody;
      expect(clicksBody.result?.isError).toBeFalsy();
      expect(JSON.parse(clicksBody.result?.content?.[0]?.text ?? "null")).toEqual({
        link: {
          id: "a",
          slug: "a-link",
          url: "https://example.com/a",
          clicks: 5,
        },
      });

      const missingResponse = await mcpPost(token, 3, "tools/call", {
        name: "get_link_clicks",
        arguments: { id: "z" },
      });
      const missingBody = (await missingResponse.json()) as ToolCallBody;
      expect(missingBody.result?.isError).toBe(true);
      expect(missingBody.result?.content?.[0]?.text).toBe("Link not found");

      const summaryResponse = await mcpPost(token, 4, "tools/call", {
        name: "workspace_click_summary",
        arguments: { organizationId: orgB },
      });
      const summaryBody = (await summaryResponse.json()) as ToolCallBody;
      expect(summaryBody.result?.isError).toBeFalsy();
      expect(JSON.parse(summaryBody.result?.content?.[0]?.text ?? "null")).toEqual({
        summary: { totalLinks: 3, totalClicks: 11 },
      });

      const topResponse = await mcpPost(token, 5, "tools/call", {
        name: "top_links",
        arguments: { limit: 2, organizationId: orgB },
      });
      const topBody = (await topResponse.json()) as ToolCallBody;
      expect(topBody.result?.isError).toBeFalsy();
      const topPayload = JSON.parse(
        topBody.result?.content?.[0]?.text ?? "null",
      ) as { links: Array<{ id: string }> };
      expect(topPayload.links.map((link) => link.id)).toEqual(["a", "b"]);

      const allResponse = await mcpPost(token, 6, "tools/call", {
        name: "top_links",
        arguments: {},
      });
      const allBody = (await allResponse.json()) as ToolCallBody;
      const allPayload = JSON.parse(
        allBody.result?.content?.[0]?.text ?? "null",
      ) as { links: Array<{ id: string }> };
      expect(allPayload.links.map((link) => link.id)).toEqual(["a", "b", "c"]);
    });

    it("rejects limit and id values outside the tool schema", async () => {
      await seed([
        { id: "a", slug: "a", url: "https://example.com/a", clicks: 2 },
        { id: "b", slug: "b", url: "https://example.com/b", clicks: 1 },
      ]);
      const token = await mintToken(orgA, ownerA);

      async function callTool(name: string, args: unknown) {
        const response = await mcpPost(token, 1, "tools/call", {
          name,
          arguments: args,
        });
        expect(response.status).toBe(200);
        return (await response.json()) as ToolCallBody;
      }

      function expectRejected(body: ToolCallBody, field: RegExp) {
        expect(body.result?.isError).toBe(true);
        const text = body.result?.content?.[0]?.text ?? "";
        expect(text).toMatch(/Input validation error/);
        expect(text).toMatch(field);
        expect(text).not.toBe("Link not found");
      }

      const limitZero = await callTool("top_links", { limit: 0 });
      expectRejected(limitZero, /limit/);

      const limitOver = await callTool("top_links", { limit: 101 });
      expectRejected(limitOver, /limit/);

      const limitFraction = await callTool("top_links", { limit: 1.5 });
      expectRejected(limitFraction, /limit/);

      const emptyId = await callTool("get_link_clicks", { id: "" });
      expectRejected(emptyId, /\bid\b/);

      const missingId = await callTool("get_link_clicks", {});
      expectRejected(missingId, /\bid\b/);

      const limitOne = await callTool("top_links", { limit: 1 });
      expect(limitOne.error).toBeUndefined();
      expect(limitOne.result?.isError).toBeFalsy();
      const onePayload = JSON.parse(
        limitOne.result?.content?.[0]?.text ?? "null",
      ) as { links: Array<{ id: string }> };
      expect(onePayload.links.map((link) => link.id)).toEqual(["a"]);

      const limitMax = await callTool("top_links", { limit: 100 });
      expect(limitMax.error).toBeUndefined();
      const maxPayload = JSON.parse(
        limitMax.result?.content?.[0]?.text ?? "null",
      ) as { links: Array<{ id: string }> };
      expect(maxPayload.links.map((link) => link.id)).toEqual(["a", "b"]);

      const realId = await callTool("get_link_clicks", { id: "b" });
      expect(realId.error).toBeUndefined();
      expect(JSON.parse(realId.result?.content?.[0]?.text ?? "null")).toEqual({
        link: {
          id: "b",
          slug: "b",
          url: "https://example.com/b",
          clicks: 1,
        },
      });
    });
  });
});
