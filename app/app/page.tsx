import Link from "next/link";
import { Suspense } from "react";
import { CreateLinkDialog } from "@/components/create-link-dialog";
import { LinksDashboard } from "@/components/links-dashboard";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { WorkspaceSwitcher } from "@/components/workspaces/workspace-switcher";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { getSession, restoreActiveOrganization } from "@/lib/session";
import { listWorkspaces } from "@/lib/workspaces";

function DashboardFallback() {
  return (
    <div className="rounded-lg border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
      Loading links…
    </div>
  );
}

async function AppHeader() {
  const session = await getSession();
  if (!session) {
    return null;
  }

  const [activeWorkspaceId, workspaces] = await Promise.all([
    restoreActiveOrganization(session),
    listWorkspaces(),
  ]);

  const activeWorkspace = workspaces.find(
    (workspace) => workspace.id === activeWorkspaceId,
  );
  const showTeamLink = Boolean(activeWorkspace && !activeWorkspace.isPersonal);

  return (
    <header className="mb-10 flex items-start justify-between gap-6">
      <div className="min-w-0">
        <h1 className="font-display text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
          <Link
            href="/"
            className="transition-opacity duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] hover:opacity-70"
          >
            shortlink
          </Link>
        </h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground sm:text-base">
          Compress a URL. Keep the path.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Signed in as {session.user.email}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-1">
        {activeWorkspaceId ? (
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
          />
        ) : null}
        {showTeamLink ? (
          <Link
            href="/app/team"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Team
          </Link>
        ) : null}
        <Link
          href="/app/settings"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Settings
        </Link>
        <SignOutButton />
        <CreateLinkDialog />
      </div>
    </header>
  );
}

export default function AppPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-10 sm:px-6 sm:py-14">
      <Suspense
        fallback={
          <header className="mb-10 h-24 animate-pulse rounded-lg bg-muted/40" />
        }
      >
        <AppHeader />
      </Suspense>

      <Suspense fallback={<DashboardFallback />}>
        <LinksDashboard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
