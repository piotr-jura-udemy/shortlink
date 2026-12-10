# DB concurrency hardening

Close the gaps from the DB concurrency audit against `docs/practices/engineering.md` §§1, 2, 4: multi-row invariants without transactions, schema/migration drift, SQLite concurrent-access config, and error-handling that swallows or mislabels failures.

## Slices

- **1. Last-owner & team-member mutations** — `not done`
  - **Goal:** `updateMemberRole` and `removeTeamMember` read caller/target/owner-count and write inside one `db.transaction`; keep last-owner invariant under concurrent demotions/removals; assert write results with `.returning()`.
  - **Rough file list:** `lib/team-members.ts`, `lib/team-members.test.ts`
  - **Depends on:** —
  - **Status:** `not done`
- **2. Multi-table create transactions & specific error catches** — `not done`
  - **Goal:** Wrap org+member inserts in `createTeam` and `createPersonalOrganization` in `db.transaction`; catch only `SQLITE_CONSTRAINT_UNIQUE` (not bare `catch {}`); stop treating in-memory inflight maps as correctness.
  - **Rough file list:** `lib/workspaces.ts`, `lib/workspaces.test.ts`, `lib/auth.ts`, `lib/ensure-personal-organization.test.ts`
  - **Depends on:** —
  - **Status:** `not done`
- **3. Schema constraints, fail-closed `is_personal`, FK rebuild** — `not done`
  - **Goal:** New migration + schema updates: `is_personal DEFAULT false` (explicit `true` only on personal-org paths); rebuild `links` with `ON DELETE CASCADE`; add `UNIQUE(member.organization_id, user_id)`, role/`clicks` CHECKs, `session.active_organization_id` FK `ON DELETE SET NULL`, account uniqueness, and hot-path indexes; disable unused Better Auth `/organization/*` create/update/delete/leave paths if still open.
  - **Rough file list:** `lib/auth-schema.ts`, `lib/schema.ts`, `lib/auth.ts`, `scripts/seed.ts`, `drizzle/0004_*.sql`, `drizzle/meta/*`, related schema/migrate tests
  - **Depends on:** —
  - **Status:** `not done`
- **4. SQLite client concurrency config** — `not done`
  - **Goal:** `createClient({ timeout })` plus `PRAGMA journal_mode=WAL` / `synchronous=NORMAL` for file URLs in app DB and seed; confirm busy handling on the write hot path.
  - **Rough file list:** `lib/db.ts`, `scripts/seed.ts`, `lib/db.test.ts` (or equivalent)
  - **Depends on:** —
  - **Status:** `not done`
- **5. Atomic link mutations & session/workspace error discipline** — `not done`
  - **Goal:** Link create/update/delete as single atomic statements with `.returning()` and unique-constraint → domain errors; require session token in `activateWorkspace` (no `userId` fallback); stop bare `catch` in session restore; tighten seed transactional cleanup (incl. `sign_in_attempt`) and throttle cleanup off the hot path / indexed.
  - **Rough file list:** `lib/links.ts`, `lib/links.test.ts`, `lib/workspaces.ts`, `lib/session.ts`, `lib/session.test.ts`, `lib/sign-in-throttle.ts`, `lib/public-links.ts`, `scripts/seed.ts`
  - **Depends on:** 3 (for member uniqueness / indexes where relied on), 4 (busy_timeout for redirect writes)
  - **Status:** `not done`
