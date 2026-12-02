"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, ChevronsUpDownIcon, PlusIcon } from "lucide-react";
import { switchWorkspace, type Workspace } from "@/lib/workspaces";
import { CreateTeamDialog } from "@/components/workspaces/create-team-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function WorkspaceSwitcher({
  workspaces,
  activeWorkspaceId,
}: {
  workspaces: Workspace[];
  activeWorkspaceId: string;
}) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const active =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ??
    workspaces[0];

  function handleSwitch(organizationId: string) {
    if (organizationId === activeWorkspaceId || isPending) {
      return;
    }

    setError(null);
    setMenuOpen(false);
    startTransition(async () => {
      const result = await switchWorkspace({ organizationId });
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  if (!active) {
    return null;
  }

  return (
    <>
      <div className="flex flex-col items-stretch gap-1">
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                aria-label="Switch workspace"
                className="max-w-[14rem] justify-between gap-2"
              />
            }
          >
            <span className="min-w-0 truncate">{active.name}</span>
            <ChevronsUpDownIcon data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
              {workspaces.map((workspace) => {
                const isActive = workspace.id === activeWorkspaceId;
                return (
                  <DropdownMenuItem
                    key={workspace.id}
                    disabled={isPending}
                    onClick={() => handleSwitch(workspace.id)}
                  >
                    {isActive ? (
                      <CheckIcon className="size-4" />
                    ) : (
                      <span className="size-4" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {workspace.name}
                    </span>
                    {workspace.isPersonal ? (
                      <span className="text-xs text-muted-foreground">
                        Personal
                      </span>
                    ) : null}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                setError(null);
                setMenuOpen(false);
                setCreateOpen(true);
              }}
            >
              <PlusIcon />
              Create team
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <CreateTeamDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
