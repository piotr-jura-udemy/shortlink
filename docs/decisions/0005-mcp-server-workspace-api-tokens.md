# 0005. MCP server with workspace API tokens

- Status: Accepted
- Date: 2026-12-13
- Deciders: Project maintainers

## Context

[ADR 0001](./0001-nextjs-sqlite-no-auth-shortener.md) keeps dashboard mutations on Server Actions and treats a public HTTP API as out of scope until decided separately. [ADR 0003](./0003-better-auth-org-ownership.md) listed agent API tokens as a non-goal for that phase.

Product now needs an AI-agent surface: manage links and read click totals for one workspace without a browser session. Agents authenticate with a long-lived secret; humans manage that secret from workspace settings. Analytics stay on the existing `links.clicks` totals (no click-events table).

Constraints from the product discussion:

- One deployable Next.js app; no separate MCP process
- One bearer token per workspace (organization), not per user
- Owners and admins may generate, regenerate, and revoke; members may see status only
- Personal workspaces are allowed (their sole owner qualifies via the same role check)
- Never store plaintext tokens; show plaintext only once on generate/regenerate

## Decision

| Concern | Choice |
|--------|--------|
| Agent transport | **MCP** over **Streamable HTTP** at a Next.js Route Handler (`/api/mcp`), using `@modelcontextprotocol/sdk` |
| Auth | `Authorization: Bearer <token>` resolved to exactly one `organizationId` |
| Token cardinality | **At most one** active token per workspace (`UNIQUE(organization_id)`) |
| Storage | `workspace_api_token`: SHA-256 **hash** of the secret, display **prefix**, `created_by`, `created_at`, `last_used_at` |
| Lifecycle | `generate` inserts; `regenerate` replaces the hash atomically (old secret fails immediately); `revoke` deletes the row |
| Authorization | Mutations require membership + `canManageMembers` (owner/admin); personal orgs allowed |
| Link/analytics scope | All MCP tools operate only on the token’s workspace; session-based dashboard DAL remains separate |
| Dashboard mutations | Unchanged: Server Actions for human UI; MCP is the agent HTTP surface |

This ADR **extends** [ADR 0001](./0001-nextjs-sqlite-no-auth-shortener.md) and [ADR 0003](./0003-better-auth-org-ownership.md) for a focused agent API. It replaces 0003’s non-goal of “agent API tokens” without changing Better Auth sessions, org-scoped links, or Server Actions for the human dashboard.

### Non-goals (this ADR’s scope)

- Per-user or multi-token-per-workspace API keys
- OAuth / dynamic client registration for MCP
- A general public REST/GraphQL CRUD API beyond MCP tools
- Click-event streams or analytics beyond existing `links.clicks`

## Consequences

### Positive

- Agents can automate link management with a single workspace-scoped secret
- Hash-at-rest limits blast radius if the database leaks
- Regenerating invalidates the previous secret without a grace window
- Reuses existing owner/admin permission helper and org membership model

### Negative / constraints

- A stolen token grants full MCP tool access to that workspace until revoke/regenerate
- Streamable HTTP MCP must stay outside the session cookie gate in `proxy.ts`
- Link DAL used by MCP needs an explicit-`organizationId` path (session helpers alone are insufficient)
- `@modelcontextprotocol/sdk` becomes a direct dependency of the app

### Guidance for humans and agents

- Never persist or log plaintext tokens after the generate/regenerate response
- Always resolve the workspace from `verify(token)`, never from client-supplied organization IDs on MCP calls
- Do not add a second parallel public API style without a new ADR
- Keep dashboard Server Actions on session auth; do not accept bearer tokens there

## Alternatives considered

- **REST Route Handlers with the same tokens** — workable, but MCP is the product ask for agent tooling; rejected as the primary surface
- **Per-user tokens** — richer audit; rejected to keep one secret per workspace and simpler settings UX
- **Session-cookie MCP** — awkward for headless agents; rejected in favor of bearer tokens
- **Store encrypted plaintext for re-display** — convenient UX; rejected because a DB leak would expose live secrets
