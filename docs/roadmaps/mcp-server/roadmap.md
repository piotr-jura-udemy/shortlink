# MCP server

Expose an MCP server from the Next.js app so an AI agent can manage links and query analytics for one workspace. Agents authenticate with a single generated API token per workspace; workspace owners and admins can generate, regenerate, and revoke it.

Context:

- ADR 0001 requires a new ADR before adding a public API, and ADR 0003 lists agent API tokens as a non-goal, so slice 1 starts with ADR 0005.
- Analytics uses only the existing `links.clicks` totals; no click-events table.
- `lib/links.ts` resolves the workspace from the session (`requireActiveOrganization`); MCP requests carry a bearer token instead, so link logic needs an explicit-`organizationId` entry point (slice 3).
- Owner/admin checks reuse `canManageMembers` in `lib/team-permissions.ts`.

## Slices

- **1. ADR 0005, token data model & DAL** — `not done`
  - **Goal:** Record the decision (MCP Streamable HTTP endpoint via `@modelcontextprotocol/sdk`, one bearer token per workspace). Add a `workspace_api_token` table with `UNIQUE(organization_id)`, SHA-256 token hash (never plaintext), display prefix, `created_by`, `created_at`, `last_used_at`. Add `lib/api-tokens.ts` with `generate` / `regenerate` / `revoke` / `verify`: plaintext returned once on generate/regenerate; regenerate replaces the hash atomically so the old token stops working immediately; revoke deletes the row; every mutation requires owner/admin via `canManageMembers`. Personal workspaces are allowed (their sole owner qualifies).
  - **Rough file list:** `docs/decisions/0005-mcp-server-workspace-api-tokens.md`, `lib/schema.ts`, `drizzle/00NN_*.sql`, `drizzle/meta/*`, `lib/api-tokens.ts`, `lib/api-tokens.test.ts` (incl. fast-check for token format/hash invariants), `scripts/seed.ts` (cleanup if needed)
  - **Depends on:** —
  - **Status:** `not done`
- **2. Token management UI** — `not done`
  - **Goal:** Workspace settings section showing token status (none, or active with prefix, created and last-used dates); Generate, Regenerate (confirm), and Revoke (confirm) actions; plaintext shown once with a copy button. Owners/admins see actions, members see status only; Server Actions re-check the role. Follow `DESIGN.md`.
  - **Rough file list:** `app/app/team/page.tsx` (or a workspace settings page), `components/api-token/*`, `lib/api-token-actions.ts`, component tests, Playwright journey in `e2e/`
  - **Depends on:** 1
  - **Status:** `not done`
- **3. Org-scoped link DAL** — `not done`
  - **Goal:** List/get/create/update/delete link functions that take an explicit `organizationId`; existing session-based exports become thin wrappers so dashboard behavior is unchanged. Refactor only: existing tests preserved, new tests cover explicit-org functions including cross-workspace isolation.
  - **Rough file list:** `lib/links.ts`, `lib/links.test.ts`, `lib/links-org.ts` (if split out)
  - **Depends on:** —
  - **Status:** `not done`
- **4. MCP endpoint, bearer auth & read-only link tools** — `not done`
  - **Goal:** `app/api/mcp/route.ts` using the SDK's stateless Streamable HTTP transport. Resolve `Authorization: Bearer` to a workspace via `verify` and update `last_used_at`; return 401 with `WWW-Authenticate` for missing, invalid, or revoked tokens. Ensure the `proxy.ts` session gate does not block the route. Tools: `list_links` (search, limit) and `get_link`, scoped to the token's workspace. Add `@modelcontextprotocol/sdk` as a direct dependency; check route APIs against `node_modules/next/dist/docs/`.
  - **Rough file list:** `package.json`, `app/api/mcp/route.ts`, `lib/mcp/server.ts`, `lib/mcp/auth.ts`, `lib/mcp/*.test.ts`, `proxy.ts`, `.cursor/setup-worktree-unix.sh` and `.cursor/setup-cloud.sh` (if setup changes)
  - **Depends on:** 1, 3
  - **Status:** `not done`
- **5. MCP link management tools** — `not done`
  - **Goal:** `create_link`, `update_link`, `delete_link` validated with existing Zod schemas in `lib/link-schemas.ts`; always scoped to the token's workspace (another workspace's link ID → not found); slug conflicts map to tool errors.
  - **Rough file list:** `lib/mcp/link-tools.ts`, `lib/mcp/link-tools.test.ts`, `lib/mcp/server.ts`
  - **Depends on:** 4
  - **Status:** `not done`
- **6. MCP analytics tools (existing click totals)** — `not done`
  - **Goal:** `get_link_clicks`, `workspace_click_summary` (total links, total clicks), `top_links` (limit) using only `links.clicks`, no new tables. Tests cover limits, empty workspaces, and cross-workspace isolation.
  - **Rough file list:** `lib/analytics.ts`, `lib/analytics.test.ts`, `lib/mcp/analytics-tools.ts`, `lib/mcp/analytics-tools.test.ts`, `lib/mcp/server.ts`
  - **Depends on:** 4
  - **Status:** `not done`
