# Teams Roadmap

Agreed product and architecture direction:

- **Workspace model:** Each user's personal workspace stays private and non-invitable; users explicitly create named teams and switch between their personal workspace and teams.
- **Invite delivery:** Copyable `/invite/<token>` link backed by an unguessable token (no outbound email provider or email verification); invited teammates sign up or log in and join the team.
- **Roles & link access:** `owner`, `admin`, and `member`. All members on a team see and manage the team's links (via existing `organizationId` scoping); only `owner` and `admin` can invite or remove members.

## Slices

- **1. Teams ADR & personal-vs-team workspace model** — `not done`
  - **Goal:** Record ADR 0004 (teams, copyable token invites, `owner`/`admin`/`member` roles) and update `DESIGN.md`; mark personal workspaces distinctly from teams in the schema so `getPersonalOrganizationId` and `restoreActiveOrganization` always resolve the true personal workspace; add server-side helpers/actions to list workspaces, create a named team, and switch active workspace.
  - **Rough file list:** `docs/decisions/0004-teams-and-invites.md`, `DESIGN.md`, `lib/auth-schema.ts`, `drizzle/` migration, `lib/auth.ts`, `lib/session.ts`, `lib/workspaces.ts`, `lib/workspace-schemas.ts`, `scripts/seed.ts`, `lib/workspaces.test.ts`, `lib/session.test.ts`, `lib/ensure-personal-organization.test.ts`
  - **Depends on:** —
  - **Status:** `not done`
- **2. Role permissions & member management backend** — `not done`
  - **Goal:** Enforce `owner`, `admin`, and `member` authorization rules in the DAL/Server Actions: list team members, change member roles, and remove members; block non-admin/owner mutations, protect the last owner from removal/demotion, forbid inviting/mutating personal workspaces, and keep unguarded Better Auth org HTTP routes disabled.
  - **Rough file list:** `lib/team-permissions.ts`, `lib/team-members.ts`, `lib/team-schemas.ts`, `lib/auth.ts`, `lib/team-permissions.test.ts`, `lib/team-members.test.ts`
  - **Depends on:** 1
  - **Status:** `not done`
- **3. Copyable invite links & acceptance flow** — `not done`
  - **Goal:** Let team `owner`/`admin` create, list, and cancel email-addressed invites backed by an unguessable token (returning a copyable `/invite/<token>` link); add `/invite/[token]` so logged-out teammates sign up or sign in with `next` round-trip and join the team, switching their active workspace to that team; handle expired, canceled, used, and wrong-email states.
  - **Rough file list:** `lib/auth-schema.ts`, `drizzle/` migration, `lib/team-invites.ts`, `lib/team-schemas.ts`, `app/invite/[token]/page.tsx`, `components/teams/invite-accept-card.tsx`, `lib/team-invites.test.ts`, `e2e/team-invite.spec.ts`
  - **Depends on:** 1, 2
  - **Status:** `not done`
- **4. Workspace switcher & create-team UI** — `not done`
  - **Goal:** Add a workspace switcher in `/app` showing the active personal workspace or team, letting users switch workspaces (scoping `/app` links immediately) and create a new named team from a dialog.
  - **Rough file list:** `app/app/page.tsx`, `components/workspaces/workspace-switcher.tsx`, `components/workspaces/create-team-dialog.tsx`, `components/workspaces/workspace-switcher.test.tsx`, `e2e/workspaces.spec.ts`
  - **Depends on:** 1
  - **Status:** `not done`
- **5. Team members, roles & invite management UI** — `not done`
  - **Goal:** Add `/app/team` (for active teams; redirects to `/app` when in personal workspace) to view team members and roles, invite teammates by email and copy the generated invite link, view/cancel pending invites, change roles, and remove members with role-appropriate controls.
  - **Rough file list:** `app/app/team/page.tsx`, `app/app/page.tsx`, `components/teams/team-members-table.tsx`, `components/teams/invite-member-dialog.tsx`, `components/teams/pending-invitations-list.tsx`, `components/teams/team-members-table.test.tsx`, `e2e/team-management.spec.ts`
  - **Depends on:** 2, 3, 4
  - **Status:** `not done`
