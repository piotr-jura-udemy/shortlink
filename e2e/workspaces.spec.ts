import { expect, test } from "@playwright/test";
import { signUp, uniqueEmail } from "./auth";

test("create team and switch workspaces scopes the links list", async ({
  page,
}) => {
  const password = "password123";
  const email = uniqueEmail("workspace");
  const teamName = `Crew ${Date.now().toString(36)}`;
  const teamSlug = `team-${Date.now().toString(36)}`;
  const personalSlug = `personal-${Date.now().toString(36)}`;

  await signUp(page, {
    name: "Casey",
    email,
    password,
  });

  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toContainText("Casey's workspace");

  await page.getByRole("button", { name: "Switch workspace" }).click();
  await page.getByRole("menuitem", { name: "Create team" }).click();

  const createDialog = page.getByRole("dialog");
  await createDialog.locator("#create-team-name").fill(teamName);
  await createDialog.getByRole("button", { name: "Create team" }).click();

  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toContainText(teamName);

  await page.getByRole("button", { name: "Create link", exact: true }).click();
  const linkDialog = page.getByRole("dialog");
  await linkDialog.locator("#create-url").fill("https://example.com/team");
  await linkDialog.locator("#create-slug").fill(teamSlug);
  await linkDialog.getByRole("button", { name: "Create link" }).click();
  await expect(
    linkDialog.getByRole("heading", { name: "Link created" }),
  ).toBeVisible();
  await linkDialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("link", { name: `/${teamSlug}` })).toBeVisible();

  await page.getByRole("button", { name: "Switch workspace" }).click();
  await page.getByRole("menuitem", { name: /Casey's workspace/ }).click();
  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toContainText("Casey's workspace");
  await expect(page.getByRole("link", { name: `/${teamSlug}` })).toHaveCount(
    0,
  );

  await page.getByRole("button", { name: "Create link", exact: true }).click();
  const personalDialog = page.getByRole("dialog");
  await personalDialog
    .locator("#create-url")
    .fill("https://example.com/personal");
  await personalDialog.locator("#create-slug").fill(personalSlug);
  await personalDialog.getByRole("button", { name: "Create link" }).click();
  await expect(
    personalDialog.getByRole("heading", { name: "Link created" }),
  ).toBeVisible();
  await personalDialog.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("link", { name: `/${personalSlug}` }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Switch workspace" }).click();
  await page.getByRole("menuitem", { name: new RegExp(teamName) }).click();
  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toContainText(teamName);
  await expect(page.getByRole("link", { name: `/${teamSlug}` })).toBeVisible();
  await expect(
    page.getByRole("link", { name: `/${personalSlug}` }),
  ).toHaveCount(0);
});
