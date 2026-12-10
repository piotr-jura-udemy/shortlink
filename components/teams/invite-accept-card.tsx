"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import type { InvitePreview } from "@/lib/team-invite-types";
import { acceptTeamInvite } from "@/lib/team-invites";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function InviteAcceptCard({
  preview,
  sessionEmail,
}: {
  preview: InvitePreview;
  sessionEmail: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (preview.state === "missing") {
    return (
      <InviteShell title="Invite not found">
        <p className="text-sm text-muted-foreground">
          This invite link is invalid or has been removed.
        </p>
        <Link
          href="/app"
          className={cn(buttonVariants({ variant: "outline" }), "mt-6 inline-flex")}
        >
          Go to app
        </Link>
      </InviteShell>
    );
  }

  if (preview.state === "canceled") {
    return (
      <InviteShell title="Invite canceled">
        <p className="text-sm text-muted-foreground">
          The invite to join{" "}
          <span className="text-foreground">{preview.teamName}</span> was
          canceled.
        </p>
      </InviteShell>
    );
  }

  if (preview.state === "accepted") {
    return (
      <InviteShell title="Invite already used">
        <p className="text-sm text-muted-foreground">
          This invite to join{" "}
          <span className="text-foreground">{preview.teamName}</span> was already
          accepted.
        </p>
        <Link
          href="/app"
          className={cn(buttonVariants(), "mt-6 inline-flex")}
        >
          Go to app
        </Link>
      </InviteShell>
    );
  }

  if (preview.state === "expired") {
    return (
      <InviteShell title="Invite expired">
        <p className="text-sm text-muted-foreground">
          The invite to join{" "}
          <span className="text-foreground">{preview.teamName}</span> has
          expired. Ask a team admin for a new link.
        </p>
      </InviteShell>
    );
  }

  const next = `/invite/${preview.token}`;
  const nextQuery = encodeURIComponent(next);

  if (!sessionEmail) {
    return (
      <InviteShell title={`Join ${preview.teamName}`}>
        <p className="text-sm text-muted-foreground">
          You were invited as{" "}
          <span className="text-foreground">{preview.email}</span>. Sign in or
          create an account with that email to join the team.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link
            href={`/signup?next=${nextQuery}`}
            className={cn(buttonVariants(), "inline-flex w-full sm:w-auto")}
          >
            Create account
          </Link>
          <Link
            href={`/login?next=${nextQuery}`}
            className={cn(
              buttonVariants({ variant: "outline" }),
              "inline-flex w-full sm:w-auto",
            )}
          >
            Sign in
          </Link>
        </div>
      </InviteShell>
    );
  }

  if (normalizeEmail(sessionEmail) !== preview.email) {
    return (
      <InviteShell title="Wrong account">
        <p className="text-sm text-muted-foreground">
          This invite is for{" "}
          <span className="text-foreground">{preview.email}</span>, but you are
          signed in as <span className="text-foreground">{sessionEmail}</span>.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign out and continue with the invited email to join{" "}
          <span className="text-foreground">{preview.teamName}</span>.
        </p>
        <Link
          href="/app"
          className={cn(buttonVariants({ variant: "outline" }), "mt-6 inline-flex")}
        >
          Go to app
        </Link>
      </InviteShell>
    );
  }

  return (
    <InviteShell title={`Join ${preview.teamName}`}>
      <p className="text-sm text-muted-foreground">
        Join as <span className="text-foreground">{preview.email}</span> with the{" "}
        <span className="text-foreground">{preview.role}</span> role.
      </p>
      {error ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        className="mt-6"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await acceptTeamInvite({ token: preview.token });
            if (!result.success) {
              setError(result.error);
              return;
            }
            router.push("/app");
            router.refresh();
          });
        }}
      >
        {pending ? "Joining…" : "Join team"}
      </Button>
    </InviteShell>
  );
}

function InviteShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">
        {title}
      </h1>
      <div className="mt-4">{children}</div>
    </div>
  );
}
