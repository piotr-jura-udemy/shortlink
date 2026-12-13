import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { InviteMemberDialog } from "@/components/teams/invite-member-dialog";
import { PendingInvitationsList } from "@/components/teams/pending-invitations-list";
import { TeamMembersTable } from "@/components/teams/team-members-table";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { WorkspaceSwitcher } from "@/components/workspaces/workspace-switcher";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { listPendingTeamInvites } from "@/lib/team-invite-queries";
import { listTeamMembers } from "@/lib/team-members";
import { canManageMembers } from "@/lib/team-permissions";
import { getSession, restoreActiveOrganization } from "@/lib/session";
import { listWorkspaces } from "@/lib/workspaces";

/** Session and active workspace must resolve before team management streams. */
export const instant = false;

export default async function TeamPage() {
  await connection();
  const session = await getSession();
  if (!session) {
    redirect("/login?next=/app/team");
  }

  const [activeWorkspaceId, workspaces] = await Promise.all([
    restoreActiveOrganization(session),
    listWorkspaces(),
  ]);

  const active =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;

  if (!active || active.isPersonal) {
    redirect("/app");
  }

  const manage = canManageMembers(active.role);
  const [membersResult, invitesResult] = await Promise.all([
    listTeamMembers({ organizationId: active.id }),
    manage
      ? listPendingTeamInvites({ organizationId: active.id })
      : Promise.resolve({ success: true as const, invites: [] }),
  ]);

  const members = membersResult.success ? membersResult.members : [];
  const invites = invitesResult.success ? invitesResult.invites : [];
  const loadError =
    (!membersResult.success ? membersResult.error : null) ??
    (!invitesResult.success ? invitesResult.error : null);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-10 flex items-start justify-between gap-6">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            <Link
              href="/app"
              className="transition-opacity hover:opacity-70"
            >
              Links
            </Link>
            <span className="mx-2 text-border">/</span>
            Team
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {active.name}
          </h1>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            Members share this team’s links. Owners and admins can invite
            people and manage roles.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-1">
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeWorkspaceId={active.id}
          />
          <Link
            href="/app/settings"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Settings
          </Link>
          <SignOutButton />
          {manage ? (
            <InviteMemberDialog
              key={active.id}
              organizationId={active.id}
              callerRole={active.role}
            />
          ) : null}
        </div>
      </header>

      {loadError ? (
        <p className="mb-6 text-sm text-destructive" role="alert">
          {loadError}
        </p>
      ) : null}

      <section className="mb-10">
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Members
          </h2>
          <Link
            href="/app"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Back to links
          </Link>
        </div>
        <TeamMembersTable
          key={active.id}
          organizationId={active.id}
          members={members}
          callerRole={active.role}
          currentUserId={session.user.id}
        />
      </section>

      {manage ? (
        <section>
          <h2 className="mb-4 text-lg font-semibold tracking-tight text-foreground">
            Pending invites
          </h2>
          <PendingInvitationsList
            key={active.id}
            organizationId={active.id}
            invites={invites}
          />
        </section>
      ) : null}
    </div>
  );
}
