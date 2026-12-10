# Cursor worktrees

Parallel agents use git worktrees. Setup is [`.cursor/worktrees.json`](.cursor/worktrees.json) → [`.cursor/setup-worktree-unix.sh`](.cursor/setup-worktree-unix.sh) (deps, worktree-local SQLite, auth env, migrate, seed, Playwright Chromium).

Whenever you add or change anything that affects how a fresh checkout becomes usable — new required env vars, DB bootstrap steps, seeds, native/browser tooling, package scripts agents must run, or similar — update `.cursor/setup-worktree-unix.sh` **and** `.cursor/setup-cloud.sh` in the same change. Do not leave worktree or cloud setup stale.

# Cursor Cloud specific instructions

Cloud agents use [`.cursor/environment.json`](.cursor/environment.json):

- **Build (`install`):** [`.cursor/setup-cloud.sh`](.cursor/setup-cloud.sh) runs `npm ci`, writes `.env.local` when missing, migrates SQLite, seeds demo users/links, and ensures Playwright Chromium.
- **Agent start (`terminals`):** migrates + seeds again (idempotent), then `npm run dev` on port 3000 in a shared tmux terminal.
- **Preview:** forward port 3000 (Agents Window → Forwarded Ports) and open it in Cursor's browser.
- **Demo logins:** `alice@example.com` / `password123`, `bob@example.com` / `password123`.

# Starting new work

- Start every new piece of work in a **new agent** (new chat, worktree, or cloud session). Do not continue unrelated work in an existing agent.
- Before branching or coding—locally, in a worktree, or in the cloud—sync local `main` with `origin/main` (`git fetch origin` and fast-forward local `main`) so the branch is cut from the latest main. Posted PRs must not need an immediate update just to catch up with main.

# Architecture Decision Records

Before changing stack, auth, data storage, API style, or other cross-cutting architecture, read `docs/decisions/`.

- **Accepted** ADRs are binding. Do not reverse or bypass them in drive-by refactors.
- To change an Accepted decision: add a new numbered ADR that supersedes it, get agreement, then implement.
- Never reuse ADR numbers. Follow `docs/decisions/README.md`.
- Prefer implementing *within* existing ADRs over inventing a parallel approach.

# Product & UI design

When UI or UX needs to be changed or decided, read `DESIGN.md`.

- Follow whatever is recorded there. Do not invent parallel “house style” docs or drive-by conventions that imply new product decisions.
- Gaps mean **not decided yet** — implement the task at hand without pretending a convention exists, and do not backfill `DESIGN.md` without agreement.
- To record a new convention: propose it, get explicit agreement that it should become the current decision, update `DESIGN.md`, then implement.
- Stack, auth, and storage still go through ADRs. If a design change implies architecture, ADR first (or alongside).

# Feature sizing & slices

Before planning or building a feature, size it. Do **not** blindly accept a request and jump into an implementation plan or code.

## When is a change too big?

Treat the request as too big if **any** of these apply:

- It likely touches **more than ~10 files**
- It likely changes **more than ~500 lines**
- It **mixes multiple concerns** in one go (e.g. authentication + organizations + permissions)

## Where roadmaps and slice plans live

- Save every roadmap at `docs/roadmaps/<feature-name>/roadmap.md`.
- `<feature-name>` is one kebab-case directory per feature.
- Save each slice plan in that same directory as `NN-<short-name>.md` (for example `docs/roadmaps/auth-orgs-permissions/01-session-auth.md`).
- `NN` is the slice number from the roadmap, zero-padded so files sort in order. Add a short kebab-case name when the slice has one.
- Write `roadmap.md` and each slice plan as bullets, in the same shape as the instructions below.
- Roadmaps and slice plans are **temporary**: every markdown file inside `docs/roadmaps/<feature-name>/` is deleted once the feature is complete.

## If the request is too big → roadmap only, then stop

- Do **not** plan the full implementation.
- Do **not** write application code.
- Do **not** write slice plan files in this chat.
- Write `docs/roadmaps/<feature-name>/roadmap.md`, then **stop**.

Each slice in `roadmap.md` is a bullet and must include:

- **Goal** — what this slice delivers on its own
- **Rough file list** — expected touch points
- **Depends on** — which earlier slices (if any)
- **Status** — `done` or `not done` (mark every slice; new roadmaps start as all `not done`)

### Slice rules

- Max **~10–15 files** and **~500 lines** per slice
- Each slice is **merged on its own** (own PR / own merge)
- Each slice has **its own tests**
- Order slices **riskiest first** (unknowns, data model, auth boundaries before polish UI)
- Leave **Status** at `not done` while only planning a slice
- When implementing a slice, set its **Status** to `done` in `roadmap.md` as part of that slice’s pull request
- When implementing the **final** remaining slice (all slices of the feature are now done), delete `docs/roadmaps/<feature-name>/` — `roadmap.md` and every slice plan markdown file inside it — as part of that pull request

### Example — too big → roadmap (then stop)

Request: “Add auth, organizations, and role-based permissions.”

Write `docs/roadmaps/auth-orgs-permissions/roadmap.md` with bullets:

- **1. Session/auth foundation** — `not done`
  - **Goal:** Sign-in/out and a session the app can trust
  - **Rough file list:** auth routes, session helper, middleware, auth tests
  - **Depends on:** —
- **2. Organization model** — `not done`
  - **Goal:** Create/list orgs; user belongs to an org
  - **Rough file list:** org schema/migration, org API, org tests
  - **Depends on:** 1
- **3. Permissions checks** — `not done`
  - **Goal:** Enforce roles on one protected action end-to-end
  - **Rough file list:** roles helper, one API gate, one UI gate, permission tests
  - **Depends on:** 1, 2

Do not plan slice 2 or 3 in the same chat. Do not write application code.

## If the request is one slice → plan that slice only

- When `docs/roadmaps/<feature-name>/roadmap.md` exists, read it first.
- Plan the next slice whose **Status** is `not done`, or the slice the user names.
- Save the plan beside the roadmap as `docs/roadmaps/<feature-name>/NN-<short-name>.md`.
- A one-slice request with no roadmap still gets that file under `docs/roadmaps/<feature-name>/`.
- Write the plan as bullets:
  - **Goal** — what this slice delivers
  - **Files** — files to add or change
  - **Behavior** — what the slice does, including edge cases
  - **Tests** — what will prove the behavior
  - **Depends on** — earlier slices, or — if none
- Do **not** write code until explicitly asked to implement.
- When asked to implement, build **this slice only**.
- In that slice’s pull request:
  - If other slices remain `not done`, mark this slice’s **Status** as `done` in `roadmap.md`.
  - If this finishes the feature (all slices are done, including a standalone one-slice feature), delete `docs/roadmaps/<feature-name>/` and every markdown file inside it.
- Do not expand into neighboring slices “while we’re here.”
- The next slice chat starts again by reading `roadmap.md`. It plans, and builds only when asked, the next `not done` slice or the slice the user names.

### Example — one slice → plan only (no code)

Request: “Add click count to the shortlink redirect.”

Fits one slice → save `docs/roadmaps/click-count/01-redirect-click-count.md`:

- **Goal:** Count clicks when a short link redirects
- **Files:** redirect route, click storage, click tests
- **Behavior:** each successful redirect increments the count once
- **Tests:** redirect stores a click; a missing link does not
- **Depends on:** —

Stop after the plan unless asked to implement. Leave **Status** `not done` while only planning; update `roadmap.md` to `done` (or remove `docs/roadmaps/<feature-name>/` once all slices are done) in the implementation pull request.

## Never

- Never plan or implement **more than one slice in a chat**
- Never continue to the **next slice** in the same chat
- Never start a slice chat without reading `roadmap.md` when that file exists
- Never build a slice other than the next `not done` one, unless the user names the slice
- Never mark a slice `done` while only planning (update `roadmap.md` in the implementation PR)
- Never leave completed roadmap or slice-plan files behind after the final slice’s PR
- Never start coding when the output should be a **roadmap** or a **single-slice plan**

# Testing

Stack and layering follow ADR 0002 (`docs/decisions/0002-vitest-playwright-testing.md`): **Vitest** + **React Testing Library** for logic and components; **Playwright** for important browser journeys.

- **Bug fixes:** Write a regression test first. Confirm it fails for the expected reason, then fix the code and verify the same test passes.
- **Features:** Cover the required behavior and meaningful edge or error cases.
- **Refactors:** Preserve existing behavioral expectations; do not change tests to match unintended new behavior.
- **Integrity:** Never bypass git hooks, and never delete, skip, or weaken tests just to make the suite pass.
- **Property tests (fast-check):** Use Vitest + `fast-check` for pure helpers, validators/schemas, sanitizers, and permission rules—invariants over generated inputs, not one-off examples. Prefer example tests for UI, DB, and wired integration paths.

### Tests have to fail when the behavior changes

Stryker mutates the `lib/` files touched in the turn. A test that still passes after that behavior is removed does not cover it. Knip must stay clean. Do not widen `knip.json` ignores or Stryker `ignore` lists to clear either report.

- Assert the value the branch exists to produce. A create test that only checks `organizationId` still passes if the custom slug is discarded. A delete test that only expects "not found" still passes if every delete fails.
- Call both sides of a check. A valid payload executes `if (!parsed.success)` and does not cover it. The failing input has to be in the test, and so does a successful update or delete of the caller's own row.
- Give each guard an input that only that guard rejects. Overlapping rejects in `safeNextPath` let either the leading-slash check or the `://` check be deleted.
- When the code trims or lowercases, pass a value that is not already normalized, and show it is treated as the normalized one. This applies to throttle emails and IP header names.
- Pin the boundary. "A 429 shows up somewhere in 15 attempts" does not lock `<= 10`. Assert the last allowed attempt and the first rejected one.
- For a list, return more than one hit when there is no limit, and use a limit other than 1. Otherwise "stop at the limit" and "always stop after the first" are the same test.
- If `revalidatePath`, `getSession`, or `createElement` is mocked, assert the arguments. A stub that ignores them lets the call be emptied.
- Call the production function. A copy of the old algorithm inside the test file, such as `legacySafeNextPath`, covers nothing in the app.
- Do not `readFileSync` source and match a regex as the behavior test. That does not run the function. `lib/auth-actions.test.ts` and `lib/links-exports.test.ts` cover zero mutants. A source assertion is only for an architectural rule that cannot be executed, and it sits beside a behavior test.
- Drive Zod schemas with one accept and one reject per constraint. Module-level schemas are mostly invisible to Stryker because `ignoreStatic` is on. A score of `n/a` is not a pass.
- Checking `SEED_USERS` does not test `main()`. `proxy.ts` needs a caller in Vitest. Playwright does not kill these mutants.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
