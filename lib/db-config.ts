import path from "node:path";

type Env = Record<string, string | undefined>;

export type DbConfig =
  | {
      kind: "file";
      /** `file:...` URL passed to `@libsql/client`. */
      url: string;
      /** Resolved filesystem path for `drizzle-kit` (`dialect: "sqlite"`) and logs. */
      filePath: string;
      authToken?: undefined;
    }
  | {
      kind: "remote";
      /** Remote libSQL / Turso URL (`libsql://...`, `https://...`, etc.). */
      url: string;
      authToken?: string;
    };

export type VercelBuildPlan =
  | { action: "migrate-and-build" }
  | { action: "build-only"; reason: string };

/**
 * Resolve database connection config for both local SQLite files and remote
 * Turso/libSQL databases.
 *
 * Precedence:
 * 1. `SQLITE_PATH` — explicit local file (keeps Vitest, Playwright, and
 *    worktrees isolated even if `TURSO_*` vars exist in the shell).
 * 2. `TURSO_DATABASE_URL` (+ optional `TURSO_AUTH_TOKEN`) — remote libSQL/Turso.
 * 3. Default — `sqlite.db` in `cwd`.
 */
export function resolveDbConfig(
  env: Env = process.env,
  cwd: string = process.cwd(),
): DbConfig {
  const sqlitePath = env.SQLITE_PATH?.trim();
  if (sqlitePath) {
    const filePath = path.isAbsolute(sqlitePath)
      ? sqlitePath
      : path.join(/*turbopackIgnore: true*/ cwd, sqlitePath);
    return {
      kind: "file",
      url: `file:${filePath}`,
      filePath,
    };
  }

  const tursoUrl = env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    const authToken = env.TURSO_AUTH_TOKEN?.trim();
    return {
      kind: "remote",
      url: tursoUrl,
      ...(authToken ? { authToken } : {}),
    };
  }

  const filePath = path.join(/*turbopackIgnore: true*/ cwd, "sqlite.db");
  return {
    kind: "file",
    url: `file:${filePath}`,
    filePath,
  };
}

/**
 * Decide whether a Vercel build should run Drizzle migrations before `next build`.
 *
 * - Runs migrations whenever `TURSO_DATABASE_URL` is configured.
 * - Fails fast in Vercel production when `TURSO_DATABASE_URL` is missing so a
 *   production deploy never ships trying to open `/var/task/sqlite.db`.
 * - Skips remote migrations on non-production builds without a remote DB URL.
 */
export function resolveVercelBuildPlan(
  env: Env = process.env,
): VercelBuildPlan {
  const tursoUrl = env.TURSO_DATABASE_URL?.trim();
  if (tursoUrl) {
    return { action: "migrate-and-build" };
  }

  if (env.VERCEL_ENV === "production") {
    throw new Error(
      "TURSO_DATABASE_URL must be set for Vercel production deployments.",
    );
  }

  return {
    action: "build-only",
    reason: "TURSO_DATABASE_URL is not set",
  };
}
