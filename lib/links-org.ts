import "server-only";

import { and, desc, eq, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "./db";
import { createLinkSchema, updateLinkSchema } from "./link-schemas";
import { links, type Link } from "./schema";
import { isSqliteUniqueConstraintError } from "./sqlite-errors";

export type ActionResult =
  | { success: true; link: Link }
  | { success: false; error: string };

export type GetLinksOptions = {
  query?: string;
};

const AUTO_SLUG_ATTEMPTS = 5;

function generateSlug(): string {
  return nanoid(7);
}

/** Escape `\`, `%`, and `_` so user input is matched literally in LIKE patterns. */
function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function getLinksForOrganization(
  organizationId: string,
  options?: GetLinksOptions,
): Promise<Link[]> {
  const query = options?.query?.trim();

  if (!query) {
    return db
      .select()
      .from(links)
      .where(eq(links.organizationId, organizationId))
      .orderBy(desc(links.createdAt));
  }

  const pattern = `%${escapeLikePattern(query)}%`;
  return db
    .select()
    .from(links)
    .where(
      and(
        eq(links.organizationId, organizationId),
        or(
          sql`${links.slug} LIKE ${pattern} ESCAPE '\\'`,
          sql`${links.url} LIKE ${pattern} ESCAPE '\\'`,
        ),
      ),
    )
    .orderBy(desc(links.createdAt));
}

export async function getLinkForOrganization(
  organizationId: string,
  id: string,
): Promise<Link | null> {
  const rows = await db
    .select()
    .from(links)
    .where(and(eq(links.id, id), eq(links.organizationId, organizationId)))
    .limit(1);

  return rows[0] ?? null;
}

export async function createLinkForOrganization(
  organizationId: string,
  input: unknown,
): Promise<ActionResult> {
  const parsed = createLinkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0].message,
    };
  }

  const { url } = parsed.data;
  const customSlug = parsed.data.slug;
  const maxAttempts = customSlug ? 1 : AUTO_SLUG_ATTEMPTS;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const slug = customSlug ?? generateSlug();
    const id = nanoid();
    const now = new Date();

    try {
      const created = await db
        .insert(links)
        .values({
          id,
          url,
          slug,
          clicks: 0,
          organizationId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const link = created[0];
      if (!link) {
        return { success: false, error: "Could not create link" };
      }

      return { success: true, link };
    } catch (error) {
      if (!isSqliteUniqueConstraintError(error)) {
        throw error;
      }
      if (customSlug) {
        return { success: false, error: "This slug is already taken" };
      }
    }
  }

  return {
    success: false,
    error: "Could not generate a unique slug. Try again.",
  };
}

export async function updateLinkForOrganization(
  organizationId: string,
  input: unknown,
): Promise<ActionResult> {
  const parsed = updateLinkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0].message,
    };
  }

  const { id, url, slug } = parsed.data;

  try {
    const updated = await db
      .update(links)
      .set({ url, slug, updatedAt: new Date() })
      .where(and(eq(links.id, id), eq(links.organizationId, organizationId)))
      .returning();

    const link = updated[0];
    if (!link) {
      return { success: false, error: "Link not found" };
    }

    return { success: true, link };
  } catch (error) {
    if (isSqliteUniqueConstraintError(error)) {
      return { success: false, error: "This slug is already taken" };
    }
    throw error;
  }
}

export async function deleteLinkForOrganization(
  organizationId: string,
  id: string,
): Promise<{ success: true } | { success: false; error: string }> {
  if (!id) {
    return { success: false, error: "Missing link id" };
  }

  const deleted = await db
    .delete(links)
    .where(and(eq(links.id, id), eq(links.organizationId, organizationId)))
    .returning({ id: links.id });

  if (!deleted[0]) {
    return { success: false, error: "Link not found" };
  }

  return { success: true };
}
