import { SHARE_WEIGHT_BOUNDS } from "@spendid/shared";
import type { Locator } from "playwright/test";
import {
  chooseSplit,
  dialog,
  field,
  fillExpense,
  openExpenseForm,
  saveExpense,
  shareRow,
  visitGroup,
} from "../support/screens";
import type { SplitMethod } from "../support/screens";
import { expect, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

type OpenForm = { readonly group: PreparedGroup; readonly form: Locator };

/** Opens a form for an expense of Alice, whose amount is typed. */
async function openForm(alice: Person, amount: string, method: SplitMethod): Promise<OpenForm> {
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(alice.page, group.id);

  const form = await openExpenseForm(alice.page);

  await fillExpense(form, { title: "Dinner", amount });
  await chooseSplit(form, method);

  return { group, form };
}

async function fillShares(form: Locator, values: Readonly<Record<string, string>>): Promise<void> {
  for (const [name, value] of Object.entries(values)) {
    await shareRow(form, name).getByRole("textbox").fill(value);
  }
}

/** Shares that the server stored for the only expense of the group, smallest first. */
async function storedShares({ api }: Person, group: PreparedGroup): Promise<number[]> {
  await expect.poll(async () => await api.storedExpenses(group.id)).toHaveLength(1);

  const [expense] = await api.storedExpenses(group.id);

  return (expense?.shares ?? []).map(({ shareMinor }) => shareMinor).toSorted((one, other) => one - other);
}

test("an even split gives the cent that remains to one participant only", async ({ alice }) => {
  const { group, form } = await openForm(alice, "10", "even");
  const shown = await form.getByTestId("share").allTextContents();

  expect(shown.toSorted()).toEqual(["€3.33", "€3.33", "€3.34"]);
  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([333, 333, 334]);
});

test("one cent between three people leaves two shares of nothing", async ({ alice }) => {
  const { group, form } = await openForm(alice, "0.01", "even");

  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([0, 0, 1]);
});

test("the shares the form shows are those the server computes", async ({ alice }) => {
  const { page } = alice;
  const { form } = await openForm(alice, "100", "shares");

  await fillShares(form, { Alice: "1", Bob: "2", Carol: "4" });

  const shown = await form.getByTestId("share").allTextContents();

  await saveExpense(form);
  await page.getByRole("link", { name: "Dinner" }).click();

  for (const amount of shown) {
    await expect(dialog(page).getByTestId("shares")).toContainText(amount);
  }

  await expect(dialog(page).getByTestId("split-method")).toHaveText(text("expense.splitMethods.shares"));
});

test("weights stay within their bounds", async ({ alice }) => {
  const { group, form } = await openForm(alice, "10.01", "shares");
  const message = text("expenseForm.errors.weight", { ...SHARE_WEIGHT_BOUNDS });

  for (const weight of ["0", "1001", "1.5", "-1", "", "x"]) {
    await fillShares(form, { Bob: weight });
    await form.getByTestId("save").click();
    await expect.soft(form.getByText(message), `Refusal of "${weight}"`).toBeVisible({ timeout: 5000 });
  }

  await fillShares(form, { Alice: "1", Bob: "1000" });
  await expect(form.getByText(message)).toHaveCount(0);
  await shareRow(form, "Carol").getByRole("checkbox").uncheck();
  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([1, 1000]);
});

test("amounts must add up to the total", async ({ alice }) => {
  const { group, form } = await openForm(alice, "10", "amounts");

  await fillShares(form, { Alice: "5", Bob: "2" });
  await expect(form.getByTestId("shares-issue")).toHaveText(
    text("expenseForm.errors.amountsShort", { amount: "€3.00" }),
  );
  await form.getByTestId("save").click();
  await expect(form).toBeVisible();
  await fillShares(form, { Carol: "3.01" });
  await expect(form.getByTestId("shares-issue")).toHaveText(
    text("expenseForm.errors.amountsOver", { amount: "€0.01" }),
  );
  await fillShares(form, { Carol: "3.00" });
  await expect(form.getByTestId("shares-issue")).toHaveCount(0);
  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([200, 300, 500]);
});

test("percentages must add up to 100%, with two decimals", async ({ alice }) => {
  const { group, form } = await openForm(alice, "10", "percentages");

  await fillShares(form, { Alice: "33.33", Bob: "33.33", Carol: "33.33" });
  await expect(form.getByTestId("shares-issue")).toHaveText(
    text("expenseForm.errors.percentagesShort", { amount: "0.01%" }),
  );
  await fillShares(form, { Carol: "33.35" });
  await expect(form.getByTestId("shares-issue")).toHaveText(
    text("expenseForm.errors.percentagesOver", { amount: "0.01%" }),
  );
  await fillShares(form, { Carol: "33.34" });
  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([333, 333, 334]);
});

test("an expense for one participant can be 100% theirs", async ({ alice }) => {
  const { group, form } = await openForm(alice, "10", "percentages");

  await shareRow(form, "Alice").getByRole("checkbox").uncheck();
  await shareRow(form, "Carol").getByRole("checkbox").uncheck();
  await fillShares(form, { Bob: "100" });
  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([1000]);
});

test("an expense for nobody is refused", async ({ alice }) => {
  const { form } = await openForm(alice, "10", "even");

  for (const name of ["Alice", "Bob", "Carol"]) {
    await shareRow(form, name).getByRole("checkbox").uncheck();
  }

  await form.getByTestId("save").click();
  await expect(form.getByTestId("shares-issue")).toHaveText(text("expenseForm.errors.noneConcerned"));
});

test("several payers must pay the whole amount between them", async ({ alice }) => {
  const { page } = alice;
  const { group, form } = await openForm(alice, "90", "even");
  const payerRow = (name: string): Locator => form.getByTestId("payer-row").filter({ hasText: name });
  const paid = (name: string): Locator => field(form, text("expenseForm.paidAmount", { name }));

  await form.getByTestId("payer-mode").getByText(text("expenseForm.payerModes.several"), { exact: true }).click();
  await expect(paid("Alice")).toHaveValue("90");
  await paid("Alice").fill("50");
  await payerRow("Bob").getByRole("checkbox").check();
  await paid("Bob").fill("39.99");
  await expect(form.getByTestId("payers-issue")).toHaveText(
    text("expenseForm.errors.payersShort", { amount: "€0.01" }),
  );
  await paid("Bob").fill("40.01");
  await expect(form.getByTestId("payers-issue")).toHaveText(text("expenseForm.errors.payersOver", { amount: "€0.01" }));
  await form.getByTestId("save").click();
  await expect(form).toBeVisible();
  await paid("Bob").fill("40");
  await saveExpense(form);
  expect(await storedShares(alice, group)).toEqual([3000, 3000, 3000]);
  await page.getByRole("link", { name: "Dinner" }).click();
  await expect(dialog(page).getByTestId("payers").getByRole("listitem")).toHaveCount(2);
  await expect(dialog(page).getByTestId("payers")).toContainText("€40.00");
});

test("a participant can pay without sharing, and share without paying", async ({ alice }) => {
  const { page } = alice;
  const { form } = await openForm(alice, "20", "even");

  await shareRow(form, "Alice").getByRole("checkbox").uncheck();
  await saveExpense(form);
  await visitGroup(page, page.url().split("/")[4] ?? "", "balance");
  await expect(page.getByTestId("balances")).toContainText("+€20.00");
  await expect(page.getByTestId("balances")).toContainText("-€10.00");
});
