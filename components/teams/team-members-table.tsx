"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontalIcon, Trash2Icon } from "lucide-react";
import {
  removeTeamMember,
  updateMemberRole,
  type TeamMember,
} from "@/lib/team-members";
import {
  canAssignRole,
  canManageMembers,
  canMutateMember,
  isLastOwner,
  TEAM_ROLES,
  type TeamRole,
} from "@/lib/team-permissions";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function assignableRoles(callerRole: string): TeamRole[] {
  return TEAM_ROLES.filter((role) => canAssignRole(callerRole, role));
}

export function TeamMembersTable({
  organizationId,
  members,
  callerRole,
  currentUserId,
}: {
  organizationId: string;
  members: TeamMember[];
  callerRole: string;
  currentUserId: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [isPending, startTransition] = useTransition();
  const manage = canManageMembers(callerRole);
  const ownerCount = members.filter((member) => member.role === "owner").length;

  function changeRole(member: TeamMember, role: TeamRole) {
    if (role === member.role || isPending) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await updateMemberRole({
        organizationId,
        memberId: member.id,
        role,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function confirmRemove() {
    if (isPending) {
      return;
    }
    const target = removeTarget!;
    setError(null);
    startTransition(async () => {
      const result = await removeTeamMember({
        organizationId,
        memberId: target.id,
      });
      if (!result.success) {
        setError(result.error);
        setRemoveTarget(null);
        return;
      }
      setRemoveTarget(null);
      router.refresh();
    });
  }

  return (
    <>
      {error ? (
        <p className="mb-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Member</TableHead>
              <TableHead>Role</TableHead>
              {manage ? (
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => {
              const isYou = member.userId === currentUserId;
              const canEdit =
                manage && canMutateMember(callerRole, member.role);
              const lastOwner = isLastOwner(member.role, ownerCount);
              const roles = assignableRoles(callerRole);

              return (
                <TableRow key={member.id}>
                  <TableCell>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {member.name}
                        {isYou ? (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            You
                          </span>
                        ) : null}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {member.email}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell>
                    {canEdit ? (
                      <label className="sr-only" htmlFor={`role-${member.id}`}>
                        Role for {member.name}
                      </label>
                    ) : null}
                    {canEdit ? (
                      <select
                        id={`role-${member.id}`}
                        className="h-8 rounded-lg border border-border bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                        value={member.role}
                        disabled={isPending || lastOwner}
                        onChange={(event) =>
                          changeRole(member, event.target.value as TeamRole)
                        }
                      >
                        {roles.map((role) => (
                          <option
                            key={role}
                            value={role}
                            disabled={lastOwner && role !== "owner"}
                          >
                            {role}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-sm capitalize text-foreground">
                        {member.role}
                      </span>
                    )}
                  </TableCell>
                  {manage ? (
                    <TableCell>
                      {canEdit && !lastOwner ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={isPending}
                                aria-label={`Actions for ${member.name}`}
                              />
                            }
                          >
                            <MoreHorizontalIcon />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setRemoveTarget(member)}
                            >
                              <Trash2Icon />
                              Remove
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <AlertDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove member?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget
                ? `${removeTarget.name} (${removeTarget.email}) will lose access to this team’s links.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={confirmRemove}
            >
              {isPending ? "Removing…" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
