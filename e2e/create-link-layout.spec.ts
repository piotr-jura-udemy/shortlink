import { expect, test } from "@playwright/test";
import { signUp, uniqueEmail } from "./auth";

test("a long created short URL stays inside the dialog", async ({ page }) => {
  // Long enough that the unwrapped URL plus copy and QR actions exceed the
  // dialog content box. The success row must shrink instead of pushing the
  // footer and actions past the card (issue #29).
  const slug = "another-google-link-extra";

  await signUp(page, {
    name: "Team Member",
    email: uniqueEmail("member"),
    password: "password123",
  });

  await page.getByRole("button", { name: "Create link", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#create-url").fill("https://www.google.com");
  await dialog.locator("#create-slug").fill(slug);
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(
    dialog.getByRole("heading", { name: "Link created" }),
  ).toBeVisible();

  const dialogBox = await dialog.boundingBox();
  const footerBox = await dialog
    .locator("[data-slot=dialog-footer]")
    .boundingBox();
  const copyBox = await dialog
    .getByRole("button", { name: "Copy short link" })
    .boundingBox();
  const qrBox = await dialog
    .getByRole("button", { name: "Show QR code" })
    .boundingBox();

  expect(dialogBox).not.toBeNull();
  expect(footerBox).not.toBeNull();
  expect(copyBox).not.toBeNull();
  expect(qrBox).not.toBeNull();

  const left = dialogBox!.x - 1;
  const right = dialogBox!.x + dialogBox!.width + 1;
  for (const box of [footerBox!, copyBox!, qrBox!]) {
    expect(box.x).toBeGreaterThanOrEqual(left);
    expect(box.x + box.width).toBeLessThanOrEqual(right);
  }

  await expect(dialog.getByText(slug, { exact: false })).toBeVisible();
});
