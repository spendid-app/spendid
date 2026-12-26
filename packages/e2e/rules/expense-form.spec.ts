import { EXPENSE_TITLE_LENGTH } from "@spendid/shared";
import type { Locator } from "playwright/test";
import { PRESS_MS } from "../support/config";
import {
  chooseSplit,
  dialog,
  editOpenExpense,
  expenseRow,
  field,
  fillExpense,
  openExpenseForm,
  saveExpense,
  shareRow,
  visitGroup,
} from "../support/screens";
import { expect, expectStoredAmount, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

type OpenForm = { readonly group: PreparedGroup; readonly form: Locator };

async function openForm(alice: Person, currencyCode = "EUR"): Promise<OpenForm> {
  const group = await prepareGroup(alice, { title: "Lisbon", currencyCode });

  await visitGroup(alice.page, group.id);

  return { group, form: await openExpenseForm(alice.page) };
}

function amountField(form: Locator): Locator {
  return field(form, text("expenseForm.fields.amount"));
}

test("an empty form names the fields to fill, and nothing is saved", async ({ alice }) => {
  const { group, form } = await openForm(alice);

  await form.getByTestId("save").click();
  await expect(form.getByText(text("expenseForm.errors.required"))).toHaveCount(2);
  expect(await alice.api.storedExpenses(group.id)).toEqual([]);
});

test("a title of spaces, and a day that is missing, are refused", async ({ alice }) => {
  const { form } = await openForm(alice);

  await fillExpense(form, { title: "   ", amount: "5", date: "" });
  await form.getByTestId("save").click();
  await expect(form.getByText(text("expenseForm.errors.required"))).toBeVisible();
  await expect(form.getByText(text("expenseForm.errors.date"))).toBeVisible();
});

const EXAMPLE_IN_EUROS = text("expenseForm.errors.amount", { example: "42.10" });

const LARGEST_IN_EUROS = "€10,000,000,000.00";

test("an amount that cannot be read, or that is out of bounds, says why", async ({ alice }) => {
  const { form } = await openForm(alice);
  const refusals = [
    ["abc", EXAMPLE_IN_EUROS],
    ["-5", EXAMPLE_IN_EUROS],
    ["1e3", EXAMPLE_IN_EUROS],
    ["1.234", EXAMPLE_IN_EUROS],
    ["1,23,45", EXAMPLE_IN_EUROS],
    ["1.2.3", EXAMPLE_IN_EUROS],
    ["٣", EXAMPLE_IN_EUROS],
    ["0", text("expenseForm.errors.amountZero")],
    ["0.00", text("expenseForm.errors.amountZero")],
    ["10000000000.01", text("expenseForm.errors.amountTooLarge", { max: LARGEST_IN_EUROS })],
    ["9".repeat(40), text("expenseForm.errors.amountTooLarge", { max: LARGEST_IN_EUROS })],
  ] as const;

  await fillExpense(form, { title: "Dinner" });

  for (const [typed, message] of refusals) {
    await amountField(form).fill(typed);
    await form.getByTestId("save").click();
    await expect.soft(form.getByText(message), `Refusal of "${typed}"`).toBeVisible({ timeout: 5000 });
  }
});

for (const [typed, shown, minor] of [
  ["0.01", "€0.01", 1],
  ["10,000,000,000.00", LARGEST_IN_EUROS, 1_000_000_000_000],
  [" 1,234.5 ", "€1,234.50", 123_450],
  ["12,34", "€12.34", 1234],
  ["007", "€7.00", 700],
] as const) {
  test(`the amount "${typed}" is saved as ${shown}`, async ({ alice }) => {
    const { group, form } = await openForm(alice);

    await fillExpense(form, { title: "Dinner", amount: typed });
    await saveExpense(form);
    await expect(expenseRow(alice.page, "Dinner")).toContainText(shown);
    await expectStoredAmount(alice, group, minor);
  });
}

for (const { currency, typed, shown, minor, refused } of [
  { currency: "JPY", typed: "1500", shown: "¥1,500", minor: 1500, refused: "15.5" },
  { currency: "TND", typed: "1.234", shown: "TND 1.234", minor: 1234, refused: "1.2345" },
]) {
  test(`an amount in ${currency} takes the decimals of its currency`, async ({ alice }) => {
    const { group, form } = await openForm(alice, currency);

    await fillExpense(form, { title: "Dinner", amount: refused });
    await form.getByTestId("save").click();
    await expect(form.locator("[id$=-error]")).toBeVisible();
    await fillExpense(form, { amount: typed });
    await saveExpense(form);
    // The currency code and the amount are joined by a no-break space.
    await expect(expenseRow(alice.page, "Dinner")).toContainText(shown);
    await expectStoredAmount(alice, group, minor);
  });
}

test("a title and a description with emojis, tags and line breaks are shown as typed", async ({ alice }) => {
  const { page } = alice;
  const { form } = await openForm(alice);
  const title = '<b>Dinner</b> & "drinks" 👩‍👩‍👧‍👦';

  await fillExpense(form, { title, amount: "5", description: "Line 1\n<script>alert(1)</script>\n🎉" });
  await saveExpense(form);
  await page.getByRole("link", { name: title }).click();
  await expect(dialog(page).getByTestId("description")).toHaveText("Line 1\n<script>alert(1)</script>\n🎉");
  await expect(dialog(page).getByRole("heading").first()).toContainText(title);
});

test("a title typed or pasted stops at its longest length, which is saved", async ({ alice }) => {
  const { form } = await openForm(alice);
  const longest = "t".repeat(EXPENSE_TITLE_LENGTH.max);

  await fillExpense(form, { title: `${longest} and more`, amount: "5" });
  await expect(field(form, text("expenseForm.fields.title"))).toHaveValue(longest);
  await saveExpense(form);
  await expect(expenseRow(alice.page, longest)).toBeVisible();
});

test("a click on a participant counts right after an invalid weight", async ({ alice }) => {
  const { form } = await openForm(alice);

  await fillExpense(form, { title: "Dinner", amount: "10" });
  await chooseSplit(form, "shares");
  await shareRow(form, "Alice").getByRole("textbox").fill("0");
  await shareRow(form, "Carol").getByRole("checkbox").click({ delay: PRESS_MS });
  await expect(shareRow(form, "Carol").getByRole("checkbox")).not.toBeChecked();
});

test("a double click saves one expense", async ({ alice }) => {
  const { group, form } = await openForm(alice);

  await fillExpense(form, { title: "Dinner", amount: "5" });
  await form.getByTestId("save").dblclick();
  await expect(form).toBeHidden();
  await expect.poll(async () => await alice.api.storedExpenses(group.id)).toHaveLength(1);
  await expect(alice.page.getByTestId("expense")).toHaveCount(1);
});

test("the category, the payer and the day are kept", async ({ alice }) => {
  const { page } = alice;
  const { form } = await openForm(alice);

  await fillExpense(form, {
    title: "Dinner",
    amount: "30",
    date: "2024-02-29",
    payer: "Bob",
    category: "Restaurant",
  });
  await saveExpense(form);
  await page.getByRole("link", { name: "Dinner" }).click();

  const detail = dialog(page);

  await expect(detail.getByTestId("date")).toHaveText("Feb 29, 2024");
  await expect(detail.getByTestId("category")).toContainText("Restaurant");
  await expect(detail.getByTestId("payers")).toContainText("Bob");
  await expect(detail.getByTestId("authors")).toContainText("Alice");
});

test("Escape and a click outside close the form without saving", async ({ alice }) => {
  const { page } = alice;
  const { group, form } = await openForm(alice);

  await fillExpense(form, { title: "Dinner", amount: "5" });
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  const again = await openExpenseForm(page);

  await fillExpense(again, { title: "Dinner", amount: "5" });
  await page.mouse.click(5, 5);
  await expect(again).toBeHidden();
  expect(await alice.api.storedExpenses(group.id)).toEqual([]);
});

test("Enter and Escape act on the form from a part of the date", async ({ alice }) => {
  const { page } = alice;
  const { group, form } = await openForm(alice);

  await fillExpense(form, { title: "Dinner", amount: "5" });
  await form.getByTestId("expense-date").locator("[data-segment=day]").click();
  await page.keyboard.press("Enter");
  await expect(form).toBeHidden();
  await expect.poll(async () => await alice.api.storedExpenses(group.id)).toHaveLength(1);

  const again = await openExpenseForm(page);

  await again.getByTestId("expense-date").locator("[data-segment=day]").click();
  await page.keyboard.press("Escape");
  await expect(again).toBeHidden();
});

test("a day left with a part that is not typed is refused", async ({ alice }) => {
  const { group, form } = await openForm(alice);

  await fillExpense(form, { title: "Dinner", amount: "5" });
  await form.getByTestId("expense-date").locator("[data-segment=day]").click();
  await alice.page.keyboard.type("0");
  await form.getByTestId("save").click();
  await expect(form.getByText(text("expenseForm.errors.date"))).toBeVisible();
  expect(await alice.api.storedExpenses(group.id)).toEqual([]);
});

test("an archived participant is offered to an expense that names them only", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const bob = participantId(group, "Bob");

  await api.addExpenses(group, [{ title: "Dinner", amountMinor: 1000, payerId: bob, sharedBy: [bob] }]);
  await api.mutate(group.id, [
    {
      type: "participant.upsert",
      mutationId: crypto.randomUUID(),
      entityId: bob,
      baseRev: 1,
      name: "Bob",
      archived: true,
    },
  ]);
  await visitGroup(page, group.id);

  const form = await openExpenseForm(page);

  await expect(form.getByTestId("share-row")).toHaveCount(2);
  await expect(shareRow(form, "Bob")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Dinner" }).click();
  await editOpenExpense(page);
  await expect(shareRow(dialog(page), "Bob")).toBeVisible();
});

test("a group without an active participant offers to add one", async ({ alice }) => {
  const { page, api } = alice;
  const group = await api.createGroup({ title: "Empty", withoutParticipant: true });

  await visitGroup(page, group.id);
  await page.locator("a[data-test=add-expense]").click();
  await expect(page.getByTestId("nobody-to-pay")).toBeVisible();
  await dialog(page)
    .getByRole("link", { name: text("expense.toParticipants") })
    .click();
  await expect(page).toHaveURL(/\/participants$/u);
});

test("the split follows a change of method without losing who is concerned", async ({ alice }) => {
  const { form } = await openForm(alice);

  await fillExpense(form, { title: "Dinner", amount: "30" });
  await shareRow(form, "Carol").getByRole("checkbox").uncheck();
  await chooseSplit(form, "shares");
  await expect(shareRow(form, "Carol").getByRole("checkbox")).not.toBeChecked();
  await chooseSplit(form, "even");
  await expect(shareRow(form, "Bob").getByTestId("share")).toHaveText("€15.00");
});
