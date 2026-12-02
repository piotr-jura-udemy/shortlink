/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTeam } from "@/lib/workspaces";
import { CreateTeamDialog } from "./create-team-dialog";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/lib/workspaces", () => ({
  createTeam: vi.fn(),
}));

const createTeamMock = vi.mocked(createTeam);

function Harness({
  onOpenChange = () => {},
}: {
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <CreateTeamDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange(next);
      }}
    />
  );
}

describe("CreateTeamDialog", () => {
  beforeEach(() => {
    createTeamMock.mockReset();
    refreshMock.mockReset();
  });

  it("starts with an empty team name", () => {
    render(<Harness />);
    expect(
      (screen.getByLabelText("Team name") as HTMLInputElement).value,
    ).toBe("");
  });

  it("shows Creating… while the create request is in flight", async () => {
    let resolveCreate: (value: Awaited<ReturnType<typeof createTeam>>) => void =
      () => {};
    createTeamMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "Launch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Creating…" })).toBeTruthy();
    });

    // Form submit while pending must not start another createTeam call.
    fireEvent.submit(screen.getByLabelText("Team name").closest("form")!);
    expect(createTeamMock).toHaveBeenCalledTimes(1);

    resolveCreate({
      success: true,
      workspace: {
        id: "org_new",
        name: "Launch",
        slug: "launch",
        isPersonal: false,
        role: "owner",
      },
    });

    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });
  });

  it("clears pending when the dialog closes mid-request", async () => {
    createTeamMock.mockImplementation(() => new Promise(() => {}));

    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen
          </button>
          <CreateTeamDialog open={open} onOpenChange={setOpen} />
        </>
      );
    }

    render(<Controlled />);
    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "Launch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Creating…" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(
      (
        screen.getByRole("button", {
          name: "Create team",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("clears a previous error synchronously when submitting again", async () => {
    createTeamMock
      .mockResolvedValueOnce({
        success: false,
        error: "Team name is required",
      })
      .mockImplementationOnce(
        () =>
          new Promise(() => {
            /* leave pending so the cleared error stays observable */
          }),
      );

    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "Launch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() => {
      expect(screen.getByTestId("create-team-error-state").textContent).toBe(
        "Team name is required",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(screen.getByTestId("create-team-error-state").textContent).toBe("");
  });

  it("resets the name after a successful create when reopened", async () => {
    createTeamMock.mockResolvedValue({
      success: true,
      workspace: {
        id: "org_new",
        name: "Launch",
        slug: "launch",
        isPersonal: false,
        role: "owner",
      },
    });

    const onOpenChange = vi.fn();
    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen
          </button>
          <CreateTeamDialog
            open={open}
            onOpenChange={(next) => {
              setOpen(next);
              onOpenChange(next);
            }}
          />
        </>
      );
    }

    render(<Controlled />);
    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "Launch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(
      (screen.getByLabelText("Team name") as HTMLInputElement).value,
    ).toBe("");
  });

  it("clears name and error when the dialog closes", async () => {
    createTeamMock.mockResolvedValue({
      success: false,
      error: "Team name is required",
    });

    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen
          </button>
          <CreateTeamDialog open={open} onOpenChange={setOpen} />
        </>
      );
    }

    render(<Controlled />);
    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "Launch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    await waitFor(() => {
      expect(screen.getByTestId("create-team-error-state").textContent).toBe(
        "Team name is required",
      );
    });
    expect(screen.getByTestId("create-team-name-state").textContent).toBe(
      "Launch",
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    expect(screen.getByTestId("create-team-name-state").textContent).toBe("");
    expect(screen.getByTestId("create-team-error-state").textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(
      (screen.getByLabelText("Team name") as HTMLInputElement).value,
    ).toBe("");
  });

  it("prevents the default form submit", async () => {
    createTeamMock.mockResolvedValue({
      success: false,
      error: "Team name is required",
    });
    render(<Harness />);
    const form = screen.getByLabelText("Team name").closest("form");
    expect(form).toBeTruthy();

    const event = new Event("submit", { bubbles: true, cancelable: true });
    form!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(createTeamMock).toHaveBeenCalled();
    });
  });
});
