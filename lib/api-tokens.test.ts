import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import fc from "fast-check";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { db as Db } from "./db";
import type * as ApiTokensModule from "./api-tokens";
import type * as SchemaModule from "./schema";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-api-tokens-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("api tokens", () => {
  let db: typeof Db;
  let schema: typeof SchemaModule;
  let apiTokens: typeof ApiTokensModule;

  const ownerId = "user-owner";
  const adminId = "user-admin";
  const memberId = "user-member";
  const outsiderId = "user-outsider";
  const personalOwnerId = "user-personal-owner";

  const teamOrgId = "org-team";
  const personalOrgId = "org-personal";
  const foreignOrgId = "org-foreign";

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
    apiTokens = await import("./api-tokens");

    const now = new Date();
    await db.insert(schema.user).values([
      {
        id: ownerId,
        name: "Owner",
        email: "owner@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: adminId,
        name: "Admin",
        email: "admin@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: memberId,
        name: "Member",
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
        id: personalOwnerId,
        name: "Personal Owner",
        email: "personal@example.com",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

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
        userId: personalOwnerId,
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
    await db.delete(schema.workspaceApiToken);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("token format and hash helpers", () => {
    it("mints tokens with the slk_ prefix and a long random body", () => {
      const token = apiTokens.mintApiTokenPlaintext();
      expect(token.startsWith(apiTokens.TOKEN_PREFIX)).toBe(true);
      expect(token.length).toBeGreaterThan(apiTokens.TOKEN_PREFIX_DISPLAY_LENGTH);
      expect(apiTokens.apiTokenDisplayPrefix(token)).toBe(
        token.slice(0, apiTokens.TOKEN_PREFIX_DISPLAY_LENGTH),
      );
    });

    it("hashes with SHA-256 hex and is stable for the same input", () => {
      expect(apiTokens.hashApiToken("café")).toBe(
        "850f7dc43910ff890f8879c0ed26fe697c93a067ad93a7d50f466a7028a9bf4e",
      );
      fc.assert(
        fc.property(fc.string({ minLength: 1, maxLength: 128 }), (plaintext) => {
          const expected = createHash("sha256").update(plaintext).digest("hex");
          const once = apiTokens.hashApiToken(plaintext);
          const twice = apiTokens.hashApiToken(plaintext);
          expect(once).toBe(expected);
          expect(twice).toBe(expected);
          expect(once).toMatch(/^[0-9a-f]{64}$/);
        }),
      );
    });

    it("different plaintexts produce different hashes", () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 64 }),
          fc.string({ minLength: 1, maxLength: 64 }),
          (a, b) => {
            fc.pre(a !== b);
            expect(apiTokens.hashApiToken(a)).not.toBe(apiTokens.hashApiToken(b));
          },
        ),
      );
    });

    it("minted tokens are unique across many draws", () => {
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const token = apiTokens.mintApiTokenPlaintext();
        expect(seen.has(token)).toBe(false);
        seen.add(token);
      }
    });
  });

  describe("getWorkspaceApiTokenMeta", () => {
    it("returns null when no token exists for a member", async () => {
      const result = await apiTokens.getWorkspaceApiTokenMeta({
        userId: memberId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({ success: true, meta: null });
    });

    it("returns status (never plaintext) for any member role", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) return;

      const asMember = await apiTokens.getWorkspaceApiTokenMeta({
        userId: memberId,
        organizationId: teamOrgId,
      });
      expect(asMember.success).toBe(true);
      if (!asMember.success) return;
      expect(asMember.meta).toEqual({
        organizationId: teamOrgId,
        tokenPrefix: created.meta.tokenPrefix,
        createdBy: ownerId,
        createdAt: created.meta.createdAt,
        lastUsedAt: null,
      });
      expect(JSON.stringify(asMember)).not.toContain(created.token);

      const asAdmin = await apiTokens.getWorkspaceApiTokenMeta({
        userId: adminId,
        organizationId: teamOrgId,
      });
      expect(asAdmin.success).toBe(true);
      if (!asAdmin.success) return;
      expect(asAdmin.meta?.tokenPrefix).toBe(created.meta.tokenPrefix);
    });

    it("rejects a non-member", async () => {
      const result = await apiTokens.getWorkspaceApiTokenMeta({
        userId: outsiderId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "Organization not found",
      });
    });

    it("isolates status to the caller's workspace", async () => {
      const team = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(team.success).toBe(true);

      const personal = await apiTokens.getWorkspaceApiTokenMeta({
        userId: personalOwnerId,
        organizationId: personalOrgId,
      });
      expect(personal).toEqual({ success: true, meta: null });

      const foreign = await apiTokens.getWorkspaceApiTokenMeta({
        userId: personalOwnerId,
        organizationId: teamOrgId,
      });
      expect(foreign).toEqual({
        success: false,
        error: "Organization not found",
      });
    });
  });

  describe("generateWorkspaceApiToken", () => {
    it("returns plaintext once and stores only the hash for an owner", async () => {
      const result = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(result.success).toBe(true);
      if (!result.success) return;

      expect(result.token.startsWith(apiTokens.TOKEN_PREFIX)).toBe(true);
      expect(result.meta.tokenPrefix).toBe(
        result.token.slice(0, apiTokens.TOKEN_PREFIX_DISPLAY_LENGTH),
      );
      expect(result.meta.organizationId).toBe(teamOrgId);
      expect(result.meta.createdBy).toBe(ownerId);
      expect(result.meta.lastUsedAt).toBeNull();

      const rows = await db
        .select()
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.tokenHash).toBe(apiTokens.hashApiToken(result.token));
      expect(rows[0]!.tokenHash).not.toBe(result.token);
      expect(JSON.stringify(rows[0])).not.toContain(result.token);
    });

    it("allows an admin to generate", async () => {
      const result = await apiTokens.generateWorkspaceApiToken({
        userId: adminId,
        organizationId: teamOrgId,
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.meta.createdBy).toBe(adminId);
    });

    it("allows the owner of a personal workspace", async () => {
      const result = await apiTokens.generateWorkspaceApiToken({
        userId: personalOwnerId,
        organizationId: personalOrgId,
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.meta.organizationId).toBe(personalOrgId);
    });

    it("rejects a member who cannot manage tokens", async () => {
      const result = await apiTokens.generateWorkspaceApiToken({
        userId: memberId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "You do not have permission to manage API tokens",
      });
      const rows = await db.select().from(schema.workspaceApiToken);
      expect(rows).toHaveLength(0);
    });

    it("rejects a non-member", async () => {
      const result = await apiTokens.generateWorkspaceApiToken({
        userId: outsiderId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "Organization not found",
      });
    });

    it("rejects a second generate when a token already exists", async () => {
      const first = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(first.success).toBe(true);

      const second = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(second).toEqual({
        success: false,
        error: "An API token already exists; regenerate to replace it",
      });
    });

    it("rethrows unexpected errors instead of mapping them to unique conflicts", async () => {
      const spy = vi
        .spyOn(db, "transaction")
        .mockRejectedValueOnce(new Error("disk I/O error"));
      await expect(
        apiTokens.generateWorkspaceApiToken({
          userId: ownerId,
          organizationId: teamOrgId,
        }),
      ).rejects.toThrow("disk I/O error");
      spy.mockRestore();
    });
  });

  describe("regenerateWorkspaceApiToken", () => {
    it("replaces the hash so the old plaintext stops verifying", async () => {
      const first = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(first.success).toBe(true);
      if (!first.success) return;

      const second = await apiTokens.regenerateWorkspaceApiToken({
        userId: adminId,
        organizationId: teamOrgId,
      });
      expect(second.success).toBe(true);
      if (!second.success) return;

      expect(second.token).not.toBe(first.token);
      expect(second.meta.createdBy).toBe(adminId);
      expect(second.meta.lastUsedAt).toBeNull();

      expect(await apiTokens.verifyWorkspaceApiToken(first.token)).toBeNull();
      expect(await apiTokens.verifyWorkspaceApiToken(second.token)).toEqual({
        organizationId: teamOrgId,
      });

      const rows = await db
        .select()
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.tokenHash).toBe(apiTokens.hashApiToken(second.token));
    });

    it("fails when no token exists yet", async () => {
      const result = await apiTokens.regenerateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "No API token exists; generate one first",
      });
    });

    it("rejects members on regenerate", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) return;

      const result = await apiTokens.regenerateWorkspaceApiToken({
        userId: memberId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "You do not have permission to manage API tokens",
      });
      expect(await apiTokens.verifyWorkspaceApiToken(created.token)).toEqual({
        organizationId: teamOrgId,
      });
    });

    it("rethrows unexpected errors from regenerate", async () => {
      const spy = vi
        .spyOn(db, "transaction")
        .mockRejectedValueOnce(new Error("disk I/O error"));
      await expect(
        apiTokens.regenerateWorkspaceApiToken({
          userId: ownerId,
          organizationId: teamOrgId,
        }),
      ).rejects.toThrow("disk I/O error");
      spy.mockRestore();
    });
  });

  describe("revokeWorkspaceApiToken", () => {
    it("deletes the row so verify fails", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) return;

      const revoked = await apiTokens.revokeWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(revoked).toEqual({ success: true });

      expect(await apiTokens.verifyWorkspaceApiToken(created.token)).toBeNull();
      const rows = await db.select().from(schema.workspaceApiToken);
      expect(rows).toHaveLength(0);
    });

    it("fails when no token exists", async () => {
      const result = await apiTokens.revokeWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "No API token exists",
      });
    });

    it("rejects members on revoke", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(created.success).toBe(true);

      const result = await apiTokens.revokeWorkspaceApiToken({
        userId: memberId,
        organizationId: teamOrgId,
      });
      expect(result).toEqual({
        success: false,
        error: "You do not have permission to manage API tokens",
      });
      const rows = await db.select().from(schema.workspaceApiToken);
      expect(rows).toHaveLength(1);
    });

    it("rethrows unexpected errors from revoke", async () => {
      const spy = vi
        .spyOn(db, "transaction")
        .mockRejectedValueOnce(new Error("disk I/O error"));
      await expect(
        apiTokens.revokeWorkspaceApiToken({
          userId: ownerId,
          organizationId: teamOrgId,
        }),
      ).rejects.toThrow("disk I/O error");
      spy.mockRestore();
    });
  });

  describe("verifyWorkspaceApiToken", () => {
    it("returns the organization and updates last_used_at", async () => {
      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) return;

      const before = await db
        .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
      expect(before[0]!.lastUsedAt).toBeNull();

      const verified = await apiTokens.verifyWorkspaceApiToken(created.token);
      expect(verified).toEqual({ organizationId: teamOrgId });

      const after = await db
        .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
        .from(schema.workspaceApiToken)
        .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
      expect(after[0]!.lastUsedAt).toBeInstanceOf(Date);
    });

    it("throttles last_used_at writes within 60s and refreshes after", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"));
      try {
        const created = await apiTokens.generateWorkspaceApiToken({
          userId: ownerId,
          organizationId: teamOrgId,
        });
        expect(created.success).toBe(true);
        if (!created.success) return;

        await apiTokens.verifyWorkspaceApiToken(created.token);
        const first = await db
          .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
          .from(schema.workspaceApiToken)
          .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
        const firstStamp = first[0]!.lastUsedAt!.getTime();

        vi.setSystemTime(new Date("2026-06-01T12:00:30.000Z"));
        await apiTokens.verifyWorkspaceApiToken(created.token);
        const mid = await db
          .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
          .from(schema.workspaceApiToken)
          .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
        expect(mid[0]!.lastUsedAt!.getTime()).toBe(firstStamp);

        vi.setSystemTime(new Date("2026-06-01T12:01:00.000Z"));
        await apiTokens.verifyWorkspaceApiToken(created.token);
        const later = await db
          .select({ lastUsedAt: schema.workspaceApiToken.lastUsedAt })
          .from(schema.workspaceApiToken)
          .where(eq(schema.workspaceApiToken.organizationId, teamOrgId));
        expect(later[0]!.lastUsedAt!.getTime()).toBeGreaterThan(firstStamp);
      } finally {
        vi.useRealTimers();
      }
    });

    it("returns null for empty, unknown, and revoked tokens", async () => {
      expect(await apiTokens.verifyWorkspaceApiToken("")).toBeNull();
      expect(await apiTokens.verifyWorkspaceApiToken("slk_not-a-real-token")).toBeNull();

      const created = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(created.success).toBe(true);
      if (!created.success) return;

      await apiTokens.revokeWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      expect(await apiTokens.verifyWorkspaceApiToken(created.token)).toBeNull();
    });

    it("rejects empty and non-string bearers even when an empty-hash row exists", async () => {
      // Without the early guard, verify("") would hash "" and match this row.
      await db.insert(schema.workspaceApiToken).values({
        id: "planted-empty-hash",
        organizationId: teamOrgId,
        tokenHash: apiTokens.hashApiToken(""),
        tokenPrefix: "slk_",
        createdBy: ownerId,
        createdAt: new Date(),
        lastUsedAt: null,
      });

      expect(await apiTokens.verifyWorkspaceApiToken("")).toBeNull();
      expect(
        await apiTokens.verifyWorkspaceApiToken(
          null as unknown as string,
        ),
      ).toBeNull();
      expect(
        await apiTokens.verifyWorkspaceApiToken(
          undefined as unknown as string,
        ),
      ).toBeNull();
      expect(
        await apiTokens.verifyWorkspaceApiToken(1 as unknown as string),
      ).toBeNull();
    });

    it("does not resolve a foreign workspace token to another org", async () => {
      const team = await apiTokens.generateWorkspaceApiToken({
        userId: ownerId,
        organizationId: teamOrgId,
      });
      const foreign = await apiTokens.generateWorkspaceApiToken({
        userId: outsiderId,
        organizationId: foreignOrgId,
      });
      expect(team.success && foreign.success).toBe(true);
      if (!team.success || !foreign.success) return;

      expect(await apiTokens.verifyWorkspaceApiToken(team.token)).toEqual({
        organizationId: teamOrgId,
      });
      expect(await apiTokens.verifyWorkspaceApiToken(foreign.token)).toEqual({
        organizationId: foreignOrgId,
      });
      expect(team.token).not.toBe(foreign.token);
    });
  });
});
