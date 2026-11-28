import path from "node:path";

const SANDBOX_BROWSER_CACHE = "cursor-sandbox-cache";

/**
 * Playwright's macOS version label. Matches hostPlatform.ts in playwright-core:
 * the browser folder is chosen from the `-arm64` suffix, not the mac number.
 */
export function macPlaywrightHostPlatform(release: string): string {
  const major = Number.parseInt(release.split(".")[0] ?? "", 10);
  let macVersion: number;
  if (major < 18) macVersion = 10.13;
  else if (major === 18) macVersion = 10.14;
  else if (major === 19) macVersion = 10.15;
  else if (major < 25) macVersion = 11 + (major - 20);
  else macVersion = Math.min(major + 1, 26);

  return macVersion >= 11 ? `mac${macVersion}-arm64` : `mac${macVersion}`;
}

export function defaultPlaywrightBrowsersDir(
  home: string,
  platform: NodeJS.Platform,
): string {
  if (platform === "darwin") {
    return path.join(home, "Library", "Caches", "ms-playwright");
  }
  if (platform === "win32") {
    return path.join(home, "AppData", "Local", "ms-playwright");
  }
  return path.join(home, ".cache", "ms-playwright");
}

/**
 * Cursor sandboxes set PLAYWRIGHT_BROWSERS_PATH to a fresh temp directory.
 * Return the user cache so the Chromium already installed there is reused.
 * Any other value, including unset, is left alone.
 */
export function redirectSandboxBrowsersPath(
  browsersPath: string | undefined,
  home: string,
  platform: NodeJS.Platform,
): string | undefined {
  if (!browsersPath || browsersPath === "0") return undefined;
  if (!browsersPath.includes(SANDBOX_BROWSER_CACHE)) return undefined;
  return defaultPlaywrightBrowsersDir(home, platform);
}

/**
 * Sandboxes report no CPUs, so Playwright assumes an Intel Mac and looks for
 * chrome-mac-x64. Native arm64 should keep using the Apple build already
 * installed. Returns undefined when Playwright can see the machine itself.
 */
export function playwrightHostPlatformOverride(input: {
  platform: NodeJS.Platform;
  arch: string;
  release: string;
  cpuModels: string[];
  existingOverride?: string;
}): string | undefined {
  if (input.existingOverride) return undefined;
  const appleSiliconHidden =
    input.platform === "darwin" &&
    input.arch === "arm64" &&
    !input.cpuModels.some((model) => model.includes("Apple"));
  if (!appleSiliconHidden) return undefined;
  return macPlaywrightHostPlatform(input.release);
}
