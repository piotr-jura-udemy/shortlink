import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { db as Db } from "./db";
import type * as SchemaModule from "./schema";
import type { AuthError as AuthErrorType } from "./session";
import type * as ApiTokenActionsModule from "./api-token-actions";
import type * as ApiTokensModule from "./api-tokens";

const { requireSessionMock, revalidatePathMock } = vi.hoisted(() => ({
  requireSessionMock: vi.fn(),
  revalidatePathMock: vi.fn(),
}));

vi.mock("./session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session")>();
  return {
    ...actual,
    requireSession: requireSessionMock,
  };
});

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

const tmpDir = fs.mkdtempSync(
  path.join(os.tmpdir(), "shortlink-api-token-actions-"),
);
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("api token actions", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let actions: typeof ApiTokenActionsModule;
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
    actions = await import("./api-token-actions");
    apiTokens = await import("./api-tokens");
    ({ AuthError } = await import("./session"));

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerId,
        name: "Owner",
        email: "owner-actions@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: memberId,
        name: "Member",
        email: "member-actions@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.organization).values({
      id: teamOrgId,
      name: "Team",
      slug: "team-actions",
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
    revalidatePathMock.mockReset();
    await db.delete(schema.workspaceApiToken);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("generateApiToken requires a session and revalidates paths", async () => {
    requireSessionMock.mockRejectedValue(new AuthError("You must be signed in"));
    expect(await actions.generateApiToken({ organizationId: teamOrgId })).toEqual({
      success: false,
      error: "You must be signed in",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-actions@example.com"),
    );
    const result = await actions.generateApiToken({
      organizationId: teamOrgId,
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.token.startsWith(apiTokens.TOKEN_PREFIX)).toBe(true);
    expect(typeof result.meta.createdAt).toBe("string");
    expect(result.meta.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/settings");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");
  });

  it("rethrows unexpected errors from requireSession", async () => {
    requireSessionMock.mockRejectedValueOnce(new Error("db down"));
    await expect(
      actions.generateApiToken({ organizationId: teamOrgId }),
    ).rejects.toThrow("db down");

    requireSessionMock.mockRejectedValueOnce(new Error("db down"));
    await expect(
      actions.regenerateApiToken({ organizationId: teamOrgId }),
    ).rejects.toThrow("db down");

    requireSessionMock.mockRejectedValueOnce(new Error("db down"));
    await expect(
      actions.revokeApiToken({ organizationId: teamOrgId }),
    ).rejects.toThrow("db down");
  });

  it("generateApiToken rejects blank organizationId", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-actions@example.com"),
    );
    expect(await actions.generateApiToken({ organizationId: "  " })).toEqual({
      success: false,
      error: "Organization is required",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("regenerateApiToken and revokeApiToken reject blank organizationId", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-actions@example.com"),
    );
    expect(await actions.regenerateApiToken({ organizationId: "  " })).toEqual({
      success: false,
      error: "Organization is required",
    });
    expect(await actions.revokeApiToken({ organizationId: "" })).toEqual({
      success: false,
      error: "Organization is required",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("regenerateApiToken and revokeApiToken require a session", async () => {
    requireSessionMock.mockRejectedValue(new AuthError("You must be signed in"));
    expect(
      await actions.regenerateApiToken({ organizationId: teamOrgId }),
    ).toEqual({
      success: false,
      error: "You must be signed in",
    });
    expect(await actions.revokeApiToken({ organizationId: teamOrgId })).toEqual({
      success: false,
      error: "You must be signed in",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("members cannot generate; owners can regenerate and revoke", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member", "member-actions@example.com"),
    );
    expect(
      await actions.generateApiToken({ organizationId: teamOrgId }),
    ).toEqual({
      success: false,
      error: "You do not have permission to manage API tokens",
    });

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-actions@example.com"),
    );
    const first = await actions.generateApiToken({ organizationId: teamOrgId });
    expect(first.success).toBe(true);
    if (!first.success) return;

    revalidatePathMock.mockClear();
    const second = await actions.regenerateApiToken({
      organizationId: teamOrgId,
    });
    expect(second.success).toBe(true);
    if (!second.success) return;
    expect(second.token).not.toBe(first.token);
    expect(await apiTokens.verifyWorkspaceApiToken(first.token)).toBeNull();
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/settings");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");

    revalidatePathMock.mockClear();
    const revoked = await actions.revokeApiToken({
      organizationId: teamOrgId,
    });
    expect(revoked).toEqual({ success: true });
    expect(await apiTokens.verifyWorkspaceApiToken(second.token)).toBeNull();
    const rows = await db
      .select()
      .from(schema.workspaceApiToken)
      .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
    expect(rows).toHaveLength(0);
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/settings");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");
  });

  it("regenerate and revoke return DAL failures without revalidating", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner", "owner-actions@example.com"),
    );
    expect(
      await actions.regenerateApiToken({ organizationId: teamOrgId }),
    ).toEqual({
      success: false,
      error: "No API token exists; generate one first",
    });
    expect(await actions.revokeApiToken({ organizationId: teamOrgId })).toEqual({
      success: false,
      error: "No API token exists",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();

    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member", "member-actions@example.com"),
    );
    await apiTokens.generateWorkspaceApiToken({
      userId: ownerId,
      organizationId: teamOrgId,
    });
    expect(
      await actions.regenerateApiToken({ organizationId: teamOrgId }),
    ).toEqual({
      success: false,
      error: "You do not have permission to manage API tokens",
    });
    expect(await actions.revokeApiToken({ organizationId: teamOrgId })).toEqual({
      success: false,
      error: "You do not have permission to manage API tokens",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
