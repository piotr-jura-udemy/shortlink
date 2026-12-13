import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { organization, user } from "./auth-schema";

export * from "./auth-schema";

export const links = sqliteTable(
  "links",
  {
    id: text("id").primaryKey(),
    url: text("url").notNull(),
    slug: text("slug").notNull().unique(),
    clicks: integer("clicks").notNull().default(0),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date())
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    check("links_clicks_non_negative", sql`${table.clicks} >= 0`),
    index("links_organization_id_created_at_idx").on(
      table.organizationId,
      table.createdAt,
    ),
  ],
);

/**
 * At most one MCP/API bearer token per workspace. Plaintext is never stored;
 * only the SHA-256 hash and a short display prefix are persisted.
 */
export const workspaceApiToken = sqliteTable(
  "workspace_api_token",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    /** Null if the creating user was later deleted; token remains valid. */
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("workspace_api_token_organization_id_unique").on(
      table.organizationId,
    ),
  ],
);

/** Per-account sign-in attempt counter (keyed by normalized email, not IP). */
export const signInAttempt = sqliteTable(
  "sign_in_attempt",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    windowStart: integer("window_start").notNull(),
  },
  (table) => [index("sign_in_attempt_window_start_idx").on(table.windowStart)],
);

export type Link = typeof links.$inferSelect;
export type NewLink = typeof links.$inferInsert;
export type WorkspaceApiToken = typeof workspaceApiToken.$inferSelect;
export type NewWorkspaceApiToken = typeof workspaceApiToken.$inferInsert;
