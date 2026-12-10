import os from "node:os";
import {
  playwrightHostPlatformOverride,
  redirectSandboxBrowsersPath,
} from "./playwright-host";

// Import this before `@playwright/test`. Playwright reads these variables
// when it loads, and a Cursor sandbox otherwise sends it to an empty cache
// and an Intel browser build.
const browsersPath = redirectSandboxBrowsersPath(
  process.env.PLAYWRIGHT_BROWSERS_PATH,
  os.userInfo().homedir,
  process.platform,
);
if (browsersPath) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath;
}

const hostPlatform = playwrightHostPlatformOverride({
  platform: process.platform,
  arch: process.arch,
  release: os.release(),
  cpuModels: os.cpus().map((cpu) => cpu.model),
  existingOverride: process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE,
});
if (hostPlatform) {
  process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE = hostPlatform;
}
