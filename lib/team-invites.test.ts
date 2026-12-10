import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { db as Db } from "./db";
import type * as SchemaModule from "./schema";
import type { AuthError as AuthErrorType } from "./session";
import type * as TeamInviteQueriesModule from "./team-invite-queries";
import type * as TeamInvitesModule from "./team-invites";

const {
  requireSessionMock,
  revalidatePathMock,
  setActiveOrganizationMock,
} = vi.hoisted(() => ({
  requireSessionMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  setActiveOrganizationMock: vi.fn(),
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

vi.mock("./auth", () => ({
  auth: {
    api: {
      setActiveOrganization: setActiveOrganizationMock,
    },
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-team-invites-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("team invites", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let teamInvites: typeof TeamInvitesModule;
  let teamInviteQueries: typeof TeamInviteQueriesModule;
  let AuthError: typeof AuthErrorType;

  const ownerId = "user-owner";
  const adminId = "user-admin";
  const memberId = "user-member";
  const outsiderId = "user-outsider";
  const inviteeId = "user-invitee";

  const teamOrgId = "org-team";
  const personalOrgId = "org-personal";
  const inviteePersonalOrgId = "org-invitee-personal";
  const foreignOrgId = "org-foreign";

  function sessionFor(
    userId: string,
    name: string,
    email: string,
    activeOrganizationId = teamOrgId,
  ) {
    return {
      user: { id: userId, name, email },
      session: {
        id: `sess-${userId}`,
        token: `token-${userId}`,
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
    ({ AuthError } = await import("./session"));
    teamInvites = await import("./team-invites");
    teamInviteQueries = await import("./team-invite-queries");

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerId,
        name: "Owner User",
        email: "owner@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: adminId,
        name: "Admin User",
        email: "admin@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: memberId,
        name: "Member User",
        email: "member@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: outsiderId,
        name: "Outsider",
        email: "outsider@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: inviteeId,
        name: "Invitee User",
        email: "invitee@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await db.insert(schema.organization).values([
      {
        id: teamOrgId,
        name: "Launch Team",
        slug: "launch-team",
        createdAt: now,
        isPersonal: false,
      },
      {
        id: personalOrgId,
        name: "Owner Personal",
        slug: "owner-personal",
        createdAt: now,
        isPersonal: true,
      },
      {
        id: inviteePersonalOrgId,
        name: "Invitee Personal",
        slug: "invitee-personal",
        createdAt: now,
        isPersonal: true,
      },
      {
        id: foreignOrgId,
        name: "Foreign Team",
        slug: "foreign-team",
        createdAt: now,
        isPersonal: false,
      },
    ]);

    await db.insert(schema.member).values([
      {
        id: "mem-owner",
        organizationId: teamOrgId,
        userId: ownerId,
        role: "owner",
        createdAt: now,
      },
      {
        id: "mem-admin",
        organizationId: teamOrgId,
        userId: adminId,
        role: "admin",
        createdAt: now,
      },
      {
        id: "mem-member",
        organizationId: teamOrgId,
        userId: memberId,
        role: "member",
        createdAt: now,
      },
      {
        id: "mem-personal",
        organizationId: personalOrgId,
        userId: ownerId,
        role: "owner",
        createdAt: now,
      },
      {
        id: "mem-invitee-personal",
        organizationId: inviteePersonalOrgId,
        userId: inviteeId,
        role: "owner",
        createdAt: now,
      },
    ]);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    requireSessionMock.mockReset();
    revalidatePathMock.mockReset();
    setActiveOrganizationMock.mockReset();
    setActiveOrganizationMock.mockResolvedValue(null);
    await db.delete(schema.invitation);
    await db.delete(schema.session);
    await db
      .delete(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, teamOrgId),
          eq(schema.member.userId, inviteeId),
        ),
      );
  });

  async function seedSession(userId: string, activeOrganizationId: string) {
    const now = new Date();
    await db.insert(schema.session).values({
      id: `sess-${userId}`,
      token: `token-${userId}`,
      userId,
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
      activeOrganizationId,
    });
  }

  it("createTeamInvite lets owner create a pending invite with normalized email", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );

    const result = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "  New.Teammate@Example.COM ",
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.invite.email).toBe("new.teammate@example.com");
    expect(result.invite.role).toBe("member");
    expect(result.invite.status).toBe("pending");
    expect(result.invite.inviteUrl).toBe(`/invite/${result.invite.id}`);
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");
  });

  it("createTeamInvite lets admin invite as member but not as owner", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(adminId, "Admin User", "admin@example.com"),
    );

    const ok = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "admin-invite@example.com",
      role: "member",
    });
    expect(ok.success).toBe(true);

    const denied = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "admin-owner@example.com",
      role: "owner",
    });
    expect(denied).toEqual({
      success: false,
      error: "You cannot assign that role",
    });
  });

  it("createTeamInvite rejects member, personal workspace, and foreign org", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member User", "member@example.com"),
    );
    expect(
      await teamInvites.createTeamInvite({
        organizationId: teamOrgId,
        email: "x@example.com",
      }),
    ).toEqual({
      success: false,
      error: "You do not have permission to invite members",
    });

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com", personalOrgId),
    );
    expect(
      await teamInvites.createTeamInvite({
        organizationId: personalOrgId,
        email: "x@example.com",
      }),
    ).toEqual({
      success: false,
      error: "Personal workspaces cannot have invites",
    });

    expect(
      await teamInvites.createTeamInvite({
        organizationId: foreignOrgId,
        email: "x@example.com",
      }),
    ).toEqual({ success: false, error: "Organization not found" });
  });

  it("createTeamInvite rejects a second pending invite for the same email", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );

    const first = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "dup@example.com",
    });
    expect(first.success).toBe(true);

    const second = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "DUP@example.com",
    });
    expect(second).toEqual({
      success: false,
      error: "A pending invite already exists for that email",
    });
  });

  it("createTeamInvite replaces an expired pending invite for the same email", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );

    const first = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "expired-slot@example.com",
    });
    expect(first.success).toBe(true);
    if (!first.success) return;

    await db
      .update(schema.invitation)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitation.id, first.invite.id));

    const second = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "expired-slot@example.com",
    });
    expect(second.success).toBe(true);
    if (!second.success) return;
    expect(second.invite.id).not.toBe(first.invite.id);

    const oldRow = await db
      .select()
      .from(schema.invitation)
      .where(eq(schema.invitation.id, first.invite.id));
    expect(oldRow[0]?.status).toBe("canceled");
  });

  it("listPendingTeamInvites returns pending invites for managers only", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const createdA = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "a@example.com",
    });
    const createdB = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "b@example.com",
    });
    expect(createdA.success && createdB.success).toBe(true);

    const listed = await teamInviteQueries.listPendingTeamInvites({
      organizationId: teamOrgId,
    });
    expect(listed.success).toBe(true);
    if (!listed.success) return;
    expect(listed.invites.map((invite) => invite.email)).toEqual([
      "a@example.com",
      "b@example.com",
    ]);

    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member User", "member@example.com"),
    );
    expect(
      await teamInviteQueries.listPendingTeamInvites({
        organizationId: teamOrgId,
      }),
    ).toEqual({
      success: false,
      error: "You do not have permission to view invites",
    });
  });

  it("cancelTeamInvite cancels a pending invite", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const created = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "cancel-me@example.com",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    const canceled = await teamInvites.cancelTeamInvite({
      organizationId: teamOrgId,
      invitationId: created.invite.id,
    });
    expect(canceled.success).toBe(true);
    if (!canceled.success) return;
    expect(canceled.invite.status).toBe("canceled");

    const again = await teamInvites.cancelTeamInvite({
      organizationId: teamOrgId,
      invitationId: created.invite.id,
    });
    expect(again).toEqual({
      success: false,
      error: "Invitation not found",
    });
  });

  it("getInvitePreview reports missing, pending, expired, canceled, and used", async () => {
    expect(await teamInviteQueries.getInvitePreview("missing-token")).toEqual({
      state: "missing",
    });

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const created = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "preview@example.com",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    expect(await teamInviteQueries.getInvitePreview(created.invite.id)).toEqual({
      state: "pending",
      token: created.invite.id,
      teamName: "Launch Team",
      email: "preview@example.com",
      role: "member",
    });

    await db
      .update(schema.invitation)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitation.id, created.invite.id));
    expect(await teamInviteQueries.getInvitePreview(created.invite.id)).toMatchObject({
      state: "expired",
    });

    await db
      .update(schema.invitation)
      .set({
        status: "canceled",
        expiresAt: new Date(Date.now() + 60_000),
      })
      .where(eq(schema.invitation.id, created.invite.id));
    expect(await teamInviteQueries.getInvitePreview(created.invite.id)).toMatchObject({
      state: "canceled",
    });

    await db
      .update(schema.invitation)
      .set({ status: "accepted" })
      .where(eq(schema.invitation.id, created.invite.id));
    expect(await teamInviteQueries.getInvitePreview(created.invite.id)).toMatchObject({
      state: "accepted",
    });
  });

  it("acceptTeamInvite joins the team, marks accepted, and switches workspace", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const created = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "invitee@example.com",
      role: "member",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    await seedSession(inviteeId, inviteePersonalOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(
        inviteeId,
        "Invitee User",
        "invitee@example.com",
        inviteePersonalOrgId,
      ),
    );

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const accepted = await teamInvites.acceptTeamInvite({
      token: created.invite.id,
    });
    expect(accepted).toEqual({
      success: true,
      organizationId: teamOrgId,
    });
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();

    const membership = await db
      .select()
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, teamOrgId),
          eq(schema.member.userId, inviteeId),
        ),
      );
    expect(membership).toHaveLength(1);
    expect(membership[0]?.role).toBe("member");

    const inviteRow = await db
      .select()
      .from(schema.invitation)
      .where(eq(schema.invitation.id, created.invite.id));
    expect(inviteRow[0]?.status).toBe("accepted");

    const sessions = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.token, `token-${inviteeId}`));
    expect(sessions[0]?.activeOrganizationId).toBe(teamOrgId);
    expect(setActiveOrganizationMock).toHaveBeenCalled();
  });

  it("acceptTeamInvite rejects wrong email, expired, and canceled invites", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const created = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "invitee@example.com",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    await seedSession(outsiderId, personalOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(outsiderId, "Outsider", "outsider@example.com", personalOrgId),
    );
    expect(
      await teamInvites.acceptTeamInvite({ token: created.invite.id }),
    ).toEqual({
      success: false,
      error: "Sign in with the invited email address to join",
    });

    await db
      .update(schema.invitation)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitation.id, created.invite.id));
    await seedSession(inviteeId, inviteePersonalOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(
        inviteeId,
        "Invitee User",
        "invitee@example.com",
        inviteePersonalOrgId,
      ),
    );
    expect(
      await teamInvites.acceptTeamInvite({ token: created.invite.id }),
    ).toEqual({
      success: false,
      error: "This invite has expired",
    });

    await db
      .update(schema.invitation)
      .set({
        status: "canceled",
        expiresAt: new Date(Date.now() + 60_000),
      })
      .where(eq(schema.invitation.id, created.invite.id));
    expect(
      await teamInvites.acceptTeamInvite({ token: created.invite.id }),
    ).toEqual({
      success: false,
      error: "This invite was canceled",
    });
  });

  it("acceptTeamInvite succeeds when the user is already a member", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const created = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "member@example.com",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    await seedSession(memberId, teamOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member User", "member@example.com"),
    );

    const before = await db
      .select()
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, teamOrgId),
          eq(schema.member.userId, memberId),
        ),
      );
    expect(before).toHaveLength(1);

    const accepted = await teamInvites.acceptTeamInvite({
      token: created.invite.id,
    });
    expect(accepted).toEqual({
      success: true,
      organizationId: teamOrgId,
    });

    const after = await db
      .select()
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, teamOrgId),
          eq(schema.member.userId, memberId),
        ),
      );
    expect(after).toHaveLength(1);

    const inviteRow = await db
      .select()
      .from(schema.invitation)
      .where(eq(schema.invitation.id, created.invite.id));
    expect(inviteRow[0]?.status).toBe("accepted");
  });

  it("create/list/cancel/accept reject unauthenticated callers and invalid input", async () => {
    requireSessionMock.mockRejectedValue(new AuthError("Unauthorized"));
    expect(
      await teamInvites.createTeamInvite({
        organizationId: teamOrgId,
        email: "x@example.com",
      }),
    ).toEqual({ success: false, error: "Unauthorized" });
    expect(
      await teamInviteQueries.listPendingTeamInvites({
        organizationId: teamOrgId,
      }),
    ).toEqual({ success: false, error: "Unauthorized" });
    expect(
      await teamInvites.cancelTeamInvite({
        organizationId: teamOrgId,
        invitationId: "inv-1",
      }),
    ).toEqual({ success: false, error: "Unauthorized" });
    expect(
      await teamInvites.acceptTeamInvite({ token: "tok-1" }),
    ).toEqual({ success: false, error: "Unauthorized" });

    requireSessionMock.mockRejectedValue(new Error("db down"));
    await expect(
      teamInvites.createTeamInvite({
        organizationId: teamOrgId,
        email: "x@example.com",
      }),
    ).rejects.toThrow("db down");
    await expect(
      teamInviteQueries.listPendingTeamInvites({
        organizationId: teamOrgId,
      }),
    ).rejects.toThrow("db down");
    await expect(
      teamInvites.cancelTeamInvite({
        organizationId: teamOrgId,
        invitationId: "inv-1",
      }),
    ).rejects.toThrow("db down");
    await expect(
      teamInvites.acceptTeamInvite({ token: "tok-1" }),
    ).rejects.toThrow("db down");

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    expect(
      await teamInvites.createTeamInvite({
        organizationId: teamOrgId,
        email: "not-an-email",
      }),
    ).toMatchObject({ success: false });
    expect(
      await teamInviteQueries.listPendingTeamInvites({ organizationId: "  " }),
    ).toMatchObject({ success: false });
    expect(
      await teamInvites.cancelTeamInvite({
        organizationId: teamOrgId,
        invitationId: "",
      }),
    ).toMatchObject({ success: false });
    expect(
      await teamInvites.acceptTeamInvite({ token: "  " }),
    ).toMatchObject({ success: false });
  });

  it("listPendingTeamInvites rejects personal and foreign organizations", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com", personalOrgId),
    );
    expect(
      await teamInviteQueries.listPendingTeamInvites({
        organizationId: personalOrgId,
      }),
    ).toEqual({
      success: false,
      error: "Personal workspaces cannot have invites",
    });
    expect(
      await teamInviteQueries.listPendingTeamInvites({
        organizationId: foreignOrgId,
      }),
    ).toEqual({ success: false, error: "Organization not found" });
  });

  it("cancelTeamInvite enforces manager permissions and revalidates paths", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const created = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "cancel-perms@example.com",
    });
    expect(created.success).toBe(true);
    if (!created.success) return;

    requireSessionMock.mockResolvedValue(
      sessionFor(memberId, "Member User", "member@example.com"),
    );
    expect(
      await teamInvites.cancelTeamInvite({
        organizationId: teamOrgId,
        invitationId: created.invite.id,
      }),
    ).toEqual({
      success: false,
      error: "You do not have permission to cancel invites",
    });

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com", personalOrgId),
    );
    expect(
      await teamInvites.cancelTeamInvite({
        organizationId: personalOrgId,
        invitationId: created.invite.id,
      }),
    ).toEqual({
      success: false,
      error: "Personal workspaces cannot have invites",
    });
    expect(
      await teamInvites.cancelTeamInvite({
        organizationId: foreignOrgId,
        invitationId: created.invite.id,
      }),
    ).toEqual({ success: false, error: "Organization not found" });

    requireSessionMock.mockResolvedValue(
      sessionFor(adminId, "Admin User", "admin@example.com"),
    );
    revalidatePathMock.mockClear();
    const canceled = await teamInvites.cancelTeamInvite({
      organizationId: teamOrgId,
      invitationId: created.invite.id,
    });
    expect(canceled.success).toBe(true);
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");
  });

  it("getInvitePreview trims tokens and treats rejected as used", async () => {
    expect(await teamInviteQueries.getInvitePreview("   ")).toEqual({
      state: "missing",
    });

    const now = new Date();
    await db.insert(schema.invitation).values({
      id: "trim-token",
      organizationId: teamOrgId,
      email: "trim@example.com",
      role: "member",
      status: "pending",
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      inviterId: ownerId,
    });

    expect(await teamInviteQueries.getInvitePreview("  trim-token  ")).toEqual({
      state: "pending",
      token: "trim-token",
      teamName: "Launch Team",
      email: "trim@example.com",
      role: "member",
    });

    await db
      .update(schema.invitation)
      .set({ status: "rejected" })
      .where(eq(schema.invitation.id, "trim-token"));
    expect(await teamInviteQueries.getInvitePreview("trim-token")).toEqual({
      state: "accepted",
      token: "trim-token",
      teamName: "Launch Team",
      email: "trim@example.com",
      role: "member",
    });
  });

  it("getInvitePreview and acceptTeamInvite treat exact expiry as expired", async () => {
    const expiresAt = new Date("2026-06-15T12:00:00.000Z");
    await db.insert(schema.invitation).values({
      id: "exact-expiry",
      organizationId: teamOrgId,
      email: "invitee@example.com",
      role: "member",
      status: "pending",
      expiresAt,
      createdAt: new Date(expiresAt.getTime() - 60_000),
      inviterId: ownerId,
    });

    await seedSession(inviteeId, inviteePersonalOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(
        inviteeId,
        "Invitee User",
        "invitee@example.com",
        inviteePersonalOrgId,
      ),
    );

    vi.useFakeTimers({ now: new Date(expiresAt.getTime() - 1) });
    try {
      // Still valid one ms before expiry (kills unconditional-expired mutants).
      expect(
        await teamInviteQueries.getInvitePreview("exact-expiry"),
      ).toMatchObject({ state: "pending" });

      // Exactly at expiry is expired (kills `<` vs `<=` and deleted checks).
      vi.setSystemTime(expiresAt);
      expect(
        await teamInviteQueries.getInvitePreview("exact-expiry"),
      ).toMatchObject({ state: "expired" });
      expect(
        await teamInvites.acceptTeamInvite({ token: "exact-expiry" }),
      ).toEqual({
        success: false,
        error: "This invite has expired",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("acceptTeamInvite covers rejected, missing, personal, casing, reuse, and switch failure", async () => {
    const now = new Date();
    await db.insert(schema.invitation).values([
      {
        id: "rejected-invite",
        organizationId: teamOrgId,
        email: "invitee@example.com",
        role: "member",
        status: "rejected",
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        inviterId: ownerId,
      },
      {
        id: "personal-invite",
        organizationId: personalOrgId,
        email: "invitee@example.com",
        role: "member",
        status: "pending",
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        inviterId: ownerId,
      },
      {
        id: "case-invite",
        organizationId: teamOrgId,
        email: "invitee@example.com",
        role: "admin",
        status: "pending",
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        inviterId: ownerId,
      },
    ]);

    await seedSession(inviteeId, inviteePersonalOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(
        inviteeId,
        "Invitee User",
        "invitee@example.com",
        inviteePersonalOrgId,
      ),
    );

    expect(
      await teamInvites.acceptTeamInvite({ token: "missing-invite" }),
    ).toEqual({ success: false, error: "Invitation not found" });
    expect(
      await teamInvites.acceptTeamInvite({ token: "rejected-invite" }),
    ).toEqual({
      success: false,
      error: "This invite was already used",
    });
    expect(
      await teamInvites.acceptTeamInvite({ token: "personal-invite" }),
    ).toEqual({
      success: false,
      error: "Personal workspaces cannot have invites",
    });

    requireSessionMock.mockResolvedValue(
      sessionFor(
        inviteeId,
        "Invitee User",
        "  Invitee@Example.COM ",
        inviteePersonalOrgId,
      ),
    );
    const joined = await teamInvites.acceptTeamInvite({ token: "case-invite" });
    expect(joined).toEqual({ success: true, organizationId: teamOrgId });

    const membership = await db
      .select()
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, teamOrgId),
          eq(schema.member.userId, inviteeId),
        ),
      );
    expect(membership).toHaveLength(1);
    expect(membership[0]?.role).toBe("admin");

    expect(
      await teamInvites.acceptTeamInvite({ token: "case-invite" }),
    ).toEqual({
      success: false,
      error: "This invite was already used",
    });

    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const another = await teamInvites.createTeamInvite({
      organizationId: teamOrgId,
      email: "invitee@example.com",
    });
    expect(another.success).toBe(true);
    if (!another.success) return;

    await db.delete(schema.session);
    await seedSession(inviteeId, inviteePersonalOrgId);
    requireSessionMock.mockResolvedValue(
      sessionFor(
        inviteeId,
        "Invitee User",
        "invitee@example.com",
        inviteePersonalOrgId,
      ),
    );
    setActiveOrganizationMock.mockRejectedValueOnce(new Error("cookie fail"));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    revalidatePathMock.mockClear();

    const softSwitch = await teamInvites.acceptTeamInvite({
      token: another.invite.id,
    });
    expect(softSwitch).toEqual({
      success: true,
      organizationId: teamOrgId,
    });
    expect(consoleError).toHaveBeenCalledWith(
      "Joined team but could not switch active workspace",
      expect.objectContaining({
        organizationId: teamOrgId,
        error: expect.stringContaining("cookie fail"),
      }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");
    expect(revalidatePathMock).toHaveBeenCalledWith(
      `/invite/${another.invite.id}`,
    );
    consoleError.mockRestore();
  });

  it("createTeamInvite rethrows unexpected transaction failures", async () => {
    requireSessionMock.mockResolvedValue(
      sessionFor(ownerId, "Owner User", "owner@example.com"),
    );
    const spy = vi
      .spyOn(db, "transaction")
      .mockRejectedValueOnce(new Error("disk full"));
    await expect(
      teamInvites.createTeamInvite({
        organizationId: teamOrgId,
        email: "boom@example.com",
      }),
    ).rejects.toThrow("disk full");
    spy.mockRestore();
  });
});
