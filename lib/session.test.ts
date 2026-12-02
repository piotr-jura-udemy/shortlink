import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { db as Db } from "./db";
import type * as SchemaModule from "./schema";
import type * as SessionModule from "./session";

const {
  getSessionMock,
  setActiveOrganizationMock,
  ensurePersonalOrganizationMock,
  headersMock,
  headerStore,
} = vi.hoisted(() => {
  const headerStore = new Headers({ "x-test": "1" });
  return {
    getSessionMock: vi.fn(),
    setActiveOrganizationMock: vi.fn(),
    ensurePersonalOrganizationMock: vi.fn(),
    headersMock: vi.fn(async () => headerStore),
    headerStore,
  };
});

vi.mock("next/headers", () => ({
  headers: headersMock,
}));

vi.mock("./auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./auth")>();
  return {
    ...actual,
    ensurePersonalOrganization: ensurePersonalOrganizationMock,
    auth: {
      api: {
        getSession: getSessionMock,
        setActiveOrganization: setActiveOrganizationMock,
      },
    },
  };
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-session-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("active organization membership", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let session: typeof SessionModule;

  const userId = "user-member";
  const personalOrgId = "org-personal";
  const teamOrgId = "org-team";
  const foreignOrgId = "org-foreign";

  function sessionWithActiveOrg(activeOrganizationId: string | null) {
    return {
      user: { id: userId, name: "Member", email: "member@example.com" },
      session: { id: "sess-1", userId, activeOrganizationId },
    };
  }

  beforeAll(async () => {
    process.env.SQLITE_PATH = dbPath;
    process.env.BETTER_AUTH_SECRET =
      process.env.BETTER_AUTH_SECRET ?? "test-secret-at-least-32-characters-long";
    process.env.BETTER_AUTH_URL =
      process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
    execSync("npx drizzle-kit migrate", {
      stdio: "pipe",
      env: { ...process.env, SQLITE_PATH: dbPath },
      cwd: process.cwd(),
    });
    ({ db } = await import("./db"));
    schema = await import("./schema");
    session = await import("./session");

    const now = new Date();
    await db.insert(schema.user).values({
      id: userId,
      name: "Member",
      email: "member@example.com",
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.organization).values([
      {
        id: teamOrgId,
        name: "Team",
        slug: "team",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: personalOrgId,
        name: "Personal",
        slug: "personal",
        createdAt: now,
        isPersonal: true,
      },
      {
        id: foreignOrgId,
        name: "Foreign",
        slug: "foreign",
        createdAt: now,
        isPersonal: false,
      },
    ]);
    // Team membership inserted first so a naive "first membership" lookup
    // would pick the team instead of the personal workspace.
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
        organizationId: personalOrgId,
        userId,
        role: "owner",
        createdAt: now,
      },
    ]);
  });

  beforeEach(() => {
    getSessionMock.mockReset();
    setActiveOrganizationMock.mockReset();
    ensurePersonalOrganizationMock.mockReset();
    ensurePersonalOrganizationMock.mockResolvedValue(personalOrgId);
    setActiveOrganizationMock.mockResolvedValue(null);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("getSession forwards next/headers into Better Auth", async () => {
    getSessionMock.mockResolvedValue(sessionWithActiveOrg(personalOrgId));

    await session.getSession();

    expect(getSessionMock).toHaveBeenCalledWith({ headers: headerStore });
  });

  it("requireSession throws when there is no session", async () => {
    getSessionMock.mockResolvedValue(null);

    await expect(session.requireSession()).rejects.toMatchObject({
      name: "AuthError",
      message: "You must be signed in",
    });
  });

  it("keeps the active organization when the user is a member", async () => {
    getSessionMock.mockResolvedValue(sessionWithActiveOrg(personalOrgId));

    const { organizationId } = await session.requireActiveOrganization();

    expect(organizationId).toBe(personalOrgId);
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
  });

  it("keeps an active team workspace when the user is a member", async () => {
    getSessionMock.mockResolvedValue(sessionWithActiveOrg(teamOrgId));

    const { organizationId } = await session.requireActiveOrganization();

    expect(organizationId).toBe(teamOrgId);
    expect(setActiveOrganizationMock).not.toHaveBeenCalled();
  });

  it("does not authorize an active organization the user is not a member of", async () => {
    // e.g. the user was removed from the org but their session still points at it.
    getSessionMock.mockResolvedValue(sessionWithActiveOrg(foreignOrgId));

    const { organizationId } = await session.requireActiveOrganization();

    expect(organizationId).not.toBe(foreignOrgId);
    expect(organizationId).not.toBe(teamOrgId);
    expect(organizationId).toBe(personalOrgId);
    expect(ensurePersonalOrganizationMock).toHaveBeenCalledWith({
      id: userId,
      name: "Member",
      email: "member@example.com",
    });
    expect(setActiveOrganizationMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: { organizationId: personalOrgId } }),
    );
  });

  it("restoreActiveOrganization replaces a stale non-member org with personal", async () => {
    const restored = await session.restoreActiveOrganization(
      sessionWithActiveOrg(foreignOrgId) as never,
    );

    expect(restored).toBe(personalOrgId);
    expect(restored).not.toBe(teamOrgId);
  });

  it("restoreActiveOrganization returns null when personal restore fails", async () => {
    ensurePersonalOrganizationMock.mockRejectedValueOnce(
      new Error("could not ensure"),
    );

    const restored = await session.restoreActiveOrganization(
      sessionWithActiveOrg(null) as never,
    );

    expect(restored).toBeNull();
  });

  it("requireActiveOrganization throws when no organization can be restored", async () => {
    getSessionMock.mockResolvedValue(sessionWithActiveOrg(null));
    ensurePersonalOrganizationMock.mockRejectedValueOnce(
      new Error("could not ensure"),
    );

    await expect(session.requireActiveOrganization()).rejects.toMatchObject({
      name: "AuthError",
      message: "No active organization",
    });
  });
});
