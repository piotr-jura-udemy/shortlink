import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nanoid } from "nanoid";
import type { db as Db } from "./db";
import type {
  member as MemberTable,
  organization as OrganizationTable,
  user as UserTable,
} from "./schema";
import type {
  ensurePersonalOrganization as EnsurePersonalOrganization,
  getPersonalOrganizationId as GetPersonalOrganizationId,
} from "./auth";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortlink-org-"));
const dbPath = path.join(tmpDir, "test.sqlite.db");

describe("ensurePersonalOrganization concurrency", () => {
  let ensurePersonalOrganization: typeof EnsurePersonalOrganization;
  let getPersonalOrganizationId: typeof GetPersonalOrganizationId;
  let db: typeof Db;
  let user: typeof UserTable;
  let member: typeof MemberTable;
  let organization: typeof OrganizationTable;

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
    ({ user, member, organization } = await import("./schema"));
    ({ ensurePersonalOrganization, getPersonalOrganizationId } =
      await import("./auth"));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("creates only one membership when called in parallel for the same user", async () => {
    const userId = nanoid();
    const now = new Date();
    await db.insert(user).values({
      id: userId,
      name: "Race User",
      email: `race-${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });

    const person = {
      id: userId,
      name: "Race User",
      email: `race-${userId}@example.com`,
    };

    const [a, b, c] = await Promise.all([
      ensurePersonalOrganization(person),
      ensurePersonalOrganization(person),
      ensurePersonalOrganization(person),
    ]);

    expect(a).toBe(b);
    expect(b).toBe(c);

    const memberships = await db
      .select()
      .from(member)
      .where(eq(member.userId, userId));
    expect(memberships).toHaveLength(1);

    const orgs = await db
      .select()
      .from(organization)
      .where(eq(organization.id, a));
    expect(orgs).toHaveLength(1);
    expect(orgs[0]?.isPersonal).toBe(true);
  });

  it("resolves the personal workspace even when a team membership exists first", async () => {
    const userId = nanoid();
    const teamOrgId = nanoid();
    const now = new Date();
    await db.insert(user).values({
      id: userId,
      name: "Multi Org",
      email: `multi-${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(organization).values({
      id: teamOrgId,
      name: "Early Team",
      slug: `early-team-${nanoid(6)}`,
      createdAt: now,
      isPersonal: false,
    });
    await db.insert(member).values({
      id: nanoid(),
      organizationId: teamOrgId,
      userId,
      role: "member",
      createdAt: now,
    });

    const personalId = await ensurePersonalOrganization({
      id: userId,
      name: "Multi Org",
      email: `multi-${userId}@example.com`,
    });

    expect(personalId).not.toBe(teamOrgId);
    expect(await getPersonalOrganizationId(userId)).toBe(personalId);

    const personal = await db
      .select()
      .from(organization)
      .where(eq(organization.id, personalId));
    expect(personal[0]?.isPersonal).toBe(true);

    const memberships = await db
      .select()
      .from(member)
      .where(eq(member.userId, userId));
    expect(memberships).toHaveLength(2);
  });
});
