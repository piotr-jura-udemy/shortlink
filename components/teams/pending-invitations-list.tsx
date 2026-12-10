"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, XIcon } from "lucide-react";
import type { TeamInvite } from "@/lib/team-invite-types";
import { cancelTeamInvite } from "@/lib/team-invites";
import { Button } from "@/components/ui/button";

function absoluteInviteUrl(inviteUrl: string): string {
  if (typeof window === "undefined") {
    return inviteUrl;
  }
  return new URL(inviteUrl, window.location.origin).toString();
}

function formatExpiry(expiresAt: Date | string): string {
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function PendingInvitationsList({
  organizationId,
  invites,
}: {
  organizationId: string;
  invites: TeamInvite[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function handleCopy(invite: TeamInvite) {
    try {
      await navigator.clipboard.writeText(absoluteInviteUrl(invite.inviteUrl));
      setCopiedId(invite.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === invite.id ? null : current));
      }, 1500);
    } catch {
      setError("Could not copy the invite link");
    }
  }

  function handleCancel(invitationId: string) {
    if (isPending) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await cancelTeamInvite({
        organizationId,
        invitationId,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  if (invites.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No pending invites.</p>
    );
  }

  return (
    <div className="grid gap-3">
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {invite.email}
              </p>
              <p className="text-xs text-muted-foreground">
                {invite.role} · expires {formatExpiry(invite.expiresAt)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={() => handleCopy(invite)}
                aria-label={
                  copiedId === invite.id
                    ? "Copied invite link"
                    : `Copy invite link for ${invite.email}`
                }
              >
                {copiedId === invite.id ? <CheckIcon /> : <CopyIcon />}
                {copiedId === invite.id ? "Copied" : "Copy link"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isPending}
                onClick={() => handleCancel(invite.id)}
                aria-label={`Cancel invite for ${invite.email}`}
              >
                <XIcon />
                Cancel
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
