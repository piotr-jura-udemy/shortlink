import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ApiTokenSection } from "@/components/api-token/api-token-section";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { WorkspaceSwitcher } from "@/components/workspaces/workspace-switcher";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { getApiTokenStatus } from "@/lib/api-token-queries";
import { canManageMembers } from "@/lib/team-permissions";
import { getSession, restoreActiveOrganization } from "@/lib/session";
import { listWorkspaces } from "@/lib/workspaces";

/** Session and active workspace must resolve before settings stream. */
export const instant = false;

export default async function SettingsPage() {
  await connection();
  const session = await getSession();
  if (!session) {
    redirect("/login?next=/app/settings");
  }

  const [activeWorkspaceId, workspaces] = await Promise.all([
    restoreActiveOrganization(session),
    listWorkspaces(),
  ]);

  const active =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;

  if (!active) {
    redirect("/app");
  }

  const tokenStatus = await getApiTokenStatus({ organizationId: active.id });
  const meta = tokenStatus.success ? tokenStatus.meta : null;
  const loadError = tokenStatus.success ? null : tokenStatus.error;
  const manage = canManageMembers(active.role);
  const showTeamLink = !active.isPersonal;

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
            Settings
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {active.name}
          </h1>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            Workspace settings for agents and integrations.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-1">
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeWorkspaceId={active.id}
          />
          {showTeamLink ? (
            <Link
              href="/app/team"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              Team
            </Link>
          ) : null}
          <SignOutButton />
        </div>
      </header>

      {loadError ? (
        <p className="mb-6 text-sm text-destructive" role="alert">
          {loadError}
        </p>
      ) : null}

      <section>
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              API token
            </h2>
            <p className="mt-1 max-w-lg text-sm text-muted-foreground">
              One bearer token per workspace for MCP agents.
              {manage
                ? " Generate, rotate, or revoke it here."
                : " Only owners and admins can change it."}
            </p>
          </div>
          <Link
            href="/app"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Back to links
          </Link>
        </div>
        <ApiTokenSection
          key={active.id}
          organizationId={active.id}
          callerRole={active.role}
          initialMeta={meta}
        />
      </section>
    </div>
  );
}
