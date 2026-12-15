/**
 * Vercel build entrypoint (`vercel.json` -> `npm run build:vercel`).
 *
 * Applies pending Drizzle migrations against Turso before running `next build`
 * so schema updates land before traffic shifts and failed migrations abort the
 * deployment.
 */
import { execFileSync } from "node:child_process";
import { resolveVercelBuildPlan } from "../lib/db-config";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

function runNpm(args: string[]): void {
  execFileSync(npmCmd, args, { stdio: "inherit", env: process.env });
}

const plan = resolveVercelBuildPlan(process.env);

if (plan.action === "migrate-and-build") {
  console.log("==> Running Drizzle migrations before build...");
  runNpm(["run", "db:migrate"]);
} else {
  console.log(`==> Skipping remote migrations (${plan.reason}).`);
}

console.log("==> Running Next.js build...");
runNpm(["run", "build"]);
