import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { db as Db } from "./db";
import type * as SchemaModule from "./schema";
import type * as TeamMembersModule from "./team-members";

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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-team-members-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("team members", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let teamMembers: typeof TeamMembersModule;

  const ownerId = "user-owner";
  const adminId = "user-admin";
  const memberId = "user-member";
  const outsiderId = "user-outsider";
  const secondOwnerId = "user-second-owner";

  const teamOrgId = "org-team";
  const personalOrgId = "org-personal";
  const foreignOrgId = "org-foreign";

  const ownerMemberRowId = "mem-owner";
  const adminMemberRowId = "mem-admin";
  const memberMemberRowId = "mem-member";
  const secondOwnerMemberRowId = "mem-second-owner";
  const personalMemberRowId = "mem-personal";

  function sessionFor(userId: string, name: string, email: string) {
    return {
      user: { id: userId, name, email },
      session: {
        id: `sess-${userId}`,
        userId,
        activeOrganizationId: teamOrgId,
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
    teamMembers = await import("./team-members");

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
        id: secondOwnerId,
        name: "Second Owner",
        email: "second-owner@example.com",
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
        id: foreignOrgId,
        name: "Foreign Team",
        slug: "foreign-team",
        createdAt: now,
        isPersonal: false,
      },
    ]);

    await db.insert(schema.member).values([
      {
        id: ownerMemberRowId,
        organizationId: teamOrgId,
        userId: ownerId,
        role: "owner",
        createdAt: now,
      },
      {
        id: adminMemberRowId,
        organizationId: teamOrgId,
        userId: adminId,
        role: "admin",
        createdAt: now,
      },
      {
        id: memberMemberRowId,
        organizationId: teamOrgId,
        userId: memberId,
        role: "member",
        createdAt: now,
      },
      {
        id: personalMemberRowId,
        organizationId: personalOrgId,
        userId: ownerId,
        role: "owner",
        createdAt: now,
      },
      {
        id: "mem-foreign-owner",
        organizationId: foreignOrgId,
        userId: outsiderId,
        role: "owner",
        createdAt: now,
      },
    ]);
  });

  beforeEach(async () => {
    requireSessionMock.mockReset();
    revalidatePathMock.mockReset();

    // Reset mutable team membership to the baseline three roles.
    await db
      .delete(schema.member)
      .where(eq(schema.member.organizationId, teamOrgId));
    const now = new Date();
    await db.insert(schema.member).values([
      {
        id: ownerMemberRowId,
        organizationId: teamOrgId,
        userId: ownerId,
        role: "owner",
        createdAt: now,
      },
      {
        id: adminMemberRowId,
        organizationId: teamOrgId,
        userId: adminId,
        role: "admin",
        createdAt: now,
      },
      {
        id: memberMemberRowId,
        organizationId: teamOrgId,
        userId: memberId,
        role: "member",
        createdAt: now,
      },
    ]);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("listTeamMembers", () => {
    it("returns all team members for any member of the team", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(memberId, "Member User", "member@example.com"),
      );

      const result = await teamMembers.listTeamMembers({
        organizationId: teamOrgId,
      });

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.members).toHaveLength(3);
      expect(result.members.map((m) => m.email).sort()).toEqual([
        "admin@example.com",
        "member@example.com",
        "owner@example.com",
      ]);
      expect(result.members.find((m) => m.id === ownerMemberRowId)?.role).toBe(
        "owner",
      );
    });

    it("rejects callers who are not members of the organization", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(outsiderId, "Outsider", "outsider@example.com"),
      );

      const result = await teamMembers.listTeamMembers({
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "Organization not found",
      });
    });

    it("rejects listing members of a personal workspace", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.listTeamMembers({
        organizationId: personalOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "Personal workspaces do not have team members",
      });
    });

    it("returns unauthorized when there is no session", async () => {
      const { AuthError } = await import("./session");
      requireSessionMock.mockRejectedValue(new AuthError("You must be signed in"));

      const result = await teamMembers.listTeamMembers({
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "You must be signed in",
      });
    });

    it("rejects an empty organization id", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.listTeamMembers({
        organizationId: "  ",
      });
      expect(result).toEqual({
        success: false,
        error: "Organization is required",
      });
    });

    it("rethrows unexpected errors from requireSession", async () => {
      requireSessionMock.mockRejectedValue(new Error("session store down"));

      await expect(
        teamMembers.listTeamMembers({ organizationId: teamOrgId }),
      ).rejects.toThrow("session store down");
    });
  });

  describe("updateMemberRole", () => {
    it("lets an owner promote a member to admin", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
        role: "admin",
      });

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.member.role).toBe("admin");
      expect(revalidatePathMock).toHaveBeenCalledWith("/app");
      expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");

      const rows = await db
        .select({ role: schema.member.role })
        .from(schema.member)
        .where(eq(schema.member.id, memberMemberRowId));
      expect(rows[0]?.role).toBe("admin");
    });

    it("lets an admin change a member to admin and back to member", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(adminId, "Admin User", "admin@example.com"),
      );

      const promote = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
        role: "admin",
      });
      expect(promote.success).toBe(true);

      const demote = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
        role: "member",
      });
      expect(demote.success).toBe(true);
      if (!demote.success) return;
      expect(demote.member.role).toBe("member");
    });

    it("blocks an admin from changing an owner's role", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(adminId, "Admin User", "admin@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
        role: "member",
      });
      expect(result).toEqual({
        success: false,
        error: "You cannot change this member's role",
      });
    });

    it("blocks an admin from assigning the owner role", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(adminId, "Admin User", "admin@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
        role: "owner",
      });
      expect(result).toEqual({
        success: false,
        error: "You cannot assign that role",
      });
    });

    it("blocks a member from changing roles", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(memberId, "Member User", "member@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: adminMemberRowId,
        role: "member",
      });
      expect(result).toEqual({
        success: false,
        error: "You do not have permission to change roles",
      });
    });

    it("prevents demoting the last owner", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
        role: "admin",
      });
      expect(result).toEqual({
        success: false,
        error: "Cannot demote the last owner",
      });
    });

    it("allows demoting an owner when another owner exists", async () => {
      const now = new Date();
      await db.insert(schema.member).values({
        id: secondOwnerMemberRowId,
        organizationId: teamOrgId,
        userId: secondOwnerId,
        role: "owner",
        createdAt: now,
      });

      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
        role: "admin",
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.member.role).toBe("admin");
    });

    it("rejects role changes on a personal workspace", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: personalOrgId,
        memberId: personalMemberRowId,
        role: "admin",
      });
      expect(result).toEqual({
        success: false,
        error: "Personal workspaces cannot be managed as a team",
      });
    });

    it("rejects an invalid role payload with the schema message", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
        role: "guest",
      });
      expect(result).toEqual({
        success: false,
        error: "Role must be owner, admin, or member",
      });
    });

    it("rejects updating a member that is not in the organization", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: "mem-missing",
        role: "admin",
      });
      expect(result).toEqual({
        success: false,
        error: "Member not found",
      });
    });

    it("rejects a non-member caller for a foreign organization", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: foreignOrgId,
        memberId: "mem-foreign-owner",
        role: "admin",
      });
      expect(result).toEqual({
        success: false,
        error: "Organization not found",
      });
    });

    it("returns the member unchanged when the role is already set", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.updateMemberRole({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
        role: "owner",
      });
      expect(result).toEqual({
        success: true,
        member: {
          id: ownerMemberRowId,
          userId: ownerId,
          name: "Owner User",
          email: "owner@example.com",
          role: "owner",
        },
      });
      expect(revalidatePathMock).not.toHaveBeenCalled();
    });
  });

  describe("removeTeamMember", () => {
    it("lets an owner remove a member", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
      });

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.member.id).toBe(memberMemberRowId);
      expect(revalidatePathMock).toHaveBeenCalledWith("/app");
      expect(revalidatePathMock).toHaveBeenCalledWith("/app/team");

      const rows = await db
        .select()
        .from(schema.member)
        .where(eq(schema.member.id, memberMemberRowId));
      expect(rows).toHaveLength(0);
    });

    it("rejects invalid remove input", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: "",
      });
      expect(result).toEqual({
        success: false,
        error: "Member is required",
      });
    });

    it("rejects removing a member that is not in the organization", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: "mem-missing",
      });
      expect(result).toEqual({
        success: false,
        error: "Member not found",
      });
    });

    it("lets an admin remove a member but not an owner", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(adminId, "Admin User", "admin@example.com"),
      );

      const removeMember = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: memberMemberRowId,
      });
      expect(removeMember.success).toBe(true);

      const removeOwner = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
      });
      expect(removeOwner).toEqual({
        success: false,
        error: "You cannot remove this member",
      });
    });

    it("blocks a member from removing anyone", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(memberId, "Member User", "member@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: adminMemberRowId,
      });
      expect(result).toEqual({
        success: false,
        error: "You do not have permission to remove members",
      });
    });

    it("prevents removing the last owner", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
      });
      expect(result).toEqual({
        success: false,
        error: "Cannot remove the last owner",
      });

      const stillThere = await db
        .select()
        .from(schema.member)
        .where(
          and(
            eq(schema.member.id, ownerMemberRowId),
            eq(schema.member.organizationId, teamOrgId),
          ),
        );
      expect(stillThere).toHaveLength(1);
    });

    it("allows removing an owner when another owner remains", async () => {
      const now = new Date();
      await db.insert(schema.member).values({
        id: secondOwnerMemberRowId,
        organizationId: teamOrgId,
        userId: secondOwnerId,
        role: "owner",
        createdAt: now,
      });

      requireSessionMock.mockResolvedValue(
        sessionFor(secondOwnerId, "Second Owner", "second-owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: teamOrgId,
        memberId: ownerMemberRowId,
      });
      expect(result.success).toBe(true);
    });

    it("rejects removing members from a personal workspace", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: personalOrgId,
        memberId: personalMemberRowId,
      });
      expect(result).toEqual({
        success: false,
        error: "Personal workspaces cannot be managed as a team",
      });
    });

    it("rejects a non-member caller for a foreign organization", async () => {
      requireSessionMock.mockResolvedValue(
        sessionFor(ownerId, "Owner User", "owner@example.com"),
      );

      const result = await teamMembers.removeTeamMember({
        organizationId: foreignOrgId,
        memberId: "mem-foreign-owner",
      });
      expect(result).toEqual({
        success: false,
        error: "Organization not found",
      });
    });
  });
});
