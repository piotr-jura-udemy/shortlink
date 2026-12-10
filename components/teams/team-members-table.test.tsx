/**
 * @vitest-environment jsdom
 */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeTeamMember, updateMemberRole } from "@/lib/team-members";
import { TeamMembersTable } from "./team-members-table";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/lib/team-members", () => ({
  updateMemberRole: vi.fn(),
  removeTeamMember: vi.fn(),
}));

const updateMemberRoleMock = vi.mocked(updateMemberRole);
const removeTeamMemberMock = vi.mocked(removeTeamMember);

const owner = {
  id: "mem_owner",
  userId: "user_owner",
  name: "Ada Owner",
  email: "ada@example.com",
  role: "owner",
};

const ownerTwo = {
  id: "mem_owner_two",
  userId: "user_owner_two",
  name: "Otis Owner",
  email: "otis@example.com",
  role: "owner",
};

const admin = {
  id: "mem_admin",
  userId: "user_admin",
  name: "Bea Admin",
  email: "bea@example.com",
  role: "admin",
};

const member = {
  id: "mem_member",
  userId: "user_member",
  name: "Casey Member",
  email: "casey@example.com",
  role: "member",
};

function option(select: HTMLSelectElement, value: string) {
  return select.querySelector(`option[value="${value}"]`) as HTMLOptionElement | null;
}

describe("TeamMembersTable", () => {
  beforeEach(() => {
    updateMemberRoleMock.mockReset();
    removeTeamMemberMock.mockReset();
    refreshMock.mockReset();
  });

  it("lets owners change roles and remove other members", async () => {
    updateMemberRoleMock.mockResolvedValue({
      success: true,
      member: { ...member, role: "admin" },
    });

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    const adaRow = screen.getByRole("row", { name: /Ada Owner/ });
    const caseyRow = screen.getByRole("row", { name: /Casey Member/ });
    expect(within(adaRow).getByText("You")).toBeTruthy();
    expect(within(caseyRow).queryByText("You")).toBeNull();

    const caseySelect = screen.getByLabelText(
      "Role for Casey Member",
    ) as HTMLSelectElement;
    expect(caseySelect.disabled).toBe(false);
    expect(option(caseySelect, "owner")?.disabled).toBe(false);
    expect(option(caseySelect, "admin")?.disabled).toBe(false);
    expect(option(caseySelect, "member")?.disabled).toBe(false);

    const adaSelect = screen.getByLabelText(
      "Role for Ada Owner",
    ) as HTMLSelectElement;
    expect(adaSelect.disabled).toBe(true);
    expect(option(adaSelect, "owner")?.disabled).toBe(false);
    expect(option(adaSelect, "admin")?.disabled).toBe(true);
    expect(option(adaSelect, "member")?.disabled).toBe(true);

    fireEvent.change(caseySelect, { target: { value: "admin" } });

    await waitFor(() => {
      expect(updateMemberRoleMock).toHaveBeenCalledWith({
        organizationId: "org_team",
        memberId: member.id,
        role: "admin",
      });
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(
        (
          screen.getByRole("button", {
            name: "Actions for Casey Member",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Casey Member" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(screen.getByRole("heading", { name: "Remove member?" })).toBeTruthy();
    expect(
      screen.getByText(
        "Casey Member (casey@example.com) will lose access to this team’s links.",
      ),
    ).toBeTruthy();

    removeTeamMemberMock.mockResolvedValue({
      success: true,
      member,
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => {
      expect(removeTeamMemberMock).toHaveBeenCalledWith({
        organizationId: "org_team",
        memberId: member.id,
      });
    });
    expect(refreshMock).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Remove member?" }),
      ).toBeNull();
    });
  });

  it("marks only the current user with You", () => {
    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={member.userId}
      />,
    );

    expect(
      within(screen.getByRole("row", { name: /Casey Member/ })).getByText(
        "You",
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("row", { name: /Ada Owner/ })).queryByText(
        "You",
      ),
    ).toBeNull();
  });

  it("hides management controls for members", () => {
    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="member"
        currentUserId={member.userId}
      />,
    );

    expect(screen.queryByLabelText(/Role for/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Actions for/ }),
    ).toBeNull();
    expect(screen.getByText("owner")).toBeTruthy();
    expect(screen.getByText("member")).toBeTruthy();
  });

  it("lets admins manage members but not owners, and omits the owner role option", () => {
    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, admin, member]}
        callerRole="admin"
        currentUserId={admin.userId}
      />,
    );

    expect(screen.queryByLabelText("Role for Ada Owner")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Actions for Ada Owner" }),
    ).toBeNull();

    const caseySelect = screen.getByLabelText(
      "Role for Casey Member",
    ) as HTMLSelectElement;
    expect(option(caseySelect, "owner")).toBeNull();
    expect(option(caseySelect, "admin")).toBeTruthy();
    expect(option(caseySelect, "member")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Actions for Casey Member" }),
    ).toBeTruthy();
  });

  it("treats neither of two owners as the last owner", () => {
    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, ownerTwo]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    const adaSelect = screen.getByLabelText(
      "Role for Ada Owner",
    ) as HTMLSelectElement;
    const otisSelect = screen.getByLabelText(
      "Role for Otis Owner",
    ) as HTMLSelectElement;

    expect(adaSelect.disabled).toBe(false);
    expect(otisSelect.disabled).toBe(false);
    expect(option(adaSelect, "admin")?.disabled).toBe(false);
    expect(option(otisSelect, "member")?.disabled).toBe(false);
    expect(
      screen.getByRole("button", { name: "Actions for Ada Owner" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Actions for Otis Owner" }),
    ).toBeTruthy();
  });

  it("does not offer remove for the last owner and disables demotion options", () => {
    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Actions for Ada Owner" }),
    ).toBeNull();

    const adaSelect = screen.getByLabelText(
      "Role for Ada Owner",
    ) as HTMLSelectElement;
    expect(adaSelect.disabled).toBe(true);
    expect(option(adaSelect, "owner")?.disabled).toBe(false);
    expect(option(adaSelect, "admin")?.disabled).toBe(true);
    expect(option(adaSelect, "member")?.disabled).toBe(true);
  });

  it("ignores selecting the same role again", () => {
    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    fireEvent.change(screen.getByLabelText("Role for Casey Member"), {
      target: { value: "member" },
    });

    expect(updateMemberRoleMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("ignores a second role change while the first is still pending", async () => {
    let resolveUpdate: (value: Awaited<ReturnType<typeof updateMemberRole>>) => void =
      () => {};
    updateMemberRoleMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    const caseySelect = screen.getByLabelText(
      "Role for Casey Member",
    ) as HTMLSelectElement;
    fireEvent.change(caseySelect, { target: { value: "admin" } });

    await waitFor(() => {
      expect(updateMemberRoleMock).toHaveBeenCalledTimes(1);
    });
    expect(caseySelect.disabled).toBe(true);

    fireEvent.change(caseySelect, { target: { value: "owner" } });
    expect(updateMemberRoleMock).toHaveBeenCalledTimes(1);

    resolveUpdate({
      success: true,
      member: { ...member, role: "admin" },
    });
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
  });

  it("clears a previous role error when retrying a role change", async () => {
    let resolveRetry: (value: Awaited<ReturnType<typeof updateMemberRole>>) => void =
      () => {};
    updateMemberRoleMock
      .mockResolvedValueOnce({
        success: false,
        error: "Cannot demote the last owner",
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    const caseySelect = screen.getByLabelText(
      "Role for Casey Member",
    ) as HTMLSelectElement;

    fireEvent.change(caseySelect, {
      target: { value: "admin" },
    });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Cannot demote the last owner",
      );
      expect(caseySelect.disabled).toBe(false);
    });

    fireEvent.change(caseySelect, {
      target: { value: "owner" },
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(updateMemberRoleMock).toHaveBeenCalledTimes(2);
    });
    expect(refreshMock).not.toHaveBeenCalled();

    resolveRetry({
      success: true,
      member: { ...member, role: "owner" },
    });
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
  });

  it("surfaces role-update errors without refreshing", async () => {
    updateMemberRoleMock.mockResolvedValue({
      success: false,
      error: "Cannot demote the last owner",
    });

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    fireEvent.change(screen.getByLabelText("Role for Casey Member"), {
      target: { value: "admin" },
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Cannot demote the last owner",
      );
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("surfaces remove errors, closes the dialog, and skips refresh", async () => {
    removeTeamMemberMock.mockResolvedValue({
      success: false,
      error: "You cannot remove this member",
    });

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Casey Member" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "You cannot remove this member",
      );
    });
    expect(
      screen.queryByRole("heading", { name: "Remove member?" }),
    ).toBeNull();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("shows Removing… while remove is in flight and ignores a second confirm", async () => {
    let resolveRemove: (value: Awaited<ReturnType<typeof removeTeamMember>>) => void =
      () => {};
    removeTeamMemberMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRemove = resolve;
        }),
    );

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Casey Member" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Removing…" }),
      ).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Removing…" }));
    expect(removeTeamMemberMock).toHaveBeenCalledTimes(1);

    resolveRemove({ success: true, member });
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Remove member?" }),
      ).toBeNull();
    });
  });

  it("clears a previous error when confirming remove", async () => {
    updateMemberRoleMock.mockResolvedValue({
      success: false,
      error: "Cannot demote the last owner",
    });
    let resolveRemove: (value: Awaited<ReturnType<typeof removeTeamMember>>) => void =
      () => {};
    removeTeamMemberMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRemove = resolve;
        }),
    );

    render(
      <TeamMembersTable
        organizationId="org_team"
        members={[owner, member]}
        callerRole="owner"
        currentUserId={owner.userId}
      />,
    );

    fireEvent.change(screen.getByLabelText("Role for Casey Member"), {
      target: { value: "admin" },
    });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Cannot demote the last owner",
      );
      expect(
        (
          screen.getByRole("button", {
            name: "Actions for Casey Member",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Casey Member" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(
      screen.getByText(
        "Casey Member (casey@example.com) will lose access to this team’s links.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Removing…" }),
      ).toBeTruthy();
    });
    expect(removeTeamMemberMock).toHaveBeenCalledTimes(1);
    // Dialog aria-hides the page; include hidden nodes so a skipped setError(null) still fails.
    expect(
      screen.queryByRole("alert", { hidden: true })?.textContent ?? null,
    ).toBeNull();

    resolveRemove({ success: true, member });
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });
});
