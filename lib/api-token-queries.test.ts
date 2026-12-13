import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { db as Db } from "./db";
import type * as SchemaModule from "./schema";
import type { AuthError as AuthErrorType } from "./session";
import type * as ApiTokenQueriesModule from "./api-token-queries";
import type * as ApiTokensModule from "./api-tokens";

const { requireSessionMock } = vi.hoisted(() => ({
  requireSessionMock: vi.fn(),
}));

vi.mock("./session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session")>();
  return {
    ...actual,
    requireSession: requireSessionMock,
  };
});

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

const tmpDir = fs.mkdtempSync(
  path.join(os.tmpdir(), "shortlink-api-token-queries-"),
);
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("api token queries", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let queries: typeof ApiTokenQueriesModule;
  let apiTokens: typeof ApiTokensModule;
  let AuthError: typeof AuthErrorType;

  const ownerId = "user-owner";
  const memberId = "user-member";
  const teamOrgId = "org-team";

  function sessionFor(userId: string, name: string, email: string) {
    return {
      user: { id: userId, name, email },
      session: {
        id: `sess-${userId}`,
        token: `token-${userId}`,
        userId,
        activeOrganizationId: teamOrgId,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    };
  }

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
    schema = await import("./schema");
    queries = await import("./api-token-queries");
    apiTokens = await import("./api-tokens");
    ({ AuthError } = await import("./session"));

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerId,
        name: "Owner",
        email: "owner-queries@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: memberId,
        name: "Member",
        email: "member-queries@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.organization).values({
      id: teamOrgId,
      name: "Team",
      slug: "team-queries",
      isPersonal: false,
      createdAt: now,
    });
    await db.insert(schema.member).values([
      {
        id: "mem-owner",
        organizationId: teamOrgId,
        userId: ownerId,
        role: "owner",
        createdAt: now,
      },
      {
        id: "mem-member",
        organizationId: teamOrgId,
        userId: memberId,
        role: "member",
        createdAt: now,
      },
    ]);
  });

  beforeEach(async () => {
    requireSessionMock.mockReset();
    await db.delete(schema.workspaceApiToken);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("getApiTokenStatus serializes dates and allows members to read", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-queries@example.com"),
    );
    const created = await apiTokens.generateWorkspaceApiToken({
      userId: ownerId,
      organizationId: teamOrgId,
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member", "member-queries@example.com"),
    );
    const status = await queries.getApiTokenStatus({
      organizationId: teamOrgId,
    });
    expect(status.success).toBe(true);
    if (!status.success) return;
    expect(status.meta?.tokenPrefix).toBe(created.meta.tokenPrefix);
    expect(typeof status.meta?.createdAt).toBe("string");
    expect(status.meta?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(status.meta?.lastUsedAt).toBeNull();
    expect(JSON.stringify(status)).not.toContain(created.token);
  });

  it("getApiTokenStatus requires a session", async () => {
    requireSessionMock.mockRejectedValue(new AuthError("You must be signed in"));
    expect(
      await queries.getApiTokenStatus({ organizationId: teamOrgId }),
    ).toEqual({
      success: false,
      error: "You must be signed in",
    });
  });

  it("rethrows unexpected errors from requireSession", async () => {
    requireSessionMock.mockRejectedValueOnce(new Error("db down"));
    await expect(
      queries.getApiTokenStatus({ organizationId: teamOrgId }),
    ).rejects.toThrow("db down");
  });

  it("getApiTokenStatus rejects blank organizationId", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-queries@example.com"),
    );
    expect(await queries.getApiTokenStatus({ organizationId: "  " })).toEqual({
      success: false,
      error: "Organization is required",
    });
  });

  it("getApiTokenStatus returns DAL failures for non-members", async () => {
    requireSessionMock.mockResolvedValue({
      user: {
        id: "user-outsider",
        name: "Outsider",
        email: "outsider@example.com",
      },
      session: {
        id: "sess-outsider",
        token: "token-outsider",
        userId: "user-outsider",
        activeOrganizationId: teamOrgId,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    expect(
      await queries.getApiTokenStatus({ organizationId: teamOrgId }),
    ).toEqual({
      success: false,
      error: "Organization not found",
    });
  });

  it("serializeApiTokenMeta includes lastUsedAt when set", () => {
    const usedAt = new Date("2026-03-04T05:06:07.000Z");
    expect(
      queries.serializeApiTokenMeta({
        organizationId: teamOrgId,
        tokenPrefix: "slk_zzzz",
        createdBy: ownerId,
        createdAt: new Date("2026-01-15T12:00:00.000Z"),
        lastUsedAt: usedAt,
      }),
    ).toEqual({
      organizationId: teamOrgId,
      tokenPrefix: "slk_zzzz",
      createdBy: ownerId,
      createdAt: "2026-01-15T12:00:00.000Z",
      lastUsedAt: "2026-03-04T05:06:07.000Z",
    });
  });
});
