import { expect, test } from "@playwright/test";
import { signUp, uniqueEmail } from "./auth";

test("team page lists members and creates a copyable invite", async ({
  page,
}) => {
  const password = "password123";
  const email = uniqueEmail("team-ui");
  const teamName = `Ops ${Date.now().toString(36)}`;
  const inviteEmail = uniqueEmail("invite-ui");

  await signUp(page, {
    name: "Morgan",
    email,
    password,
  });

  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);

  await page.getByRole("button", { name: "Switch workspace" }).click();
  await page.getByRole("menuitem", { name: "Create team" }).click();
  const createDialog = page.getByRole("dialog");
  await createDialog.locator("#create-team-name").fill(teamName);
  await createDialog.getByRole("button", { name: "Create team" }).click();
  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toContainText(teamName);

  await page.getByRole("link", { name: "Team" }).click();
  await expect(page).toHaveURL(/\/app\/team/);
  await expect(page.getByRole("heading", { name: teamName })).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: email }),
  ).toBeVisible();
  await expect(page.getByText("You", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Invite member" }).click();
  const inviteDialog = page.getByRole("dialog");
  await inviteDialog.locator("#invite-email").fill(inviteEmail);
  await inviteDialog.getByRole("button", { name: "Create invite" }).click();
  await expect(
    inviteDialog.getByRole("heading", { name: "Invite created" }),
  ).toBeVisible();

  const inviteLink = inviteDialog.locator("#invite-link");
  await expect(inviteLink).toHaveValue(/\/invite\//);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await inviteDialog.getByRole("button", { name: "Copy invite link" }).click();
  await expect(
    inviteDialog.getByRole("button", { name: "Copied" }),
  ).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/\/invite\//);
  await inviteDialog.getByRole("button", { name: "Done" }).click();

  await expect(page.getByText(inviteEmail)).toBeVisible();
  await expect(page.getByText(/expires/)).toBeVisible();
});

test("personal workspace cannot open the team page", async ({ page }) => {
  const password = "password123";
  const email = uniqueEmail("personal-team");

  await signUp(page, {
    name: "Pat",
    email,
    password,
  });

  await page.goto("/app/team");
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
});
