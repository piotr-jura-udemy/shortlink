import { expect, test } from "@playwright/test";
import { signUp, uniqueEmail } from "./auth";

test("owner can generate, copy, regenerate, and revoke an API token", async ({
  page,
}) => {
  const password = "password123";
  const email = uniqueEmail("api-token");

  await signUp(page, {
    name: "Token Owner",
    email,
    password,
  });

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/app\/settings/);
  await expect(
    page.getByRole("heading", { name: "API token" }),
  ).toBeVisible();
  await expect(page.getByText("No API token for this workspace.")).toBeVisible();

  await page.getByRole("button", { name: "Generate token" }).click();
  const tokenInput = page.getByRole("textbox", { name: "API token" });
  await expect(tokenInput).toHaveValue(/^slk_/);
  const firstToken = await tokenInput.inputValue();

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy API token" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(firstToken);

  await expect(page.getByText("Active")).toBeVisible();
  await expect(page.getByText(/slk_/)).toBeVisible();
  await expect(page.getByText("Never")).toBeVisible();

  await page.getByRole("button", { name: "Regenerate" }).click();
  const regenerateDialog = page.getByRole("alertdialog");
  await expect(
    regenerateDialog.getByRole("heading", { name: "Regenerate API token?" }),
  ).toBeVisible();
  await regenerateDialog.getByRole("button", { name: "Regenerate" }).click();

  await expect(tokenInput).toHaveValue(/^slk_/);
  const secondToken = await tokenInput.inputValue();
  expect(secondToken).not.toBe(firstToken);

  await page.getByRole("button", { name: "Revoke" }).click();
  const revokeDialog = page.getByRole("alertdialog");
  await expect(
    revokeDialog.getByRole("heading", { name: "Revoke API token?" }),
  ).toBeVisible();
  await revokeDialog.getByRole("button", { name: "Revoke" }).click();

  await expect(page.getByText("No API token for this workspace.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "API token" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Generate token" }),
  ).toBeVisible();
});

test("settings is available for a personal workspace", async ({ page }) => {
  const password = "password123";
  const email = uniqueEmail("personal-settings");

  await signUp(page, {
    name: "Pat",
    email,
    password,
  });

  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/app\/settings/);
  await expect(
    page.getByRole("heading", { name: "API token" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
});
