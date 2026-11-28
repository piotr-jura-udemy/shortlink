import { spawnSync } from "node:child_process";
import fs from "node:fs";
import "../lib/playwright-env";
import { chromium } from "@playwright/test";

const executable = chromium.executablePath();
if (fs.existsSync(executable)) {
  process.exit(0);
}

console.log(
  `Installing Playwright Chromium once at ${process.env.PLAYWRIGHT_BROWSERS_PATH ?? "the default cache"}.`,
);
const result = spawnSync("npx", ["playwright", "install", "chromium"], {
  stdio: "inherit",
  env: process.env,
});
process.exit(result.status ?? 1);
