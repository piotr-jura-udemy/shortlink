import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";
import { signUp, uniqueEmail } from "./auth";

const e2eDbPath = path.join(process.cwd(), "e2e.sqlite.db");

async function insertPendingInvite(input: {
  organizationId: string;
  inviterId: string;
  email: string;
  token: string;
}) {
  const client = createClient({ url: `file:${e2eDbPath}` });
  const now = Date.now();
  await client.execute({
    sql: `INSERT INTO invitation (
      id, organization_id, email, role, status, expires_at, created_at, inviter_id
    ) VALUES (?, ?, ?, 'member', 'pending', ?, ?, ?)`,
    args: [
      input.token,
      input.organizationId,
      input.email.toLowerCase(),
      now + 7 * 24 * 60 * 60 * 1000,
      now,
      input.inviterId,
    ],
  });
  client.close();
}

async function loadTeamAndOwner(ownerEmail: string) {
  const client = createClient({ url: `file:${e2eDbPath}` });
  const users = await client.execute({
    sql: "SELECT id FROM user WHERE email = ?",
    args: [ownerEmail.toLowerCase()],
  });
  const ownerId = String(users.rows[0]?.id);
  const orgs = await client.execute({
    sql: `SELECT organization.id AS id, organization.name AS name
          FROM organization
          INNER JOIN member ON member.organization_id = organization.id
          WHERE member.user_id = ? AND organization.is_personal = 0
          LIMIT 1`,
    args: [ownerId],
  });
  client.close();
  return {
    ownerId,
    organizationId: String(orgs.rows[0]?.id),
    teamName: String(orgs.rows[0]?.name),
  };
}

test("invitee can accept a copyable invite link and land on the team", async ({
  page,
  browser,
}) => {
  const password = "password123";
  const ownerEmail = uniqueEmail("invite-owner");
  const inviteeEmail = uniqueEmail("invitee");
  const teamName = `Invite Crew ${Date.now().toString(36)}`;
  const token = nanoid();

  await signUp(page, {
    name: "Owner",
    email: ownerEmail,
    password,
  });

  await page.getByRole("button", { name: "Switch workspace" }).click();
  await page.getByRole("menuitem", { name: "Create team" }).click();
  const createDialog = page.getByRole("dialog");
  await createDialog.locator("#create-team-name").fill(teamName);
  await createDialog.getByRole("button", { name: "Create team" }).click();
  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toContainText(teamName);

  const { ownerId, organizationId } = await loadTeamAndOwner(ownerEmail);
  expect(organizationId).toBeTruthy();
  await insertPendingInvite({
    organizationId,
    inviterId: ownerId,
    email: inviteeEmail,
    token,
  });

  const inviteeContext = await browser.newContext();
  // Distinct client IP so auth rate limits are not shared with the owner.
  await inviteeContext.setExtraHTTPHeaders({
    "x-e2e-client-ip": "198.18.200.50",
  });
  const inviteePage = await inviteeContext.newPage();

  await inviteePage.goto(`/invite/${token}`);
  await expect(
    inviteePage.getByRole("heading", { name: `Join ${teamName}` }),
  ).toBeVisible();
  await inviteePage.getByRole("link", { name: "Create account" }).click();
  await expect(inviteePage).toHaveURL(new RegExp(`/signup\\?next=`));

  await inviteePage.locator("#name").fill("Invitee");
  await inviteePage.locator("#email").fill(inviteeEmail);
  await inviteePage.locator("#password").fill(password);
  await inviteePage.getByRole("button", { name: "Create account" }).click();

  await expect(inviteePage).toHaveURL(new RegExp(`/invite/${token}`));
  await expect(
    inviteePage.getByRole("heading", { name: `Join ${teamName}` }),
  ).toBeVisible();
  await inviteePage.getByRole("button", { name: "Join team" }).click();

  await expect(inviteePage).toHaveURL(/\/app/);
  await expect(
    inviteePage.getByRole("button", { name: "Switch workspace" }),
  ).toContainText(teamName);

  await inviteeContext.close();
});
