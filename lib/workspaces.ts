"use server";

import { and, asc, desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { auth } from "./auth";
import { db } from "./db";
import { member, organization, session as sessionTable } from "./schema";
import { AuthError, requireSession, type Session } from "./session";
import {
  createTeamSchema,
  switchWorkspaceSchema,
} from "./workspace-schemas";

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  isPersonal: boolean;
  role: string;
};

export type WorkspaceActionResult =
  | { success: true; workspace: Workspace }
  | { success: false; error: string };

/** Exported for unit tests — keep createTeam slug behavior locked down. */
export function slugifyTeam(input: string): string {
  // Collapse runs of non-alnum to a single "-" first, so edge trim only needs
  // to strip one leading/trailing hyphen.
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return base.length > 0 ? base : "team";
}

function authFailure(error: unknown): WorkspaceActionResult {
  if (error instanceof AuthError) {
    return { success: false, error: error.message };
  }
  throw error;
}

/** Exported for unit tests. */
export function zodErrorMessage(error: {
  issues: Array<{ message: string }>;
}): string {
  const first = error.issues[0];
  if (!first) {
    throw new Error("Missing validation issue");
  }
  return first.message;
}

/** Exported for unit tests. */
export function teamSlugCandidates(baseSlug: string): string[] {
  const slugs = [baseSlug];
  for (let i = 0; i < 7; i += 1) {
    slugs.push(`${baseSlug}-${nanoid(6)}`);
  }
  return slugs;
}

/**
 * Persist active workspace on the session row, then ask Better Auth to refresh
 * the session cookie. Direct DB update is required because `setActiveOrganization`
 * alone has been observed not to stick when invoked from Next.js Server Actions.
 */
async function activateWorkspace(session: Session, organizationId: string) {
  const token = session.session.token;
  await db
    .update(sessionTable)
    .set({ activeOrganizationId: organizationId })
    .where(
      token
        ? eq(sessionTable.token, token)
        : eq(sessionTable.userId, session.user.id),
    );

  await auth.api.setActiveOrganization({
    body: { organizationId },
    headers: await headers(),
  });
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const session = await requireSession();
  // Personal (true) first via desc(isPersonal), then teams by name.
  return db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      isPersonal: organization.isPersonal,
      role: member.role,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.userId, session.user.id))
    .orderBy(desc(organization.isPersonal), asc(organization.name));
}

export async function createTeam(
  input: unknown,
): Promise<WorkspaceActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = createTeamSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: zodErrorMessage(parsed.error),
    };
  }

  const baseSlug = slugifyTeam(parsed.data.name);
  const now = new Date();

  for (const slug of teamSlugCandidates(baseSlug)) {
    const orgId = nanoid();

    try {
      await db.insert(organization).values({
        id: orgId,
        name: parsed.data.name,
        slug,
        createdAt: now,
        isPersonal: false,
      });
      await db.insert(member).values({
        id: nanoid(),
        organizationId: orgId,
        userId: session.user.id,
        role: "owner",
        createdAt: now,
      });

      try {
        await activateWorkspace(session, orgId);
      } catch (error) {
        // Roll back the team if we cannot make it active — otherwise /app
        // would list a team the session never switched into.
        await db.delete(member).where(eq(member.organizationId, orgId));
        await db.delete(organization).where(eq(organization.id, orgId));
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Could not activate team",
        };
      }

      revalidatePath("/app");
      return {
        success: true,
        workspace: {
          id: orgId,
          name: parsed.data.name,
          slug,
          isPersonal: false,
          role: "owner",
        },
      };
    } catch {
      // Slug collision — retry with a new slug.
    }
  }

  return { success: false, error: "Could not create team" };
}

export async function switchWorkspace(
  input: unknown,
): Promise<WorkspaceActionResult> {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    return authFailure(error);
  }

  const parsed = switchWorkspaceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: zodErrorMessage(parsed.error),
    };
  }

  const rows = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      isPersonal: organization.isPersonal,
      role: member.role,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(
      and(
        eq(member.userId, session.user.id),
        eq(member.organizationId, parsed.data.organizationId),
      ),
    )
    .limit(1);

  const workspace = rows[0];
  if (!workspace) {
    return { success: false, error: "Organization not found" };
  }

  try {
    await activateWorkspace(session, workspace.id);
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not switch workspace",
    };
  }

  revalidatePath("/app");
  return { success: true, workspace };
}
