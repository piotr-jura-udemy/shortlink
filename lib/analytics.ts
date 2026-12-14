import "server-only";

import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { links } from "./schema";

/** Hard cap so agents cannot rank an unbounded workspace in one tool call. */
export const TOP_LINKS_MAX_LIMIT = 100;

export type LinkClickTotal = {
  id: string;
  slug: string;
  url: string;
  clicks: number;
};

export type WorkspaceClickSummary = {
  totalLinks: number;
  totalClicks: number;
};

/**
 * Limit applied to `top_links`. Omitted, non-integer, and non-positive limits
 * use the cap. SQLite treats a negative LIMIT as unlimited, so those values
 * must not reach `.limit()`. Values above the cap clamp to it.
 */
export function resolveTopLinksLimit(limit: number | undefined): number {
  if (!Number.isInteger(limit)) {
    return TOP_LINKS_MAX_LIMIT;
  }
  // Number.isInteger is not a type predicate, so narrow after the check.
  const requested = limit as number;
  if (requested < 1) {
    return TOP_LINKS_MAX_LIMIT;
  }
  return Math.min(requested, TOP_LINKS_MAX_LIMIT);
}

/** Click total for one link in the workspace. Other workspaces resolve to null. */
export async function getLinkClicksForOrganization(
  organizationId: string,
  id: string,
): Promise<LinkClickTotal | null> {
  const rows = await db
    .select({
      id: links.id,
      slug: links.slug,
      url: links.url,
      clicks: links.clicks,
    })
    .from(links)
    .where(and(eq(links.id, id), eq(links.organizationId, organizationId)))
    .limit(1);

  return rows[0] ?? null;
}

/** Count of links and sum of `links.clicks` for one workspace. */
export async function getWorkspaceClickSummary(
  organizationId: string,
): Promise<WorkspaceClickSummary> {
  const rows = await db
    .select({
      totalLinks: count(),
      totalClicks: sql<number>`coalesce(sum(${links.clicks}), 0)`,
    })
    .from(links)
    .where(eq(links.organizationId, organizationId));

  // COUNT / SUM always yield one row. Both values are SQLite integers.
  const row = rows[0];
  return {
    totalLinks: row.totalLinks,
    totalClicks: row.totalClicks,
  };
}

/**
 * Highest-click links in the workspace.
 * Ties break by link id ascending. The limit is always applied in SQL.
 */
export async function getTopLinksForOrganization(
  organizationId: string,
  limit?: number,
): Promise<LinkClickTotal[]> {
  const capped = resolveTopLinksLimit(limit);
  return db
    .select({
      id: links.id,
      slug: links.slug,
      url: links.url,
      clicks: links.clicks,
    })
    .from(links)
    .where(eq(links.organizationId, organizationId))
    .orderBy(desc(links.clicks), asc(links.id))
    .limit(capped);
}
