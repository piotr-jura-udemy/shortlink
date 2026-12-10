"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, PlusIcon } from "lucide-react";
import { createTeamInvite } from "@/lib/team-invites";
import {
  canAssignRole,
  TEAM_ROLES,
  type TeamRole,
} from "@/lib/team-permissions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function absoluteInviteUrl(inviteUrl: string): string {
  if (typeof window === "undefined") {
    return inviteUrl;
  }
  return new URL(inviteUrl, window.location.origin).toString();
}

export function InviteMemberDialog({
  organizationId,
  callerRole,
}: {
  organizationId: string;
  callerRole: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("member");
  const [error, setError] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, setIsPending] = useState(false);

  const roles = TEAM_ROLES.filter((candidate) =>
    canAssignRole(callerRole, candidate),
  );

  function resetForm() {
    setEmail("");
    setRole("member");
    setError(null);
    setInviteLink(null);
    setCopied(false);
    setIsPending(false);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      resetForm();
    }
    setOpen(next);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isPending) {
      return;
    }
    setError(null);
    setIsPending(true);
    try {
      const result = await createTeamInvite({
        organizationId,
        email,
        role,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setInviteLink(absoluteInviteUrl(result.invite.inviteUrl));
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  async function handleCopy() {
    if (!inviteLink) {
      return;
    }
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Could not copy the invite link");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button type="button" size="sm">
            <PlusIcon data-icon="inline-start" />
            Invite member
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        {inviteLink ? (
          <div>
            <DialogHeader>
              <DialogTitle className="font-display">Invite created</DialogTitle>
              <DialogDescription>
                Copy this link and send it to the teammate. They must sign in
                with the invited email to join.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid gap-2">
              <Label htmlFor="invite-link">Invite link</Label>
              <div className="flex gap-2">
                <Input
                  id="invite-link"
                  readOnly
                  value={inviteLink}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopy}
                  aria-label={copied ? "Copied" : "Copy invite link"}
                >
                  {copied ? <CheckIcon /> : <CopyIcon />}
                </Button>
              </div>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
            <DialogFooter className="mt-4">
              <Button type="button" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle className="font-display">Invite a teammate</DialogTitle>
              <DialogDescription>
                We’ll create a copyable invite link. No email is sent.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="invite-email">Email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  autoComplete="email"
                  placeholder="teammate@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  autoFocus
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="invite-role">Role</Label>
                <select
                  id="invite-role"
                  className="h-8 rounded-lg border border-border bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  value={role}
                  onChange={(event) =>
                    setRole(event.target.value as TeamRole)
                  }
                >
                  {roles.map((candidate) => (
                    <option key={candidate} value={candidate}>
                      {candidate}
                    </option>
                  ))}
                </select>
              </div>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
            <DialogFooter className="mt-4">
              <Button type="submit" disabled={isPending}>
                {isPending ? "Creating…" : "Create invite"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
