import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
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
import type * as McpAuthModule from "./auth";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-mcp-auth-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("mcp auth", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let apiTokens: typeof ApiTokensModule;
  let mcpAuth: typeof McpAuthModule;

  const ownerId = "user-owner";
  const orgId = "org-team";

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
    mcpAuth = await import("./auth");

    const now = new Date();
    await db.insert(schema.user).values({
      id: ownerId,
      name: "Owner",
      email: "owner-mcp-auth@example.com",
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.organization).values({
      id: orgId,
      name: "Team",
      slug: "team-mcp-auth",
      createdAt: now,
      isPersonal: false,
    });
    await db.insert(schema.member).values({
      id: "mem-owner",
      organizationId: orgId,
      userId: ownerId,
      role: "owner",
      createdAt: now,
    });
  });

  beforeEach(async () => {
    await db.delete(schema.workspaceApiToken);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function requestWithAuth(authorization: string | null): Request {
    const headers = new Headers();
    if (authorization !== null) {
      headers.set("Authorization", authorization);
    }
    return new Request("http://localhost:3000/api/mcp", { headers });
  }

  async function expectUnauthorized(
    response: Response,
    missing: boolean,
  ) {
    expect(response.status).toBe(401);
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(response.headers.get("WWW-Authenticate")).toBe(
      missing
        ? mcpAuth.MCP_WWW_AUTHENTICATE_MISSING
        : mcpAuth.MCP_WWW_AUTHENTICATE,
    );
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  }

  describe("parseBearerAuthorization", () => {
    it("accepts Bearer tokens and rejects malformed values", () => {
      expect(mcpAuth.parseBearerAuthorization("Bearer slk_abc123")).toBe(
        "slk_abc123",
      );
      expect(mcpAuth.parseBearerAuthorization("bearer slk_lower")).toBe(
        "slk_lower",
      );
      expect(mcpAuth.parseBearerAuthorization("Bearer  slk_double")).toBe(
        "slk_double",
      );
      expect(mcpAuth.parseBearerAuthorization("")).toBeNull();
      expect(mcpAuth.parseBearerAuthorization("Bearer")).toBeNull();
      expect(mcpAuth.parseBearerAuthorization("Bearer ")).toBeNull();
      expect(mcpAuth.parseBearerAuthorization("Basic slk_abc123")).toBeNull();
      expect(mcpAuth.parseBearerAuthorization("Bearer tok extra")).toBeNull();
      expect(mcpAuth.parseBearerAuthorization("xBearer slk_abc123")).toBeNull();
    });
  });

  describe("extractBearerToken", () => {
    it("reads the token from a Bearer Authorization header", () => {
      expect(
        mcpAuth.extractBearerToken(requestWithAuth("Bearer slk_abc123")),
      ).toBe("slk_abc123");
      expect(
        mcpAuth.extractBearerToken(requestWithAuth("bearer slk_lower")),
      ).toBe("slk_lower");
      // `\s+` must accept more than one space between scheme and token
      expect(
        mcpAuth.extractBearerToken(requestWithAuth("Bearer  slk_double")),
      ).toBe("slk_double");
    });

    it("rejects missing, empty, and malformed Authorization headers", () => {
      // Missing header must not throw — RegExp.exec(null) would coerce to "null"
      // and look like a clean miss if the null guard were deleted, so also assert
      // that parseBearerAuthorization throws on null (via .length).
      expect(() =>
        mcpAuth.extractBearerToken(requestWithAuth(null)),
      ).not.toThrow();
      expect(mcpAuth.extractBearerToken(requestWithAuth(null))).toBeNull();
      expect(() =>
        mcpAuth.parseBearerAuthorization(null as unknown as string),
      ).toThrowError(
        new TypeError("Bearer authorization header must be a string"),
      );

      expect(mcpAuth.extractBearerToken(requestWithAuth(""))).toBeNull();
      expect(mcpAuth.extractBearerToken(requestWithAuth("Bearer"))).toBeNull();
      expect(mcpAuth.extractBearerToken(requestWithAuth("Bearer "))).toBeNull();
      expect(
        mcpAuth.extractBearerToken(requestWithAuth("Basic slk_abc123")),
      ).toBeNull();
      expect(
        mcpAuth.extractBearerToken(requestWithAuth("Bearer tok extra")),
      ).toBeNull();
      // Leading `^` must reject a Bearer match that is not at the start
      expect(
        mcpAuth.extractBearerToken(requestWithAuth("xBearer slk_abc123")),
      ).toBeNull();
    });
  });

  describe("unauthorizedMcpResponse", () => {
    it("returns JSON 401 with Content-Type and WWW-Authenticate", async () => {
      const invalid = mcpAuth.unauthorizedMcpResponse(false);
      await expectUnauthorized(invalid, false);

      const missing = mcpAuth.unauthorizedMcpResponse(true);
      await expectUnauthorized(missing, true);

      // Default argument is the invalid-token challenge
      const defaulted = mcpAuth.unauthorizedMcpResponse();
      await expectUnauthorized(defaulted, false);
    });
  });

  describe("authenticateMcpRequest", () => {
    it("returns missing-token 401 without calling verify", async () => {
      const verify = vi.spyOn(apiTokens, "verifyWorkspaceApiToken");
      try {
        const missing = await mcpAuth.authenticateMcpRequest(
          requestWithAuth(null),
        );
        expect(missing).toBeInstanceOf(Response);
        if (!(missing instanceof Response)) throw new Error("expected Response");
        await expectUnauthorized(missing, true);
        expect(verify).not.toHaveBeenCalled();

        const empty = await mcpAuth.authenticateMcpRequest(
          requestWithAuth("Bearer "),
        );
        expect(empty).toBeInstanceOf(Response);
        if (!(empty instanceof Response)) throw new Error("expected Response");
        await expectUnauthorized(empty, true);
        expect(verify).not.toHaveBeenCalled();
      } finally {
        verify.mockRestore();
      }
    });

    it("returns invalid-token 401 for unknown tokens", async () => {
      const invalid = await mcpAuth.authenticateMcpRequest(
        requestWithAuth("Bearer slk_not-real"),
      );
      expect(invalid).toBeInstanceOf(Response);
      if (!(invalid instanceof Response)) throw new Error("expected Response");
      await expectUnauthorized(invalid, false);
    });

    it("returns 401 after the token is revoked", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: orgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) throw new Error("expected token");

      await apiTokens.revokeWorkspaceApiToken({
        userId: ownerId,
        organizationId: orgId,
      });

      const result = await mcpAuth.authenticateMcpRequest(
        requestWithAuth(`Bearer ${created.token}`),
      );
      expect(result).toBeInstanceOf(Response);
      if (!(result instanceof Response)) throw new Error("expected Response");
      await expectUnauthorized(result, false);
    });

    it("resolves the workspace and refreshes last_used_at for a valid token", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: orgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) throw new Error("expected token");

      const result = await mcpAuth.authenticateMcpRequest(
        requestWithAuth(`Bearer ${created.token}`),
      );
      expect(mcpAuth.isMcpAuthSuccess(result)).toBe(true);
      if (!mcpAuth.isMcpAuthSuccess(result)) {
        throw new Error("expected success");
      }
      expect(result.organizationId).toBe(orgId);

      const rows = await db
        .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, orgId));
      expect(rows[0]?.lastUsedAt).toBeInstanceOf(Date);
    });
  });
});
