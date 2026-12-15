# 0006. Remote Turso (libSQL) support and build-time deploy migrations

- Status: Accepted
- Date: 2026-12-15
- Deciders: Project maintainers

## Context

[ADR 0001](./0001-nextjs-sqlite-no-auth-shortener.md) chose a local SQLite file via `@libsql/client` (`file:...`) for fast local setup, explicitly noting that serverless hosts with read-only or ephemeral filesystems cannot use a local file and that `@libsql/client` keeps a path open to remote Turso later.

Deploying **shortlink** to Vercel Serverless Functions with the Vercel Turso integration fails at runtime (`SQLITE_CANTOPEN` on `/var/task/sqlite.db`) because the app always opens a `file:` path and ignores `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`, `drizzle.config.ts` is hardcoded to local SQLite, and Vercel builds do not apply Drizzle migrations before serving traffic.

Goals:

- Support **both** local SQLite files (dev, Vitest, Playwright, Cursor worktrees) and remote Turso / libSQL databases (Vercel production and optional previews) through the existing `@libsql/client` + Drizzle stack
- Keep local and test workflows completely isolated from any remote Turso credentials
- Apply Drizzle migrations automatically on Vercel deploys without running migrations inside serverless function cold starts

## Decision

| Concern | Choice |
|--------|--------|
| Database client | Keep `@libsql/client` + Drizzle ORM; accept optional `authToken` in `createSqliteClient(url, authToken)` |
| Config resolution | Single helper `resolveDbConfig()` in `lib/db-config.ts` shared by `lib/db.ts`, `drizzle.config.ts`, and `scripts/seed.ts` |
| Precedence | 1. `SQLITE_PATH` → local `file:` SQLite (keeps tests, Playwright, and worktrees isolated even if `TURSO_*` exists in the shell)<br>2. `TURSO_DATABASE_URL` (+ optional `TURSO_AUTH_TOKEN`) → remote libSQL/Turso<br>3. Fallback → local `sqlite.db` in `process.cwd()` |
| Pragmas | Run `PRAGMA journal_mode = WAL` and `PRAGMA synchronous = NORMAL` only for `file:` URLs (skipped for remote URLs) |
| Drizzle Kit dialect | `drizzle.config.ts` selects `dialect: "turso"` (`url` + `authToken`) for remote configs and `dialect: "sqlite"` (`filePath`) for local file configs |
| Deploy migrations | Run `npm run db:migrate` before `npm run build` in Vercel's build step via `vercel.json` (`"buildCommand": "npm run build:vercel"`) → `scripts/vercel-build.ts` |
| Production safety | `scripts/vercel-build.ts` fails fast if `VERCEL_ENV === "production"` and `TURSO_DATABASE_URL` is missing; skips remote migration on non-production builds without `TURSO_DATABASE_URL` |
| Auth on Vercel | Configure `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `BETTER_AUTH_IP_HEADERS=x-vercel-forwarded-for` in Vercel project environment variables |

This ADR **supersedes the Database row** (and the single-node local-file-only constraint) of [ADR 0001](./0001-nextjs-sqlite-no-auth-shortener.md) and the “leaving SQLite / multi-instance deploy” non-goal in [ADR 0003](./0003-better-auth-org-ownership.md). Drizzle schema, SQLite dialect semantics, Better Auth, Server Actions, and MCP remain unchanged.

## Consequences

### Positive

- Same SQLite/libSQL engine and migrations locally and in production — no dialect split (e.g. SQLite locally vs Postgres in prod)
- Zero extra secrets to mirror in GitHub Actions: Vercel's build step reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` directly from the Turso integration
- Failed migrations abort the Vercel build before traffic shifts to the new deployment
- Local tests, Playwright, and worktrees stay isolated on local SQLite files

### Negative / constraints

- **Expand-and-contract migrations required:** Because build-time migrations run just before Vercel switches traffic, new migrations must remain backward-compatible with the currently live deployment during the brief rollout window (avoid dropping/renaming columns in the same deploy that stops reading them)
- **Preview deployments** need their own preview Turso database (or preview-scoped env vars) before preview builds will migrate or serve DB-backed routes
- **Network latency:** Remote Turso queries incur network round-trips unlike local file SQLite; keep following `docs/practices/engineering.md` (avoid redundant round-trips, use `.returning()`, keep single-statement mutations out of unnecessary transactions)

### Guidance for humans and agents

- Always resolve DB connection settings through `resolveDbConfig()` in `lib/db-config.ts` — do not read `SQLITE_PATH` or `TURSO_DATABASE_URL` ad hoc
- Never run migrations inside Next.js request handlers or module initialization
- Do not copy `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` into worktree `.env.local` files

## Alternatives considered

- **Run migrations at runtime on server startup** — causes concurrent cold-start races on serverless functions, adds cold-start latency, and requires bundling `drizzle/` into functions; rejected
- **Run migrations from a separate GitHub Actions workflow** — viable, but requires duplicating Turso credentials outside Vercel's native Turso integration and coordinating deploy order with Vercel Git builds; rejected for now (can be adopted later if multi-stage rollouts need it)
- **Switch to Postgres (Neon / Supabase)** — breaks the single-dialect SQLite/Drizzle setup and requires rewriting all existing migrations and SQLite-specific error/schema tests; rejected
