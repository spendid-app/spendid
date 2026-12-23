import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { actOnParticipant, choose, confirm, dialog, participantRow, visitGroup } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

type SharedGroup = { readonly group: PreparedGroup; readonly bob: Person };

/** Group of Alice that Bob joined as the participant of his name. */
async function shareGroup(alice: Person, newPerson: (name: string) => Promise<Person>): Promise<SharedGroup> {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const bob = await newPerson("Robert");

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });

  return { group, bob };
}

test("a member has no action of the owner", async ({ alice, newPerson }) => {
  const { group, bob } = await shareGroup(alice, newPerson);

  await visitGroup(bob.page, group.id, "settings");
  await expect(bob.page.getByTestId("leave-group")).toBeVisible();
  await expect(bob.page.getByTestId("transfer-group")).toHaveCount(0);
  await expect(bob.page.getByTestId("delete-group")).toHaveCount(0);
  await visitGroup(bob.page, group.id, "participants");
  await expect(participantRow(bob.page, "Alice")).toContainText(text("participants.owner"));
  await expect(participantRow(bob.page, "Alice").getByRole("button")).toHaveCount(1);
});

test("the owner transfers the group, then can leave it", async ({ alice, newPerson }) => {
  const { page, api } = alice;
  const { group, bob } = await shareGroup(alice, newPerson);

  await visitGroup(page, group.id, "settings");
  await expect(page.getByTestId("leave-group")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(text("settings.leaveAsOwner"))).toBeVisible();
  await page.getByTestId("transfer-group").click();
  await confirm(page);
  await expect(dialog(page).getByText(text("settings.errors.member"))).toBeVisible();
  await choose(page, dialog(page).getByTestId("new-owner"), /Bob|Robert/u);
  await confirm(page);
  await expect(page.getByTestId("transfer-group")).toHaveCount(0);
  await page.getByTestId("leave-group").click();
  await confirm(page);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  expect(await api.groupIds()).toEqual([]);

  await visitGroup(bob.page, group.id, "participants");
  await expect(participantRow(bob.page, "Bob")).toContainText(text("participants.owner"));
  await expect(participantRow(bob.page, "Alice")).toBeVisible();
  await expect(participantRow(bob.page, "Alice").getByTestId("participant-account")).toHaveCount(0);
});

test("the only member can leave, and is warned that nobody will be left", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id, "settings");
  await expect(page.getByTestId("transfer-group")).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("leave-group").click();
  await expect(dialog(page)).toContainText(text("settings.leaveAsLast"));
  await confirm(page);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  expect(await api.groupIds()).toEqual([]);
});

test("the owner removes an account, whose participant stays", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareGroup(alice, newPerson);

  await visitGroup(bob.page, group.id);
  await expect(bob.page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
  await visitGroup(page, group.id, "participants");
  await actOnParticipant(page, "Bob", "removeAccount");
  await confirm(page);
  await expect(participantRow(page, "Bob").getByTestId("participant-account")).toHaveCount(0);
  await expect(participantRow(page, "Bob")).toBeVisible();

  await bob.page.reload();
  await expect(bob.page.getByText(text("sync.gone")).first()).toBeVisible();
  await bob.page.goto("/");
  await expect(bob.page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("the owner unlinks an account, which stays a member and can choose again", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareGroup(alice, newPerson);

  await visitGroup(page, group.id, "participants");
  await actOnParticipant(page, "Bob", "unlinkAccount");
  await confirm(page);
  await expect(page.getByTestId("other-member")).toContainText("Robert");

  await visitGroup(bob.page, group.id, "participants");
  await actOnParticipant(bob.page, "Carol", "link");
  await expect(participantRow(bob.page, "Carol")).toContainText(text("participant.meHint"));
});

test("someone stops being a participant, and the balances no longer say who they are", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const alicesId = participantId(group, "Alice");

  await api.addExpenses(group, [
    { title: "Dinner", amountMinor: 1000, payerId: alicesId, sharedBy: [participantId(group, "Bob")] },
  ]);
  await visitGroup(page, group.id, "participants");
  await actOnParticipant(page, "Alice", "unlink");
  await confirm(page);
  await expect(page.getByTestId("other-member")).toContainText("Alice");
  await visitGroup(page, group.id, "balance");
  await expect(page.getByTestId("plan")).toBeVisible();
  await expect(page.getByTestId("reimbursement-scope")).toHaveCount(0);
  await expect(page.getByTestId("balances")).not.toContainText(text("participant.meHint"));
  await page.goto("/");
  await expect(page.getByRole("main").getByTestId("no-balance").first()).toBeVisible();
});

test("a group is deleted once its title is typed, for every member", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareGroup(alice, newPerson);

  await visitGroup(bob.page, group.id);
  await expect(bob.page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
  await visitGroup(page, group.id, "settings");
  await page.getByTestId("delete-group").click();
  await confirm(page);
  await expect(dialog(page).getByText(text("settings.errors.otherTitle"))).toBeVisible();
  await dialog(page).getByTestId("typed-title").fill("lisbon");
  await confirm(page);
  await expect(dialog(page).getByText(text("settings.errors.otherTitle"))).toBeVisible();
  await dialog(page).getByTestId("typed-title").fill(" Lisbon ");
  await confirm(page);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();

  await bob.page.reload();
  await expect(bob.page.getByText(text("sync.gone")).first()).toBeVisible();
});

test("a participant whose name was taken since is reactivated under another one", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id, "participants");
  await actOnParticipant(page, "Bob", "archive");
  await expect(participantRow(page, "Bob")).toContainText(text("participants.archived"));
  await page.getByTestId("new-participant-name").fill("bob");
  await page.getByTestId("add").click();
  await expect(page.getByTestId("participant")).toHaveCount(4);
  await page
    .getByTestId("participant")
    .filter({ hasText: text("participants.archived") })
    .getByRole("button", { name: text("participants.reactivateNamed", { name: "Bob" }) })
    .click();
  await expect(page.getByText(text("participants.reactivateDescription", { name: "Bob" }))).toBeVisible();
  await page.getByTestId("participant-name").fill("Bobby");
  await page.getByTestId("save-name").click();
  await expect(participantRow(page, "Bobby")).toBeVisible();
  await expect(page.getByText(text("participants.archived"), { exact: true })).toHaveCount(0);
});

test("the name of a participant is checked as it is added or changed", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id, "participants");

  const name = page.getByTestId("new-participant-name");

  await name.fill("  ");
  await name.press("Enter");
  await expect(page.getByText(text("participants.errors.required"))).toBeVisible();
  await name.fill("BOB");
  await name.press("Enter");
  await expect(page.getByText(text("participants.errors.nameTaken", { name: "BOB" }))).toBeVisible();
  await name.fill("n".repeat(PARTICIPANT_NAME_LENGTH.max + 1));
  await name.press("Enter");
  await expect(
    page.getByText(text("participants.errors.nameTooLong", { max: PARTICIPANT_NAME_LENGTH.max })),
  ).toBeVisible();
  await name.fill("👩‍👩‍👧‍👦");
  await name.press("Enter");
  await expect(participantRow(page, "👩‍👩‍👧‍👦")).toBeVisible();
  await participantRow(page, "Carol").getByTestId("rename").click();
  await page.getByTestId("participant-name").fill("bob");
  await page.getByTestId("participant-name").press("Enter");
  await expect(page.getByText(text("participants.errors.nameTaken", { name: "bob" }))).toBeVisible();
  await page.getByTestId("participant-name").press("Escape");
  await expect(participantRow(page, "Carol")).toBeVisible();
});

test("a participant whom an expense names cannot be deleted", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const bob = participantId(group, "Bob");

  await api.addExpenses(group, [{ title: "Dinner", amountMinor: 1000, payerId: bob, sharedBy: [bob] }]);
  await visitGroup(page, group.id, "participants");

  const deletion = participantRow(page, "Bob").getByRole("button", { name: text("participants.inUse") });

  await expect(deletion).toHaveAttribute("aria-disabled", "true");
  // A button that is not available still takes clicks, to say why.
  await deletion.click({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test.describe("on a server with low limits", () => {
  test.use({ serverName: "limited" });

  test("a full group no longer offers to add a participant", async ({ alice }) => {
    const { page } = alice;
    const group = await prepareGroup(alice, { title: "Lisbon" }, ["Bob", "Carol"]);

    await visitGroup(page, group.id, "participants");
    await page.getByTestId("new-participant-name").fill("Dave");
    await page.getByTestId("add").click();
    await expect(page.getByTestId("participants-full")).toBeVisible();
    await expect(page.getByTestId("new-participant-name")).toHaveCount(0);
  });

  test("someone cannot join a full group as a new participant", async ({ alice, newPerson }) => {
    const group = await prepareGroup(alice, { title: "Lisbon" }, ["Bob", "Carol", "Dave"]);
    const { page } = await newPerson("Eve");

    await page.goto(`/join/${group.invitationToken}`);
    await page.getByTestId("choice-name").getByText(text("join.someoneElse"), { exact: true }).click();
    await page.getByLabel(text("join.name"), { exact: true }).fill("Eve");
    await page.getByTestId("join").click();
    await expect(page.getByRole("alert")).toContainText(text("errors.codes.limitReached"));
  });
});
