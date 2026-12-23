import type { Page } from "playwright/test";
import { submitSignUp } from "../support/auth-screens";
import { balanceRow, dialog, expenseRow, isPhone, openSection, participantRow, visitGroup } from "../support/screens";
import { expect, newAccount, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

/** Group of Alice where Bob owes her a part of a dinner. */
async function prepareDinner(alice: Person): Promise<PreparedGroup> {
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await alice.api.addExpenses(group, [
    {
      title: "Dinner",
      amountMinor: 9000,
      payerId: participantId(group, "Alice"),
      sharedBy: [...group.participants.values()],
    },
  ]);

  return group;
}

/** Reads the invitation link where the group shows it. */
async function readInvitationLink(page: Page, groupId: string): Promise<string> {
  await visitGroup(page, groupId, "participants");

  const invite = page
    .getByRole("button", { name: text("group.invite") })
    .or(page.getByTestId("invite-from-participants"));

  await invite.click();
  await expect(dialog(page).getByTestId("invitation-qr")).toBeVisible();

  return await dialog(page).getByTestId("invitation-link").inputValue();
}

test("a visitor signs up from the invitation link and becomes a participant of the group", async ({
  alice,
  openDevice,
}) => {
  const group = await prepareDinner(alice);
  const link = await readInvitationLink(alice.page, group.id);
  const { page } = await openDevice();

  await page.goto(link);
  await expect(page.getByTestId("invited")).toBeVisible();
  await page.getByTestId("to-sign-up").click();
  await expect(page.getByTestId("invited")).toBeVisible();
  await submitSignUp(page, newAccount("Robert"));

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(text("join.title", { title: "Lisbon" }));
  await expect(page.getByTestId("choice-name")).toHaveText([
    "Bob",
    "Carol",
    text("join.someoneElse"),
    text("join.noParticipant"),
  ]);
  await page.getByTestId("choice-name").getByText("Bob", { exact: true }).click();
  await page.getByTestId("join").click();

  await expect(expenseRow(page, "Dinner")).toContainText("€90.00");
  await openSection(page, "balance");
  await expect(balanceRow(page, "Bob")).toContainText("-€30.00");
  await expect(balanceRow(page, "Bob")).toContainText(text("participant.meHint"));

  // The owner sees who joined once the page is read again.
  await visitGroup(alice.page, group.id, "participants");
  await expect(participantRow(alice.page, "Bob")).toContainText(text("participants.linkedTo", { name: "Robert" }));
});

test("an account pastes the link and joins as a new participant", async ({ alice, newPerson, origin }) => {
  const group = await prepareDinner(alice);
  const { page } = await newPerson("Dave");

  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: text("home.join") })
    .click();
  await dialog(page).getByTestId("invitation-link").fill(`  ${origin}/join/${group.invitationToken} `);
  await dialog(page).getByTestId("open-invitation").click();
  await page.getByTestId("choice-name").getByText(text("join.someoneElse"), { exact: true }).click();
  await page.getByLabel(text("join.name"), { exact: true }).fill("Dave 🎸");
  await page.getByTestId("join").click();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await openSection(page, "participants");
  await expect(participantRow(page, "Dave 🎸")).toContainText(text("participant.meHint"));
});

test("an account joins without being a participant, then becomes one", async ({ alice, newPerson }) => {
  const group = await prepareDinner(alice);
  const { page } = await newPerson("Dave");

  await page.goto(`/join/${group.invitationToken}`);
  await page.getByTestId("choice-name").getByText(text("join.noParticipant"), { exact: true }).click();
  await page.getByTestId("join").click();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await openSection(page, "participants");
  await expect(page.getByTestId("other-member")).toContainText("Dave");

  const row = participantRow(page, "Carol");

  if (await isPhone(page)) {
    await row.getByTestId("participant-actions").click();
    await page.getByRole("menuitem", { name: text("participants.link") }).click();
  } else {
    await row.getByRole("button", { name: text("participants.linkNamed", { name: "Carol" }) }).click();
  }

  await expect(row).toContainText(text("participant.meHint"));
  await expect(page.getByTestId("other-member")).toHaveCount(0);
});
