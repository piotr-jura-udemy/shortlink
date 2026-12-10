import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { organization } from "./auth-schema";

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
