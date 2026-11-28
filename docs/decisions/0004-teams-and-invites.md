# 0004. Teams, personal workspaces, and copyable invite links

- Status: Accepted
- Date: 2026-11-28
- Deciders: Project maintainers

## Context

[ADR 0003](./0003-better-auth-org-ownership.md) shipped Better Auth with one auto-created organization per signup and deferred invites. Product now needs real teams: invite teammates, roles, and switching between a private personal workspace and named teams—without adding an outbound email provider or email verification yet.

Constraints from the product discussion:

- Personal workspace stays **private and non-invitable**; teams are explicit, named organizations users create
- Invite delivery is a **copyable `/invite/<token>` link** (unguessable token); no email provider
- Roles: `owner`, `admin`, `member` — all team members see/manage that team’s links; only `owner`/`admin` invite or remove
- Keep Better Auth + Drizzle SQLite; keep global slug uniqueness and `links.organizationId` scoping
- Unguarded Better Auth organization invite/member HTTP routes stay disabled until our own flows cover them

## Decision

| Concern | Choice |
|--------|--------|
| Workspace model | One **personal** organization per user (`organization.isPersonal = true`), plus zero or more **team** organizations (`isPersonal = false`) |
| Personal vs team | Personal orgs are never invite targets; teams are created explicitly (named) by a user who becomes `owner` |
| Active workspace | Session `activeOrganizationId`; users may switch among orgs they belong to; restore falls back to the user’s personal org |
| Roles | Better Auth org roles: `owner`, `admin`, `member` |
| Link access | Unchanged: list/mutate scoped to active `organizationId`; every team member shares that team’s links |
| Invites (architecture) | App-owned invite records with an unguessable token and copyable `/invite/<token>` URL; accept after signup/login (email match); no outbound email |
| Auth HTTP surface | Keep Better Auth invite/member mutation paths disabled; expose workspace/team operations via Server Actions / DAL |

This ADR **extends** [ADR 0003](./0003-better-auth-org-ownership.md). It replaces that ADR’s non-goals of “no invite UI / org switcher / custom roles UI” for the teams feature, without changing the Better Auth + SQLite + org-scoped links foundation.

### Non-goals (this ADR’s scope)

- Outbound email, email verification, or magic-link invites
- OAuth / MFA / passkeys
- Per-user slug namespaces
- Enabling raw Better Auth organization invite HTTP endpoints

## Consequences

### Positive

- `getPersonalOrganizationId` can resolve the true personal workspace once a user belongs to multiple orgs
- Teams reuse existing `organizationId` ACL on links
- Copyable tokens avoid standing up email infrastructure before invite UX ships

### Negative / constraints

- Personal vs team must be enforced in app code (invites/mutations must reject personal orgs)
- Without email verification, invite acceptance must bind the token to the invited address and session user carefully (later slice)
- Role and invite HTTP routes remain app-owned; do not re-enable Better Auth’s unguarded org invite endpoints casually

### Guidance for humans and agents

- Always resolve “personal workspace” via `isPersonal`, never “first membership”
- Do not invite to or treat personal workspaces as teams
- Implement invite accept/create and role mutations in the DAL with explicit checks; keep Better Auth invite/member paths disabled unless a later ADR says otherwise

## Alternatives considered

- **Email-provider invites** — better UX later; rejected for this phase (no outbound email)
- **No personal workspace (everything is a team)** — forces invites into the default space; rejected
- **`links.userId` plus separate team sharing** — duplicates ACL already provided by org membership; rejected
- **Re-enable Better Auth invite HTTP routes as-is** — unsafe without email verification; rejected in favor of tokenized app flows
