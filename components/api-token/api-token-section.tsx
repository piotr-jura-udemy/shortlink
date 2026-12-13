"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon } from "lucide-react";
import {
  generateApiToken,
  regenerateApiToken,
  revokeApiToken,
  type SerializedApiTokenMeta,
} from "@/lib/api-token-actions";
import { canManageMembers } from "@/lib/team-permissions";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const COPY_API_TOKEN_BUTTON_LABEL = "Copy API token";
const COPIED_API_TOKEN_BUTTON_LABEL = "Copied";

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

type ConfirmKind = "regenerate" | "revoke" | null;

type RevealedToken = {
  token: string;
  copied: boolean;
};

export function resetRevealedAfterCopyFlash(
  current: RevealedToken,
): RevealedToken {
  return { token: current.token, copied: false };
}

export function resolveCopyToken(
  revealed: RevealedToken | null,
): string | null {
  const token = revealed?.token;
  if (!token) return null;
  return token;
}

export function ApiTokenSection({
  organizationId,
  callerRole,
  initialMeta,
}: {
  organizationId: string;
  callerRole: string;
  initialMeta: SerializedApiTokenMeta | null;
}) {
  const router = useRouter();
  const manage = canManageMembers(callerRole);
  const [meta, setMeta] = useState(initialMeta);
  const [revealed, setRevealed] = useState<RevealedToken | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);

  function clearError() {
    setError(null);
  }

  function openRegenerateConfirm() {
    setConfirm("regenerate");
  }

  function openRevokeConfirm() {
    setConfirm("revoke");
  }

  async function handleGenerate() {
    if (isPending) return;
    clearError();
    setIsPending(true);
    try {
      const result = await generateApiToken({ organizationId });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMeta(result.meta);
      setRevealed({ token: result.token, copied: false });
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  async function handleRegenerate() {
    if (isPending) return;
    clearError();
    setIsPending(true);
    try {
      const result = await regenerateApiToken({ organizationId });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMeta(result.meta);
      setRevealed({ token: result.token, copied: false });
      setConfirm(null);
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  async function handleRevoke() {
    if (isPending) return;
    clearError();
    setIsPending(true);
    try {
      const result = await revokeApiToken({ organizationId });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMeta(null);
      setRevealed(null);
      setConfirm(null);
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  async function handleCopy() {
    const token = resolveCopyToken(revealed);
    if (token === null) return;
    try {
      await navigator.clipboard.writeText(token);
      setRevealed({ token, copied: true });
      window.setTimeout(() => {
        setRevealed((current) =>
          current ? resetRevealedAfterCopyFlash(current) : current,
        );
      }, 1500);
    } catch {
      setError("Could not copy the API token");
    }
  }

  const copyButtonLabel = revealed?.copied
    ? COPIED_API_TOKEN_BUTTON_LABEL
    : COPY_API_TOKEN_BUTTON_LABEL;

  return (
    <div className="grid gap-4">
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {meta ? (
        <dl className="grid gap-2 text-sm">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Status</dt>
            <dd className="font-medium text-foreground">Active</dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Prefix</dt>
            <dd className="font-mono text-foreground">
              {meta.tokenPrefix}
              <span aria-hidden>…</span>
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Created</dt>
            <dd className="text-foreground">{formatDate(meta.createdAt)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Last used</dt>
            <dd className="text-foreground">
              {meta.lastUsedAt ? formatDate(meta.lastUsedAt) : "Never"}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          No API token for this workspace.
        </p>
      )}

      {revealed ? (
        <div className="rounded-lg border border-border bg-muted/40 p-3">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Copy now — shown once
          </p>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="api-token-plaintext"
              type="text"
              readOnly
              value={revealed.token}
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-sm text-foreground"
              aria-label="API token"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopy}
              aria-label={copyButtonLabel}
            >
              {revealed.copied ? (
                <>
                  <CheckIcon data-icon="inline-start" />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon data-icon="inline-start" />
                  Copy
                </>
              )}
            </Button>
          </div>
        </div>
      ) : null}

      {manage ? (
        <div className="flex flex-wrap gap-2">
          {!meta ? (
            <Button type="button" size="sm" onClick={handleGenerate}>
              {isPending ? "Generating…" : "Generate token"}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={openRegenerateConfirm}
              >
                Regenerate
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isPending}
                onClick={openRevokeConfirm}
              >
                Revoke
              </Button>
            </>
          )}
        </div>
      ) : null}

      {confirm === "regenerate" ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            setConfirm(open ? "regenerate" : null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Regenerate API token?</AlertDialogTitle>
              <AlertDialogDescription>
                The current token stops working immediately. Agents using it
                will need the new secret.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleRegenerate}>
                {isPending ? "Regenerating…" : "Regenerate"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      {confirm === "revoke" ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            setConfirm(open ? "revoke" : null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Revoke API token?</AlertDialogTitle>
              <AlertDialogDescription>
                This deletes the workspace token. Agents will lose access until
                you generate a new one.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={handleRevoke}>
                {isPending ? "Revoking…" : "Revoke"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  );
}