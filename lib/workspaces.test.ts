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
      slug: "launch-crew",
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
    expect(rows[0]?.slug).toBe("launch-crew");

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

  it("creates teams with slugified names including fallbacks", async () => {
    const punctuated = await workspaces.createTeam({
      name: "--Hello!!!World--",
    });
    expect(punctuated.success).toBe(true);
    if (!punctuated.success) return;
    expect(punctuated.workspace.slug).toBe("hello-world");

    const symbolsOnly = await workspaces.createTeam({ name: "!!!" });
    expect(symbolsOnly.success).toBe(true);
    if (!symbolsOnly.success) return;
    expect(symbolsOnly.workspace.slug).toBe("team");
  });

  it("retries with a suffix when the base slug already exists", async () => {
    await db.insert(schema.organization).values({
      id: nanoid(),
      name: "Taken",
      slug: "collision-slug",
      createdAt: new Date(),
      isPersonal: false,
    });

    const result = await workspaces.createTeam({ name: "Collision Slug" });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.workspace.slug).not.toBe("collision-slug");
    expect(result.workspace.slug.startsWith("collision-slug-")).toBe(true);
    expect(result.workspace.slug.length).toBeGreaterThan(
      "collision-slug-".length,
    );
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

  it("rolls back the team when activation fails", async () => {
    setActiveOrganizationMock.mockRejectedValueOnce(new Error("activate failed"));

    const before = await db.select().from(schema.organization);
    const result = await workspaces.createTeam({ name: "Rollback Crew" });

    expect(result).toEqual({
      success: false,
      error: "activate failed",
    });
    expect(revalidatePathMock).not.toHaveBeenCalled();

    const after = await db.select().from(schema.organization);
    expect(after).toHaveLength(before.length);
    expect(after.some((row) => row.name === "Rollback Crew")).toBe(false);
  });

  it("rejects activation when the session token is missing", async () => {
    requireSessionMock.mockResolvedValue({
      user: { id: userId, name: "Workspace User", email: "ws@example.com" },
      session: {
        id: "sess-ws",
        token: "",
        userId,
        activeOrganizationId: personalOrgId,
      },
    });

    const before = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.userId, userId));

    const result = await workspaces.switchWorkspace({
      organizationId: alphaTeamOrgId,
    });
    expect(result).toEqual({
      success: false,
      error: "Session token is required",
    });
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();

    const after = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.userId, userId));
    expect(after[0]?.activeOrganizationId).toBe(before[0]?.activeOrganizationId);
  });

  it("rejects activation when the session token is unknown", async () => {
    requireSessionMock.mockResolvedValue({
      user: { id: userId, name: "Workspace User", email: "ws@example.com" },
      session: {
        id: "sess-missing",
        token: "token-does-not-exist",
        userId,
        activeOrganizationId: personalOrgId,
      },
    });

    const result = await workspaces.switchWorkspace({
      organizationId: alphaTeamOrgId,
    });
    expect(result).toEqual({
      success: false,
      error: "Session not found",
    });
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("rethrows non-unique errors while creating a team", async () => {
    const transactionSpy = vi
      .spyOn(db, "transaction")
      .mockRejectedValueOnce(new Error("disk I/O error"));

    await expect(
      workspaces.createTeam({ name: "Boom Crew" }),
    ).rejects.toThrow("disk I/O error");
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();

    transactionSpy.mockRestore();
  });

  it("reverts the session active org when setActiveOrganization fails", async () => {
    await db
      .update(schema.session)
      .set({ activeOrganizationId: personalOrgId })
      .where(eq(schema.session.token, "token-ws"));
    requireSessionMock.mockResolvedValue(sessionFor(personalOrgId));
    setActiveOrganizationMock.mockRejectedValueOnce(
      new Error("cookie refresh failed"),
    );

    const result = await workspaces.switchWorkspace({
      organizationId: teamOrgId,
    });

    expect(result).toEqual({
      success: false,
      error: "cookie refresh failed",
    });

    const sessions = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.token, "token-ws"));
    expect(sessions[0]?.activeOrganizationId).toBe(personalOrgId);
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

  it("rejects an empty organization id when switching", async () => {
    const result = await workspaces.switchWorkspace({ organizationId: "  " });
    expect(result).toEqual({
      success: false,
      error: "Organization is required",
    });
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
  });

  it("returns unauthorized when createTeam is called logged out", async () => {
    requireSessionMock.mockRejectedValueOnce(
      new (await import("./session")).AuthError("You must be signed in"),
    );
    const result = await workspaces.createTeam({ name: "Nope" });
    expect(result).toEqual({
      success: false,
      error: "You must be signed in",
    });
  });

  it("rethrows unexpected errors from requireSession", async () => {
    requireSessionMock.mockRejectedValueOnce(new Error("db down"));
    await expect(workspaces.createTeam({ name: "Nope" })).rejects.toThrow(
      "db down",
    );
  });

});
