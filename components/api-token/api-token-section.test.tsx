/**
 * @vitest-environment jsdom
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateApiToken,
  regenerateApiToken,
  revokeApiToken,
} from "@/lib/api-token-actions";
import {
  ApiTokenSection,
  resetRevealedAfterCopyFlash,
  resolveCopyToken,
} from "./api-token-section";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/lib/api-token-actions", () => ({
  generateApiToken: vi.fn(),
  regenerateApiToken: vi.fn(),
  revokeApiToken: vi.fn(),
}));

const generateMock = vi.mocked(generateApiToken);
const regenerateMock = vi.mocked(regenerateApiToken);
const revokeMock = vi.mocked(revokeApiToken);

function expectEnabled(name: string) {
  expect(
    (screen.getByRole("button", { name }) as HTMLButtonElement).disabled,
  ).toBe(false);
}

const activeMeta = {
  organizationId: "org_team",
  tokenPrefix: "slk_abcd",
  createdBy: "user_owner",
  createdAt: "2026-01-15T12:00:00.000Z",
  lastUsedAt: null as string | null,
};

const usedMeta = {
  ...activeMeta,
  lastUsedAt: "2026-02-01T08:30:00.000Z",
};

describe("ApiTokenSection", () => {
  beforeEach(() => {
    generateMock.mockReset();
    regenerateMock.mockReset();
    revokeMock.mockReset();
    refreshMock.mockReset();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("shows empty status and Generate for managers when no token", () => {
    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );
    expect(screen.getByText("No API token for this workspace.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Generate token" })).toBeTruthy();
  });

  it("formats created and last-used dates for members without actions", () => {
    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="member"
        initialMeta={usedMeta}
      />,
    );
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByText(/slk_abcd/)).toBeTruthy();
    expect(screen.getByText("Jan 15, 2026")).toBeTruthy();
    expect(screen.getByText("Feb 1, 2026")).toBeTruthy();
    expect(screen.queryByText("Never")).toBeNull();
    expect(screen.queryByRole("button", { name: "Generate token" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Regenerate" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
  });

  it("generates a token, updates status, and shows plaintext with copy", async () => {
    generateMock.mockResolvedValue({
      success: true,
      token: "slk_plaintext-secret-value",
      meta: activeMeta,
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="admin"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));

    await waitFor(() => {
      expect(generateMock).toHaveBeenCalledWith({ organizationId: "org_team" });
    });
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByText(/slk_abcd/)).toBeTruthy();
    expect(screen.getByText("Jan 15, 2026")).toBeTruthy();
    expect(screen.getByText("Never")).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
        .value,
    ).toBe("slk_plaintext-secret-value");
    expect(screen.getByRole("button", { name: "Copy API token" })).toBeTruthy();
    expectEnabled("Regenerate");
    expect(refreshMock).toHaveBeenCalled();

    const copyButton = screen.getByRole("button", {
      name: "Copy API token",
    }) as HTMLButtonElement;
    expect(copyButton.getAttribute("aria-label")).toBe("Copy API token");
    fireEvent.click(copyButton);
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "slk_plaintext-secret-value",
      );
    });
    const copiedButton = screen.getByRole("button", {
      name: "Copied",
    }) as HTMLButtonElement;
    expect(copiedButton.getAttribute("aria-label")).toBe("Copied");
  });

  it("does not show confirm dialogs until an action is chosen", () => {
    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Regenerate API token?" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Revoke API token?" }),
    ).toBeNull();
  });

  it("clears a prior error when opening the regenerate confirm", async () => {
    generateMock.mockResolvedValue({
      success: false,
      error: "disk full",
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("disk full");
    });

    generateMock.mockResolvedValue({
      success: true,
      token: "slk_after-meta",
      meta: activeMeta,
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByText("Active")).toBeTruthy();
    });

    regenerateMock.mockResolvedValue({
      success: false,
      error: "No API token exists; generate one first",
    });
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert", { hidden: true }).textContent).toContain(
        "No API token exists; generate one first",
      );
    });

    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(screen.getByRole("alert", { hidden: true }).textContent).toContain(
      "No API token exists; generate one first",
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("keeps the regenerate dialog open after choosing Regenerate", () => {
    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", { name: "Regenerate API token?" }),
    ).toBeTruthy();
  });

  it("clears a stale error after a successful regenerate retry", async () => {
    regenerateMock
      .mockResolvedValueOnce({
        success: false,
        error: "temporary failure",
      })
      .mockResolvedValueOnce({
        success: true,
        token: "slk_recovered",
        meta: activeMeta,
      });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert", { hidden: true }).textContent).toContain(
        "temporary failure",
      );
    });

    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    await waitFor(() => {
      expect(
        (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
          .value,
      ).toBe("slk_recovered");
    });
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();
  });

  it("resetRevealedAfterCopyFlash keeps the token and clears copied", () => {
    expect(
      resetRevealedAfterCopyFlash({ token: "slk_x", copied: true }),
    ).toEqual({ token: "slk_x", copied: false });
  });

  it("resolveCopyToken returns null when nothing is revealed", () => {
    expect(resolveCopyToken(null)).toBeNull();
  });

  it("resolveCopyToken returns null for blank plaintext", () => {
    expect(resolveCopyToken({ token: "", copied: false })).toBeNull();
  });

  it("resolveCopyToken returns the plaintext when set", () => {
    expect(resolveCopyToken({ token: "slk_copy-me", copied: false })).toBe(
      "slk_copy-me",
    );
  });

  it("resets the Copied label after the timeout", async () => {
    const timeoutSpy = vi.spyOn(window, "setTimeout");
    generateMock.mockResolvedValue({
      success: true,
      token: "slk_copy-timeout",
      meta: activeMeta,
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "API token" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Copy API token" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    });

    const resetCall = timeoutSpy.mock.calls.find(
      (call) => call[1] === 1500 && typeof call[0] === "function",
    );
    expect(resetCall).toBeTruthy();
    act(() => {
      (resetCall![0] as () => void)();
    });
    expect(screen.getByRole("button", { name: "Copy API token" })).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
        .value,
    ).toBe("slk_copy-timeout");
    timeoutSpy.mockRestore();
  });

  it("does not write to the clipboard when copyable plaintext is blank", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    generateMock.mockResolvedValue({
      success: true,
      token: "",
      meta: activeMeta,
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Copy API token" }),
      ).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Copy API token" }));

    expect(writeText).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Copied" })).toBeNull();
  });

  it("surfaces clipboard failures", async () => {
    generateMock.mockResolvedValue({
      success: true,
      token: "slk_clipboard-fail",
      meta: activeMeta,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error("denied")),
      },
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "API token" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy API token" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Could not copy the API token",
      );
    });
  });

  it("confirms regenerate, shows Regenerating…, then new plaintext", async () => {
    let resolveRegenerate: (
      value: Awaited<ReturnType<typeof regenerateApiToken>>,
    ) => void = () => undefined;
    regenerateMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRegenerate = resolve;
        }),
    );

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    const regenerateDialog = screen.getByRole("alertdialog");
    expect(
      within(regenerateDialog).getByRole("heading", {
        name: "Regenerate API token?",
      }),
    ).toBeTruthy();
    expect(regenerateMock).not.toHaveBeenCalled();

    fireEvent.click(
      within(regenerateDialog).getByRole("button", { name: "Regenerate" }),
    );
    await waitFor(() => {
      expect(
        within(regenerateDialog).getByRole("button", { name: "Regenerating…" }),
      ).toBeTruthy();
    });
    fireEvent.click(
      within(regenerateDialog).getByRole("button", { name: "Regenerating…" }),
    );
    expect(regenerateMock).toHaveBeenCalledTimes(1);

    resolveRegenerate({
      success: true,
      token: "slk_rotated-secret",
      meta: { ...activeMeta, tokenPrefix: "slk_rota" },
    });
    await waitFor(() => {
      expect(regenerateMock).toHaveBeenCalledWith({
        organizationId: "org_team",
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(
      (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
        .value,
    ).toBe("slk_rotated-secret");
    expect(screen.getByText(/slk_rota/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy API token" })).toBeTruthy();
    expectEnabled("Regenerate");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("clears Copied when regenerating after a copy", async () => {
    regenerateMock.mockResolvedValue({
      success: true,
      token: "slk_after-copy",
      meta: { ...activeMeta, tokenPrefix: "slk_aftr" },
    });
    generateMock.mockResolvedValue({
      success: true,
      token: "slk_before-copy",
      meta: activeMeta,
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "API token" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy API token" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    await waitFor(() => {
      expect(
        (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
          .value,
      ).toBe("slk_after-copy");
    });
    expect(screen.getByRole("button", { name: "Copy API token" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copied" })).toBeNull();
  });

  it("confirms revoke, shows Revoking…, and clears plaintext", async () => {
    let resolveRevoke: (
      value: Awaited<ReturnType<typeof revokeApiToken>>,
    ) => void = () => undefined;
    revokeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRevoke = resolve;
        }),
    );

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    const revokeDialog = screen.getByRole("alertdialog");
    expect(
      within(revokeDialog).getByRole("heading", { name: "Revoke API token?" }),
    ).toBeTruthy();

    fireEvent.click(within(revokeDialog).getByRole("button", { name: "Revoke" }));
    await waitFor(() => {
      expect(
        within(revokeDialog).getByRole("button", { name: "Revoking…" }),
      ).toBeTruthy();
    });
    fireEvent.click(
      within(revokeDialog).getByRole("button", { name: "Revoking…" }),
    );
    expect(revokeMock).toHaveBeenCalledTimes(1);

    resolveRevoke({ success: true });
    await waitFor(() => {
      expect(revokeMock).toHaveBeenCalledWith({ organizationId: "org_team" });
    });
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(screen.getByText("No API token for this workspace.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "API token" })).toBeNull();
    expectEnabled("Generate token");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("surfaces generate errors and clears them on retry", async () => {
    generateMock
      .mockResolvedValueOnce({
        success: false,
        error: "You do not have permission to manage API tokens",
      })
      .mockResolvedValueOnce({
        success: true,
        token: "slk_retry-ok",
        meta: activeMeta,
      });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "You do not have permission to manage API tokens",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(
        (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
          .value,
      ).toBe("slk_retry-ok");
    });
  });

  it("clears a prior regenerate error when retrying confirm", async () => {
    let resolveSecond: (
      value: Awaited<ReturnType<typeof regenerateApiToken>>,
    ) => void = () => undefined;
    regenerateMock
      .mockResolvedValueOnce({
        success: false,
        error: "No API token exists; generate one first",
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Regenerate" }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("alert", { hidden: true }).textContent,
      ).toContain("No API token exists; generate one first");
    });

    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();

    act(() => {
      resolveSecond({
        success: true,
        token: "slk_after-retry",
        meta: activeMeta,
      });
    });
    await waitFor(() => {
      expect(
        (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
          .value,
      ).toBe("slk_after-retry");
    });
  });

  it("clears a prior error when confirming revoke", async () => {
    let resolveRevoke: (
      value: Awaited<ReturnType<typeof revokeApiToken>>,
    ) => void = () => undefined;
    regenerateMock.mockResolvedValue({
      success: false,
      error: "No API token exists; generate one first",
    });
    revokeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRevoke = resolve;
        }),
    );

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("alert", { hidden: true }).textContent,
      ).toContain("No API token exists; generate one first");
    });

    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Revoke",
      }),
    );
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();

    act(() => {
      resolveRevoke({ success: true });
    });
    await waitFor(() => {
      expect(screen.getByText("No API token for this workspace.")).toBeTruthy();
    });
  });

  it("removes plaintext after revoke when a secret was shown", async () => {
    generateMock.mockResolvedValue({
      success: true,
      token: "slk_will-revoke",
      meta: activeMeta,
    });
    revokeMock.mockResolvedValue({ success: true });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(
        (screen.getByRole("textbox", { name: "API token" }) as HTMLInputElement)
          .value,
      ).toBe("slk_will-revoke");
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy API token" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Revoke",
      }),
    );
    await waitFor(() => {
      expect(screen.getByText("No API token for this workspace.")).toBeTruthy();
    });
    expect(screen.queryByRole("textbox", { name: "API token" })).toBeNull();
    expect(screen.queryByText("Copy now — shown once")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copied" })).toBeNull();
  });

  it("surfaces regenerate and revoke errors without refreshing", async () => {
    regenerateMock.mockResolvedValue({
      success: false,
      error: "No API token exists; generate one first",
    });
    revokeMock.mockResolvedValue({
      success: false,
      error: "You do not have permission to manage API tokens",
    });

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={activeMeta}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Regenerate",
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("alert", { hidden: true }).textContent,
      ).toContain("No API token exists; generate one first");
    });
    expect(refreshMock).not.toHaveBeenCalled();
    expect(screen.getByText("Active")).toBeTruthy();

    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Revoke",
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("alert", { hidden: true }).textContent,
      ).toContain("You do not have permission to manage API tokens");
    });
    expect(screen.getByText("Active")).toBeTruthy();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("ignores a second generate click while pending", async () => {
    let resolveGenerate: (
      value: Awaited<ReturnType<typeof generateApiToken>>,
    ) => void = () => undefined;
    generateMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveGenerate = resolve;
        }),
    );

    render(
      <ApiTokenSection
        organizationId="org_team"
        callerRole="owner"
        initialMeta={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate token" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Generating…" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Generating…" }));
    expect(generateMock).toHaveBeenCalledTimes(1);

    resolveGenerate({
      success: true,
      token: "slk_once",
      meta: activeMeta,
    });
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "API token" })).toBeTruthy();
    });
    expectEnabled("Regenerate");
  });
});
