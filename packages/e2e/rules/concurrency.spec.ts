import type { Page } from "playwright/test";
import {
  dialog,
  expenseRow,
  field,
  fillExpense,
  openExpenseForm,
  participantRow,
  returnToWindow,
  saveExpense,
  visitGroup,
} from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

type SharedExpense = { readonly group: PreparedGroup; readonly bob: Person };

/** Group of Alice that Bob joined, with a dinner of 90 euros, open on the page of both. */
async function shareDinner(alice: Person, newPerson: (name: string) => Promise<Person>): Promise<SharedExpense> {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const bob = await newPerson("Bob");

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await alice.api.addExpenses(group, [
    {
      title: "Dinner",
      amountMinor: 9000,
      payerId: participantId(group, "Alice"),
      sharedBy: [...group.participants.values()],
    },
  ]);
  await visitGroup(alice.page, group.id);
  await visitGroup(bob.page, group.id);
  await expect(expenseRow(alice.page, "Dinner")).toBeVisible();
  await expect(expenseRow(bob.page, "Dinner")).toBeVisible();

  return { group, bob };
}

async function openEdition(page: Page, title: string): Promise<void> {
  await page.getByRole("link", { name: title }).click();
  await dialog(page)
    .getByRole("link", { name: text("expense.edit") })
    .click();
  await expect(dialog(page).getByTestId("save")).toHaveText(text("expenseForm.save"));
}

async function changeAmount(page: Page, title: string, amount: string): Promise<void> {
  await openEdition(page, title);
  await fillExpense(dialog(page), { amount });
  await saveExpense(dialog(page));
}

/** Waits until the server holds an amount for the only expense. */
async function expectStoredAmount(person: Person, group: PreparedGroup, amountMinor: number): Promise<void> {
  await expect
    .poll(async () => (await person.api.storedExpenses(group.id)).map((expense) => expense.amountMinor))
    .toEqual([amountMinor]);
}

test("the second of two changes to the same expense is refused, and the first one shown", async ({
  alice,
  newPerson,
}) => {
  const { page } = alice;
  const { group, bob } = await shareDinner(alice, newPerson);

  await openEdition(page, "Dinner");
  await changeAmount(bob.page, "Dinner", "100");
  await expectStoredAmount(bob, group, 10_000);
  await fillExpense(dialog(page), { amount: "80" });
  await saveExpense(dialog(page));

  const notice = page.getByTestId("sync-notices");

  await expect(notice).toContainText(
    text("sync.conflict", { entity: text("sync.entities.expense", { name: "Dinner" }) }),
  );
  await expect(notice).toContainText(text("sync.details.amountChanged", { yours: "€80.00", theirs: "€100.00" }));
  await expectStoredAmount(alice, group, 10_000);
  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Dinner")).toContainText("€100.00");
});

for (const { action, amount, stored } of [
  { action: "expenseForm.changed.load", amount: "100.00", stored: 10_000 },
  { action: "expenseForm.changed.overwrite", amount: "80", stored: 8000 },
] as const) {
  test(`a form that learns of another change asks which one to keep: ${text(action)}`, async ({ alice, newPerson }) => {
    const { page } = alice;
    const { group, bob } = await shareDinner(alice, newPerson);

    await openEdition(page, "Dinner");
    await fillExpense(dialog(page), { amount: "80" });
    await changeAmount(bob.page, "Dinner", "100");
    await expectStoredAmount(bob, group, 10_000);
    await returnToWindow(page);
    // The list under the form shows the change once it is read.
    await expect(expenseRow(page, "Dinner")).toContainText("€100.00");
    await dialog(page).getByTestId("save").click();
    await expect(dialog(page).getByTestId("changed")).toBeVisible();

    const typed = field(dialog(page), text("expenseForm.fields.amount"));

    await expect(typed).toHaveValue("80");
    await dialog(page)
      .getByRole("button", { name: text(action) })
      .click();

    if (action === "expenseForm.changed.load") {
      await expect(typed).toHaveValue(amount);
      await saveExpense(dialog(page));
    }

    await expect(dialog(page).getByTestId("save")).toBeHidden();
    await expectStoredAmount(alice, group, stored);
  });
}

test("an expense deleted while someone edits it is not brought back", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareDinner(alice, newPerson);

  await openEdition(page, "Dinner");
  await bob.page.getByRole("link", { name: "Dinner" }).click();
  await dialog(bob.page).getByTestId("delete").click();
  await dialog(bob.page).getByTestId("confirm-delete").click();
  await expect.poll(async () => await bob.api.storedExpenses(group.id)).toEqual([]);
  await fillExpense(dialog(page), { amount: "80" });
  await saveExpense(dialog(page));
  await expect(page.getByTestId("sync-notices")).toContainText(
    text("sync.deleted", { entity: text("sync.entities.expense", { name: "Dinner" }) }),
  );
  await expect(expenseRow(page, "Dinner")).toHaveCount(0);
  expect(await alice.api.storedExpenses(group.id)).toEqual([]);
});

test("the detail of an expense deleted by someone else says so", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareDinner(alice, newPerson);
  const [expense] = await bob.api.storedExpenses(group.id);

  await page.getByRole("link", { name: "Dinner" }).click();
  await expect(dialog(page).getByTestId("amount")).toBeVisible();
  await bob.api.mutate(group.id, [
    {
      type: "expense.delete",
      mutationId: crypto.randomUUID(),
      entityId: expense?.id ?? "",
      baseRev: expense?.rev ?? 1,
    },
  ]);
  await returnToWindow(page);
  await expect(dialog(page).getByText(text("expense.gone"))).toBeVisible();
});

test("two members who add the same name keep one participant, and the other is told", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareDinner(alice, newPerson);

  await visitGroup(page, group.id, "participants");
  await expect(page.getByTestId("participant")).toHaveCount(3);
  await bob.api.addParticipants(group.id, ["Dave"]);
  await page.getByTestId("new-participant-name").fill("dave");
  await page.getByTestId("add").click();
  await expect(page.getByTestId("sync-notices")).toContainText(text("errors.codes.nameTaken"));
  await expect(page.getByTestId("participant")).toHaveCount(4);
  await expect(participantRow(page, "Dave")).toBeVisible();
});

test("two members who add an expense at once keep both", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareDinner(alice, newPerson);
  const forms = [await openExpenseForm(page), await openExpenseForm(bob.page)];

  await fillExpense(forms[0] ?? dialog(page), { title: "Taxi", amount: "10" });
  await fillExpense(forms[1] ?? dialog(bob.page), { title: "Taxi", amount: "10" });
  await Promise.all(forms.map(saveExpense));
  await expect.poll(async () => await alice.api.storedExpenses(group.id)).toHaveLength(3);
  await page.reload();
  await expect(expenseRow(page, "Taxi")).toHaveCount(2);
});

test("what another member adds shows once the window has the focus again", async ({ alice, newPerson }) => {
  const { page } = alice;
  const { group, bob } = await shareDinner(alice, newPerson);

  await bob.api.addExpenses(group, [
    { title: "Taxi", amountMinor: 1000, payerId: participantId(group, "Bob"), sharedBy: [participantId(group, "Bob")] },
  ]);
  await expect(expenseRow(page, "Taxi")).toHaveCount(0);
  await returnToWindow(page);
  await expect(expenseRow(page, "Taxi")).toBeVisible();
});

test("a member removed while filling an expense learns that the group is gone", async ({ alice, newPerson }) => {
  const { group, bob } = await shareDinner(alice, newPerson);
  const form = await openExpenseForm(bob.page);

  await fillExpense(form, { title: "Taxi", amount: "10" });
  await alice.api.removeMember(group.id, await bob.api.userId());
  await form.getByTestId("save").click();
  await expect(bob.page.getByText(text("sync.gone")).first()).toBeVisible();
  await expect(bob.page.getByTestId("sync-notices")).toContainText("Taxi");
  expect(await alice.api.storedExpenses(group.id)).toHaveLength(1);
});

test("a group deleted while someone uses it is gone at their next change", async ({ alice, newPerson }) => {
  const { group, bob } = await shareDinner(alice, newPerson);
  const form = await openExpenseForm(bob.page);

  await fillExpense(form, { title: "Taxi", amount: "10" });
  await alice.api.deleteGroup(group.id);
  await form.getByTestId("save").click();
  await expect(bob.page.getByText(text("sync.gone")).first()).toBeVisible();
  await bob.page.goto("/");
  await expect(bob.page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("the same account in two tabs sees one group", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const otherTab = await page.context().newPage();

  await visitGroup(page, group.id);
  await visitGroup(otherTab, group.id);

  const form = await openExpenseForm(page);

  await fillExpense(form, { title: "Taxi", amount: "10" });
  await saveExpense(form);
  await returnToWindow(otherTab);
  await expect(expenseRow(otherTab, "Taxi")).toHaveCount(1);
  await expect.poll(async () => await api.storedExpenses(group.id)).toHaveLength(1);
});
