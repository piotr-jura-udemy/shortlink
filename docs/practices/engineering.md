# Engineering Practices

Single source of truth for backend, database, and Next.js boundary practices in `shortlink`. Reference this document from `AGENTS.md`, Cursor rules, and subagent prompts.

Architectural choices live in [`docs/decisions/`](../decisions/); product/UI conventions live in [`DESIGN.md`](../../DESIGN.md). This file covers **how** we write reliable production code within that stack (Next.js App Router, Drizzle ORM, `@libsql/client` / SQLite, Better Auth, Zod).

## 1. Atomicity & Concurrency

Distinguish what needs a **single atomic SQL statement** from what needs a **transaction**:

- **Single-row uniqueness or scoped mutations → single atomic query, no transaction.**
  - Do not pre-check with `SELECT` before `INSERT`/`UPDATE`/`DELETE` (TOCTOU race + extra round-trip).
  - Run `INSERT ... RETURNING *`, `UPDATE ... WHERE id = ? AND organization_id = ? RETURNING *`, or `DELETE ... WHERE id = ? AND organization_id = ? RETURNING id` directly.
  - Rely on DB `UNIQUE` indexes and handle `SQLITE_CONSTRAINT_UNIQUE` to return a domain error or retry generated values.
- **Multi-table writes → wrap in `db.transaction(...)`.**
  - Any operation inserting or rolling back across multiple tables (e.g. creating an `organization` and its owner `member`) must be atomic so crashes or partial failures never leave orphan rows.
- **Multi-row invariants → wrap reads + write in `db.transaction(...)`.**
  - Rules that depend on other rows (e.g. "never remove or demote the last owner", or verifying caller/target roles before mutating) must read and write inside one `db.transaction(...)` (`@libsql/client` opens `BEGIN IMMEDIATE` write transactions by default, serializing concurrent writers).
- **Do not rely on in-memory locks for correctness.**
  - Process-local `Map` deduplication is an optimization only; enforce uniqueness and invariants in SQLite so multi-worker or restart races cannot violate them.
- **Scope session updates strictly.**
  - Update sessions by exact `token` or `id`, never falling back to `userId` (which mutates all devices). Roll back or fail cleanly if a paired auth/cookie refresh fails.

## 2. SQLite & Drizzle Hygiene

- **Configure SQLite for concurrent access at client startup.**
  - Pass `timeout` (e.g. `5000` ms) to `createClient` so `busy_timeout` is non-zero across the connection pool.
  - Enable `PRAGMA journal_mode = WAL` and `PRAGMA synchronous = NORMAL` for file-backed DBs.
  - Remember `@libsql/client` enables `PRAGMA foreign_keys = ON` by default — every FK constraint is enforced at runtime.
- **Audit generated SQL migrations against `lib/schema.ts`.**
  - Inspect every generated `.sql` file. SQLite `ALTER TABLE ... ADD COLUMN` can silently drop `ON DELETE CASCADE` while Drizzle's JSON snapshot still records it. Use a table-rebuild migration when changing foreign keys.
- **Enforce data invariants in the schema, not just app code.**
  - Add composite `UNIQUE` indexes for natural keys (e.g. `member(organization_id, user_id)`, `account(provider_id, account_id)`).
  - Add `FOREIGN KEY`s for relational pointers (e.g. `session.active_organization_id` with `ON DELETE SET NULL`).
  - Add `CHECK` constraints for closed enums and bounds (e.g. `member.role IN ('owner', 'admin', 'member')`, `links.clicks >= 0`).
  - Default privileged or special boolean flags to fail-closed values (e.g. `is_personal DEFAULT false`), so unexpected insert paths cannot accidentally mint privileged rows.
- **Index hot query and cleanup paths.**
  - Add indexes matching real `WHERE` / `ORDER BY` / `DELETE` predicates: e.g. `links(organization_id, created_at)`, `member(user_id)`, `session(user_id)`, `account(user_id)`, and timestamp columns used for pruning (such as `sign_in_attempt(window_start)`).

## 3. Auth & Next.js Boundaries

- **Reserve `"use server"` strictly for mutation Server Actions.**
  - Every export from a `"use server"` file becomes a publicly callable POST endpoint. Put read-only loaders (`getLinks`, `listWorkspaces`, `listTeamMembers`, etc.) in server-only DAL modules (`import "server-only"`), not in `"use server"` files.
- **Validate every Server Action boundary with Zod.**
  - Treat every Server Action parameter — including plain string IDs — as untrusted `unknown` input and validate with Zod before querying.
- **Disable unused auth plugin HTTP endpoints.**
  - Explicitly add every unused Better Auth `/organization/*` route (`/create`, `/delete`, `/update`, `/leave`, `/list-members`, invite routes, etc.) to `disabledPaths` so clients cannot bypass app-owned Server Action guards.
- **Centralize auth, validation, and permission guards.**
  - Use shared wrappers/helpers (e.g. session/org action wrappers, `requireTeamMembership`) instead of duplicating `try/catch AuthError`, Zod parsing, and personal-workspace/role checks in every action.
- **Deduplicate per-request auth reads with React `cache()`.**
  - Wrap `getSession` and primitive-keyed membership lookups (`isMember(userId, orgId)`) in React `cache()` so layouts, headers, and RSC loaders execute them once per request.

## 4. Error Handling & Query Discipline

- **Never swallow unknown errors in bare `catch {}` blocks.**
  - Catch only specific, expected error conditions (e.g. `SQLITE_CONSTRAINT_UNIQUE` on a known column, `AuthError`). Log and rethrow unexpected DB, lock, or infrastructure failures instead of converting them into retries or `null`.
- **Never ignore zero-row updates or deletes.**
  - Always chain `.returning(...)` (or verify affected row count) on `UPDATE` and `DELETE`. If 0 rows matched, return an explicit failure (e.g. `"Not found"`) — never call `revalidatePath`, return `{ success: true }`, or assert `rows[0]!`.
- **Avoid redundant queries and in-memory limits.**
  - Use `.returning()` instead of a follow-up `SELECT` after `INSERT`/`UPDATE`.
  - Push `LIMIT` into SQL rather than fetching all rows and slicing in JavaScript.
  - Keep cleanup `DELETE`s off the synchronous hot path (or run them probabilistically/periodically against an indexed column).
