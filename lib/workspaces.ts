"use server";

import { and, asc, desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { auth } from "./auth";
import { db } from "./db";
import { member, organization, session as sessionTable } from "./schema";
import { AuthError, requireSession, type Session } from "./session";
import { isSqliteUniqueConstraintError } from "./sqlite-errors";
import {
  slugifyTeam,
  teamSlugCandidates,
  zodErrorMessage,
} from "./workspace-helpers";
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

function authFailure(error: unknown): WorkspaceActionResult {
  if (error instanceof AuthError) {
    return { success: false, error: error.message };
  }
  throw error;
}

/**
 * Persist active workspace on the session row, then ask Better Auth to refresh
 * the session cookie. Direct DB update is required because `setActiveOrganization`
 * alone has been observed not to stick when invoked from Next.js Server Actions.
 *
 * Scoped strictly by session token — never by userId (which would mutate every device).
 */
async function activateWorkspace(session: Session, organizationId: string) {
  const token = session.session.token;
  if (!token) {
    throw new Error("Session token is required");
  }

  const previousActiveOrganizationId =
    session.session.activeOrganizationId ?? null;

  const updated = await db
    .update(sessionTable)
    .set({ activeOrganizationId: organizationId })
    .where(eq(sessionTable.token, token))
    .returning({ id: sessionTable.id });

  if (!updated[0]) {
    throw new Error("Session not found");
  }

  try {
    await auth.api.setActiveOrganization({
      body: { organizationId },
      headers: await headers(),
    });
  } catch (error) {
    try {
      await db
        .update(sessionTable)
        .set({ activeOrganizationId: previousActiveOrganizationId })
        .where(
          and(
            eq(sessionTable.token, token),
            eq(sessionTable.activeOrganizationId, organizationId),
          ),
        )
        .returning({ id: sessionTable.id });
    } catch (rollbackError) {
      console.error("Failed to revert active organization after cookie refresh error", {
        sessionId: session.session.id,
        organizationId,
        rollbackError,
      });
    }
    throw error;
  }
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
      await db.transaction(async (tx) => {
        await tx.insert(organization).values({
          id: orgId,
          name: parsed.data.name,
          slug,
          createdAt: now,
          isPersonal: false,
        });
        await tx.insert(member).values({
          id: nanoid(),
          organizationId: orgId,
          userId: session.user.id,
          role: "owner",
          createdAt: now,
        });
      });
    } catch (error) {
      if (isSqliteUniqueConstraintError(error)) {
        continue;
      }
      throw error;
    }

    try {
      await activateWorkspace(session, orgId);
    } catch (error) {
      // Cascade deletes members; one statement so a crash cannot orphan the org.
      try {
        await db.delete(organization).where(eq(organization.id, orgId));
      } catch (rollbackError) {
        console.error("Failed to roll back team after activate error", {
          orgId,
          rollbackError,
        });
      }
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
