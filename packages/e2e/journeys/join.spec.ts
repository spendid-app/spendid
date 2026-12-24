import type { Page } from "playwright/test";
import { submitSignUp } from "../support/auth-screens";
import {
  actOnParticipant,
  balanceRow,
  dialog,
  expenseRow,
  field,
  joinChoice,
  openSection,
  participantRow,
  visitGroup,
} from "../support/screens";
import { expect, newAccount, prepareDinner, test } from "../support/test";
import { text } from "../support/text";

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
  const { group } = await prepareDinner(alice);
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
  await joinChoice(page, "Bob").click();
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
  const { group } = await prepareDinner(alice);
  const { page } = await newPerson("Dave");

  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: text("home.join") })
    .click();
  await dialog(page).getByTestId("invitation-link").fill(`  ${origin}/join/${group.invitationToken} `);
  await dialog(page).getByTestId("open-invitation").click();
  await joinChoice(page, text("join.someoneElse")).click();
  await field(page, text("join.name")).fill("Dave 🎸");
  await page.getByTestId("join").click();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await openSection(page, "participants");
  await expect(participantRow(page, "Dave 🎸")).toContainText(text("participant.meHint"));
});

test("an account joins without being a participant, then becomes one", async ({ alice, newPerson }) => {
  const { group } = await prepareDinner(alice);
  const { page } = await newPerson("Dave");

  await page.goto(`/join/${group.invitationToken}`);
  await joinChoice(page, text("join.noParticipant")).click();
  await page.getByTestId("join").click();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await openSection(page, "participants");
  await expect(page.getByTestId("other-member")).toContainText("Dave");

  await actOnParticipant(page, "Carol", "link");
  await expect(participantRow(page, "Carol")).toContainText(text("participant.meHint"));
  await expect(page.getByTestId("other-member")).toHaveCount(0);
});
