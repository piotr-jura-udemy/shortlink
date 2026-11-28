import { describe, expect, it } from "vitest";
import {
  defaultPlaywrightBrowsersDir,
  macPlaywrightHostPlatform,
  playwrightHostPlatformOverride,
  redirectSandboxBrowsersPath,
} from "./playwright-host";

describe("redirectSandboxBrowsersPath", () => {
  const home = "/Users/ada";

  it("points the Cursor sandbox cache at the one user-level Chromium install", () => {
    expect(
      redirectSandboxBrowsersPath(
        "/var/folders/x/T/cursor-sandbox-cache/abc/playwright",
        home,
        "darwin",
      ),
    ).toBe("/Users/ada/Library/Caches/ms-playwright");
  });

  it("leaves an explicit browsers path alone", () => {
    expect(
      redirectSandboxBrowsersPath("/opt/playwright", home, "darwin"),
    ).toBeUndefined();
  });

  it("leaves the default cache alone when the variable is unset", () => {
    expect(redirectSandboxBrowsersPath(undefined, home, "linux")).toBeUndefined();
  });
});

describe("playwrightHostPlatformOverride", () => {
  it("uses the arm64 label when the sandbox hides Apple CPUs", () => {
    expect(
      playwrightHostPlatformOverride({
        platform: "darwin",
        arch: "arm64",
        release: "27.0.0",
        cpuModels: [],
      }),
    ).toBe("mac26-arm64");
  });

  it("does nothing when Playwright can see the Apple CPU", () => {
    expect(
      playwrightHostPlatformOverride({
        platform: "darwin",
        arch: "arm64",
        release: "27.0.0",
        cpuModels: ["Apple M4"],
      }),
    ).toBeUndefined();
  });

  it("does nothing on Linux CI", () => {
    expect(
      playwrightHostPlatformOverride({
        platform: "linux",
        arch: "x64",
        release: "6.8.0",
        cpuModels: [],
      }),
    ).toBeUndefined();
  });
});

describe("macPlaywrightHostPlatform", () => {
  it("maps the Darwin major version the way Playwright does", () => {
    expect(macPlaywrightHostPlatform("24.0.0")).toBe("mac15-arm64");
    expect(macPlaywrightHostPlatform("27.0.0")).toBe("mac26-arm64");
  });
});

describe("defaultPlaywrightBrowsersDir", () => {
  it("uses the Linux cache directory", () => {
    expect(defaultPlaywrightBrowsersDir("/home/runner", "linux")).toBe(
      "/home/runner/.cache/ms-playwright",
    );
  });
});
