"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createTeam } from "@/lib/workspaces";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function CreateTeamDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  function handleOpenChange(next: boolean) {
    // Dialog open/close both go through here; always clear so close cannot
    // leave a stale name/error for the next open.
    setName("");
    setError(null);
    setIsPending(false);
    onOpenChange(next);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isPending) {
      return;
    }
    setError(null);
    setIsPending(true);
    try {
      const created = await createTeam({ name });
      if (!created.success) {
        setError(created.error);
        return;
      }

      handleOpenChange(false);
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  return (
    <>
      <span data-testid="create-team-name-state" hidden>
        {name}
      </span>
      <span data-testid="create-team-error-state" hidden>
        {error ?? ""}
      </span>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle className="font-display">Create a team</DialogTitle>
              <DialogDescription>
                Teams share links with members. Your personal workspace stays
                private.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid gap-2">
              <Label htmlFor="create-team-name">Team name</Label>
              <Input
                id="create-team-name"
                placeholder="Acme Team"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoFocus
                maxLength={80}
              />
              {error ? (
                <p className="text-sm text-destructive">{error}</p>
              ) : null}
            </div>
            <DialogFooter className="mt-4">
              <Button type="submit" disabled={isPending}>
                {isPending ? "Creating…" : "Create team"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
