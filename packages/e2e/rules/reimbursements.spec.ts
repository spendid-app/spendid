import { setTimeout as pause } from "node:timers/promises";
import type { Page } from "playwright/test";
import {
  balanceRow,
  choose,
  dialog,
  expenseRow,
  field,
  fillExpense,
  planRows,
  returnToWindow,
  saveExpense,
  visitGroup,
} from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

/** Time a slow network takes to answer. */
const SLOW_ANSWER_MS = 2000;

/** Group where Bob and Carol each owe Alice 30 euros. */
async function prepareDebts(alice: Person): Promise<PreparedGroup> {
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

/** Opens the form of the reimbursement that settles what a participant owes. */
async function openReimbursement(page: Page, payer: string): Promise<void> {
  await planRows(page).filter({ hasText: payer }).getByTestId("mark-reimbursed").click();
  await expect(field(dialog(page), text("expenseForm.fields.amount"))).toHaveValue("30.00");
}

test("a part of a debt leaves the rest to pay", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareDebts(alice);

  await visitGroup(page, group.id, "balance");
  await openReimbursement(page, "Bob");
  await fillExpense(dialog(page), { amount: "12.50" });
  await saveExpense(dialog(page));
  await expect(planRows(page).filter({ hasText: "Bob" })).toContainText("€17.50");
  await expect(balanceRow(page, "Bob")).toContainText("-€17.50");
  await expect(balanceRow(page, "Alice")).toContainText("+€47.50");
});

test("more than the debt turns it around", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareDebts(alice);

  await visitGroup(page, group.id, "balance");
  await openReimbursement(page, "Bob");
  await fillExpense(dialog(page), { amount: "40" });
  await saveExpense(dialog(page));
  await expect(balanceRow(page, "Bob")).toContainText("+€10.00");
  await expect(balanceRow(page, "Alice")).toContainText("+€20.00");
  await expect(balanceRow(page, "Carol")).toContainText("-€30.00");
  await expect(planRows(page)).toHaveCount(2);
});

test("the plan shows every reimbursement, or mine only", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const [bob, carol] = [participantId(group, "Bob"), participantId(group, "Carol")];

  await api.addExpenses(group, [{ title: "Taxi", amountMinor: 1000, payerId: bob, sharedBy: [carol] }]);
  await visitGroup(page, group.id, "balance");
  await expect(planRows(page)).toHaveCount(1);
  await page.getByTestId("reimbursement-scope").getByText(text("balance.scopes.mine"), { exact: true }).click();
  await expect(page.getByTestId("none-mine")).toBeVisible();
  await page.getByTestId("reimbursement-scope").getByText(text("balance.scopes.all"), { exact: true }).click();
  await expect(planRows(page)).toHaveCount(1);
});

test("nobody reimburses themselves", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareDebts(alice);

  await visitGroup(page, group.id, "balance");
  await openReimbursement(page, "Bob");
  await choose(page, dialog(page).getByTestId("recipient"), "Bob");
  await dialog(page).getByTestId("save").click();
  await expect(dialog(page).getByText(text("expenseForm.errors.sameRecipient"))).toBeVisible();
});

test("a reimbursement is edited as one, and its deletion brings the debt back", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareDebts(alice);

  await visitGroup(page, group.id, "balance");
  await openReimbursement(page, "Bob");
  await saveExpense(dialog(page));
  await expect(planRows(page)).toHaveCount(1);

  const title = text("balance.reimbursementTitle", { from: "Bob", to: "Alice" });

  await page.getByRole("link", { name: title }).click();
  await dialog(page)
    .getByRole("link", { name: text("expense.edit") })
    .click();
  await expect(dialog(page).getByTestId("recipient")).toBeVisible();
  await fillExpense(dialog(page), { amount: "10" });
  await saveExpense(dialog(page));
  await visitGroup(page, group.id, "balance");
  await expect(balanceRow(page, "Bob")).toContainText("-€20.00");
  await page.getByRole("link", { name: title }).click();
  await dialog(page).getByTestId("delete").click();
  await dialog(page).getByTestId("confirm-delete").click();
  await visitGroup(page, group.id, "balance");
  await expect(balanceRow(page, "Bob")).toContainText("-€30.00");
});

/** Opens the same reimbursement for Alice and for Bob, who saves his first. */
async function recordTwice(alice: Person, bob: Person): Promise<PreparedGroup> {
  const group = await prepareDebts(alice);

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await visitGroup(alice.page, group.id, "balance");
  await openReimbursement(alice.page, "Bob");
  await visitGroup(bob.page, group.id, "balance");
  await openReimbursement(bob.page, "Bob");
  await saveExpense(dialog(bob.page));
  await expect.poll(async () => await bob.api.storedExpenses(group.id)).toHaveLength(2);

  return group;
}

for (const { decision, count } of [
  { decision: "sync.keepDuplicate", count: 3 },
  { decision: "sync.dropDuplicate", count: 2 },
] as const) {
  test(`the same reimbursement recorded by two members at once asks what to do: ${text(decision)}`, async ({
    alice,
    newPerson,
  }) => {
    const { page } = alice;
    const group = await recordTwice(alice, await newPerson("Bob"));

    await saveExpense(dialog(page));
    await expect(page.getByTestId("sync-notices")).toContainText(text("sync.duplicate"));
    await expect(page.getByTestId("expense")).toHaveCount(2);
    await page
      .getByTestId("sync-notices")
      .getByRole("button", { name: text(decision) })
      .click();
    await expect(page.getByTestId("sync-notices")).toHaveCount(0);
    await expect.poll(async () => await alice.api.storedExpenses(group.id)).toHaveLength(count);
    await page.reload();
    await expect(page.getByTestId("expense")).toHaveCount(count);
  });
}

test("the choice to add a duplicate counts before the changes of the others are read", async ({ alice, newPerson }) => {
  const { page } = alice;
  const group = await recordTwice(alice, await newPerson("Bob"));

  await page.route("**/changes?*", async (route) => {
    await pause(SLOW_ANSWER_MS);
    await route.continue();
  });
  await saveExpense(dialog(page));
  await page
    .getByTestId("sync-notices")
    .getByRole("button", { name: text("sync.keepDuplicate") })
    .click();
  await expect.poll(async () => await alice.api.storedExpenses(group.id)).toHaveLength(3);
});

test("the copy of a reimbursement is a reimbursement of the same people", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareDebts(alice);

  await visitGroup(page, group.id, "balance");
  await openReimbursement(page, "Bob");
  await saveExpense(dialog(page));
  await page.getByRole("link", { name: text("balance.reimbursementTitle", { from: "Bob", to: "Alice" }) }).click();
  await dialog(page)
    .getByRole("link", { name: text("expense.duplicate") })
    .click();
  await expect(dialog(page)).toContainText(text("expense.newReimbursement"));
  await expect(dialog(page).getByTestId("recipient")).toContainText("Alice");
  await fillExpense(dialog(page), { amount: "5" });
  await dialog(page).getByTestId("save").click();
  await expect
    .poll(async () =>
      (await api.storedExpenses(group.id))
        .filter(({ type }) => type === "reimbursement")
        .map((each) => each.amountMinor),
    )
    .toHaveLength(2);
  await visitGroup(page, group.id, "balance");
  await expect(balanceRow(page, "Bob")).toContainText("+€5.00");
});

test("the amount follows the plan until it is typed over", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareDebts(alice);
  const amount = field(dialog(page), text("expenseForm.fields.amount"));

  await visitGroup(page, group.id, "balance");
  await openReimbursement(page, "Bob");
  await api.addExpenses(group, [
    {
      title: "Taxi",
      amountMinor: 600,
      payerId: participantId(group, "Alice"),
      sharedBy: [participantId(group, "Bob")],
    },
  ]);
  await returnToWindow(page);
  await expect(amount).toHaveValue("36.00");
  await amount.fill("20");
  await api.addExpenses(group, [
    { title: "Bus", amountMinor: 400, payerId: participantId(group, "Alice"), sharedBy: [participantId(group, "Bob")] },
  ]);
  await returnToWindow(page);
  await expect(expenseRow(page, "Bus")).toHaveCount(1);
  await expect(amount).toHaveValue("20");
});

test("two people with the longest names, full of emojis, still settle", async ({ alice }) => {
  const { page, api } = alice;
  // An odd start puts the cut of the title in the middle of an emoji.
  const names = ["a", "b"].map((letter) => `${letter}${"🦊".repeat(29)}`);
  const group = await prepareGroup(alice, { title: "Lisbon" }, names);
  const [payer = "", debtor = ""] = names.map((name) => participantId(group, name));

  await api.addExpenses(group, [{ title: "Taxi", amountMinor: 1000, payerId: payer, sharedBy: [debtor] }]);
  await visitGroup(page, group.id, "balance");
  await planRows(page).getByTestId("mark-reimbursed").click();

  const title = await field(dialog(page), text("expenseForm.fields.title")).inputValue();

  expect(title.isWellFormed()).toBe(true);
  await saveExpense(dialog(page));
  await expect(page.getByText(text("balance.settledTitle"))).toBeVisible();
  await expect.poll(async () => await api.storedExpenses(group.id)).toHaveLength(2);
});
