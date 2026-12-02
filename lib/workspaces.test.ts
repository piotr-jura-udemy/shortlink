import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { db as Db } from "./db";
import type * as SchemaModule from "./schema";
import type * as WorkspacesModule from "./workspaces";

const { requireSessionMock, setActiveOrganizationMock, revalidatePathMock } =
  vi.hoisted(() => ({
    requireSessionMock: vi.fn(),
    setActiveOrganizationMock: vi.fn(),
    revalidatePathMock: vi.fn(),
  }));

vi.mock("./session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session")>();
  return {
    ...actual,
    requireSession: requireSessionMock,
  };
});

vi.mock("./auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./auth")>();
  return {
    ...actual,
    auth: {
      ...actual.auth,
      api: {
        ...actual.auth.api,
        setActiveOrganization: setActiveOrganizationMock,
      },
    },
  };
});

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-workspaces-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("workspaces", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let workspaces: typeof WorkspacesModule;

  const userId = "user-workspaces";
  const personalOrgId = "org-personal-ws";
  const teamOrgId = "org-team-ws";
  const alphaTeamOrgId = "org-alpha-ws";
  const foreignOrgId = "org-foreign-ws";

  function sessionFor(activeOrganizationId: string | null = personalOrgId) {
    return {
      user: { id: userId, name: "Workspace User", email: "ws@example.com" },
      session: {
        id: "sess-ws",
        token: "token-ws",
        userId,
        activeOrganizationId,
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
    workspaces = await import("./workspaces");

    const now = new Date();
    await db.insert(schema.user).values({
      id: userId,
      name: "Workspace User",
      email: "ws@example.com",
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.organization).values([
      {
        id: teamOrgId,
        name: "Zebra Team",
        slug: "zebra-team",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: alphaTeamOrgId,
        name: "Alpha Team",
        slug: "alpha-team",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: personalOrgId,
        name: "Personal",
        slug: "personal-ws",
        createdAt: now,
        isPersonal: true,
      },
      {
        id: foreignOrgId,
        name: "Foreign",
        slug: "foreign-ws",
        createdAt: now,
        isPersonal: false,
      },
    ]);
    // Team memberships first so unordered member joins would not put personal first.
    await db.insert(schema.member).values([
      {
        id: nanoid(),
        organizationId: teamOrgId,
        userId,
        role: "member",
        createdAt: now,
      },
      {
        id: nanoid(),
        organizationId: alphaTeamOrgId,
        userId,
        role: "admin",
        createdAt: now,
      },
      {
        id: nanoid(),
        organizationId: personalOrgId,
        userId,
        role: "owner",
        createdAt: now,
      },
    ]);
    await db.insert(schema.session).values({
      id: "sess-ws",
      token: "token-ws",
      userId,
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
      activeOrganizationId: personalOrgId,
    });
  });

  beforeEach(() => {
    requireSessionMock.mockReset();
    setActiveOrganizationMock.mockReset();
    revalidatePathMock.mockReset();
    requireSessionMock.mockResolvedValue(sessionFor());
    setActiveOrganizationMock.mockResolvedValue(null);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("lists personal workspace before teams, then teams by name", async () => {
    const listed = await workspaces.listWorkspaces();

    expect(listed.map((w) => w.id)).toEqual([
      personalOrgId,
      alphaTeamOrgId,
      teamOrgId,
    ]);
    expect(listed[0]).toMatchObject({
      id: personalOrgId,
      isPersonal: true,
      role: "owner",
    });
    expect(listed[1]).toMatchObject({
      id: alphaTeamOrgId,
      isPersonal: false,
      name: "Alpha Team",
      role: "admin",
    });
    expect(listed[2]).toMatchObject({
      id: teamOrgId,
      isPersonal: false,
      name: "Zebra Team",
      role: "member",
    });
  });

  it("creates a named team as non-personal with the caller as owner", async () => {
    const result = await workspaces.createTeam({ name: "  Launch Crew  " });

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.workspace).toMatchObject({
      name: "Launch Crew",
      isPersonal: false,
      role: "owner",
    });
    expect(setActiveOrganizationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { organizationId: result.workspace.id },
      }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");

    const rows = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, result.workspace.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.isPersonal).toBe(false);
    expect(rows[0]?.name).toBe("Launch Crew");

    const memberships = await db
      .select()
      .from(schema.member)
      .where(eq(schema.member.organizationId, result.workspace.id));
    expect(memberships).toHaveLength(1);
    expect(memberships[0]).toMatchObject({
      userId,
      role: "owner",
    });

    const sessions = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.token, "token-ws"));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.activeOrganizationId).toBe(result.workspace.id);
  });

  it("rejects an empty team name", async () => {
    const result = await workspaces.createTeam({ name: "   " });
    expect(result).toEqual({
      success: false,
      error: "Team name is required",
    });
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("switches to an organization the user belongs to", async () => {
    const result = await workspaces.switchWorkspace({
      organizationId: teamOrgId,
    });

    expect(result).toEqual({
      success: true,
      workspace: expect.objectContaining({
        id: teamOrgId,
        isPersonal: false,
        role: "member",
      }),
    });
    expect(setActiveOrganizationMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: { organizationId: teamOrgId } }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");

    const sessions = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.token, "token-ws"));
    expect(sessions[0]?.activeOrganizationId).toBe(teamOrgId);
  });

  it("rejects switching to an organization the user does not belong to", async () => {
    const result = await workspaces.switchWorkspace({
      organizationId: foreignOrgId,
    });

    expect(result).toEqual({
      success: false,
      error: "Organization not found",
    });
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
