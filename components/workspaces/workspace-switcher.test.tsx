/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTeam, switchWorkspace } from "@/lib/workspaces";
import { WorkspaceSwitcher } from "./workspace-switcher";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/lib/workspaces", () => ({
  createTeam: vi.fn(),
  switchWorkspace: vi.fn(),
}));

const createTeamMock = vi.mocked(createTeam);
const switchWorkspaceMock = vi.mocked(switchWorkspace);

function openCreateTeamDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Create team" }));
}

const personal = {
  id: "org_personal",
  name: "Ada's workspace",
  slug: "ada-s-workspace",
  isPersonal: true,
  role: "owner",
};

const team = {
  id: "org_team",
  name: "Launch Crew",
  slug: "launch-crew",
  isPersonal: false,
  role: "owner",
};

describe("WorkspaceSwitcher", () => {
  beforeEach(() => {
    createTeamMock.mockReset();
    switchWorkspaceMock.mockReset();
    refreshMock.mockReset();
  });

  it("shows the active workspace name", () => {
    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={team.id}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Switch workspace" }).textContent,
    ).toContain("Launch Crew");
  });

  it("renders nothing when there are no workspaces", () => {
    const { container } = render(
      <WorkspaceSwitcher workspaces={[]} activeWorkspaceId="missing" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("marks only the active workspace and labels personal ones", () => {
    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={team.id}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));

    const activeItem = screen.getByRole("menuitem", { name: /Launch Crew/ });
    const personalItem = screen.getByRole("menuitem", {
      name: /Ada's workspace/,
    });
    expect(activeItem.querySelector("svg")).toBeTruthy();
    expect(personalItem.querySelector("svg")).toBeNull();
    expect(personalItem.textContent).toContain("Personal");
    expect(activeItem.textContent).not.toContain("Personal");
  });

  it("switches to another workspace and refreshes", async () => {
    switchWorkspaceMock.mockResolvedValue({
      success: true,
      workspace: personal,
    });

    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={team.id}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Ada's workspace/ }));

    await waitFor(() => {
      expect(switchWorkspaceMock).toHaveBeenCalledWith({
        organizationId: personal.id,
      });
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("does not switch when the active workspace is selected again", async () => {
    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={personal.id}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Ada's workspace/ }));

    expect(switchWorkspaceMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("ignores a second switch while the first is still pending", async () => {
    let resolveSwitch: (value: {
      success: true;
      workspace: typeof team;
    }) => void = () => {};
    switchWorkspaceMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSwitch = resolve;
        }),
    );

    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={personal.id}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Launch Crew/ }));

    await waitFor(() => {
      expect(switchWorkspaceMock).toHaveBeenCalledTimes(1);
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Switch workspace",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Trigger stays disabled during the in-flight switch; clicking it must not
    // open the menu or start another switchWorkspace call.
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    expect(screen.queryByRole("menuitem", { name: /Launch Crew/ })).toBeNull();
    expect(switchWorkspaceMock).toHaveBeenCalledTimes(1);

    resolveSwitch({ success: true, workspace: team });
    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
  });

  it("surfaces switch errors without refreshing, then clears them on retry", async () => {
    switchWorkspaceMock
      .mockResolvedValueOnce({
        success: false,
        error: "Organization not found",
      })
      .mockResolvedValueOnce({
        success: true,
        workspace: team,
      });

    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={personal.id}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Launch Crew/ }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Organization not found",
      );
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Switch workspace",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(refreshMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Launch Crew/ }));

    await waitFor(() => {
      expect(switchWorkspaceMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("clears switch errors before opening create-team", async () => {
    switchWorkspaceMock.mockResolvedValue({
      success: false,
      error: "Organization not found",
    });

    render(
      <WorkspaceSwitcher
        workspaces={[personal, team]}
        activeWorkspaceId={personal.id}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Launch Crew/ }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Organization not found",
      );
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Switch workspace",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Create team" }));    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeTruthy();
    });
    expect(screen.queryByText("Organization not found")).toBeNull();
  });

  it("creates a team and refreshes into the new active workspace", async () => {
    createTeamMock.mockResolvedValue({
      success: true,
      workspace: {
        id: "org_new",
        name: "New Team",
        slug: "new-team",
        isPersonal: false,
        role: "owner",
      },
    });

    render(
      <WorkspaceSwitcher
        workspaces={[personal]}
        activeWorkspaceId={personal.id}
      />,
    );

    openCreateTeamDialog();

    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "  New Team  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() => {
      expect(createTeamMock).toHaveBeenCalledWith({ name: "  New Team  " });
    });
    expect(switchWorkspaceMock).not.toHaveBeenCalled();
    expect(refreshMock).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("shows create errors and does not refresh", async () => {
    createTeamMock.mockResolvedValue({
      success: false,
      error: "Team name is required",
    });

    render(
      <WorkspaceSwitcher
        workspaces={[personal]}
        activeWorkspaceId={personal.id}
      />,
    );

    openCreateTeamDialog();

    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() => {
      expect(screen.getByTestId("create-team-error-state").textContent).toBe(
        "Team name is required",
      );
    });
    expect(switchWorkspaceMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
