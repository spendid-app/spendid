import type { Page } from "playwright/test";
import {
  deleteOpenExpense,
  dialog,
  editOpenExpense,
  expenseRow,
  field,
  fillExpense,
  isPhone,
  openExpenseForm,
  saveExpense,
  shareRow,
  visitGroup,
} from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import { countText, text } from "../support/text";

async function openExpense(page: Page, title: string): Promise<void> {
  await page.getByRole("link", { name: title }).click();
  await expect(dialog(page).getByTestId("amount")).toBeVisible();
}

test("an expense is added, read, edited, copied and deleted", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id);

  await test.step("add", async () => {
    const form = await openExpenseForm(page);

    await fillExpense(form, {
      title: "Dinner",
      amount: "45.50",
      date: "2026-03-14",
      category: "Restaurant",
      description: "Pastéis de nata",
    });
    await shareRow(form, "Carol").getByRole("checkbox").uncheck();
    await saveExpense(form);
    await expect(expenseRow(page, "Dinner")).toContainText("€45.50");
  });

  await test.step("read", async () => {
    await openExpense(page, "Dinner");

    const detail = dialog(page);

    await expect(detail.getByTestId("amount")).toHaveText("€45.50");
    await expect(detail.getByTestId("category")).toContainText("Restaurant");
    await expect(detail.getByTestId("date")).toHaveText("Mar 14, 2026");
    await expect(detail.getByTestId("description")).toHaveText("Pastéis de nata");
    await expect(detail.getByTestId("shares").getByRole("listitem")).toHaveCount(2);
    await expect(detail.getByTestId("shares")).toContainText("€22.75");
  });

  await test.step("edit", async () => {
    await editOpenExpense(page);
    await expect(dialog(page).getByTestId("save")).toHaveText(text("expenseForm.save"));
    await fillExpense(dialog(page), { title: "Late dinner", amount: "50", payer: "Bob" });
    await saveExpense(dialog(page));
    await visitGroup(page, group.id);
    await expect(expenseRow(page, "Late dinner")).toContainText("€50.00");
    await expect(expenseRow(page, "Late dinner").getByTestId("row-payers")).toContainText("Bob");
  });

  await test.step("copy", async () => {
    await openExpense(page, "Late dinner");
    await dialog(page).getByTestId("duplicate").click();
    await expect(dialog(page).getByTestId("save")).toHaveText(text("expenseForm.create"));
    await fillExpense(dialog(page), { title: "Breakfast" });
    await saveExpense(dialog(page));
    await visitGroup(page, group.id);
    await expect(page.getByTestId("expense")).toHaveCount(2);
    await expect(expenseRow(page, "Breakfast")).toContainText("€50.00");
  });

  await test.step("delete", async () => {
    await openExpense(page, "Late dinner");
    await deleteOpenExpense(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("expense")).toHaveCount(1);
    await page.reload();
    await expect(expenseRow(page, "Breakfast")).toBeVisible();
    await expect(page.getByTestId("expense")).toHaveCount(1);
  });
});

test("the menu of a row edits, copies and deletes without opening the expense", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const alicesId = participantId(group, "Alice");

  await api.addExpenses(group, [{ title: "Dinner", amountMinor: 1000, payerId: alicesId, sharedBy: [alicesId] }]);
  await visitGroup(page, group.id);

  const openMenu = async (): Promise<void> => {
    await expenseRow(page, "Dinner").getByRole("link").click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
  };

  await openMenu();
  await page.getByRole("menuitem", { name: text("expense.edit") }).click();
  await expect(page).toHaveURL(/\/edit$/u);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openMenu();
  await page.getByRole("menuitem", { name: text("expense.duplicate") }).click();
  await expect(page).toHaveURL(/duplicate=/u);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openMenu();
  await page.getByRole("menuitem", { name: text("expense.delete") }).click();
  await dialog(page).getByTestId("confirm").click();
  await expect(page.getByText(text("expenses.emptyTitle"))).toBeVisible();
});

test("a reimbursement is added by hand, from the menu of the additions", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id);

  if (await isPhone(page)) {
    await page.getByRole("button", { name: text("group.addChoices") }).click();
    await page.getByTestId("add-reimbursement").click();
  } else {
    await page.getByTestId("other-additions").click();
    await page.getByRole("menuitem", { name: text("group.addReimbursement") }).click();
  }

  const form = dialog(page);

  await expect(form.getByTestId("recipient")).toBeVisible();
  await fillExpense(form, { title: "Cash", amount: "12.30" });
  await saveExpense(form);
  await expect(expenseRow(page, "Cash")).toContainText("€12.30");
  await expect(expenseRow(page, "Cash")).toContainText(text("expense.reimbursement"));
});

test("the expenses are searched and filtered, and an expense that the filters hide is not lost", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" }, ["Bob"]);
  const [alicesId, bobsId] = [participantId(group, "Alice"), participantId(group, "Bob")];
  const rows = page.getByTestId("expense");

  await api.addExpenses(group, [
    { title: "Pastéis", amountMinor: 1000, payerId: alicesId, sharedBy: [alicesId], date: "2026-03-14" },
    { title: "Tram", amountMinor: 300, payerId: bobsId, sharedBy: [bobsId], date: "2026-03-14" },
    { title: "Museum", amountMinor: 2000, payerId: bobsId, sharedBy: [alicesId, bobsId], date: "2026-02-01" },
  ]);
  await visitGroup(page, group.id);
  await expect(rows).toHaveCount(3);

  await test.step("search without the accents, on the payers too", async () => {
    await field(page, text("expenses.search")).fill("pasteis alice");
    await expect(rows).toHaveText([/Pastéis/u]);
    await field(page, text("expenses.search")).fill("");
  });

  await test.step("filter on a participant and on dates", async () => {
    await page.getByRole("button", { name: text("filters.open"), exact: true }).click();
    await dialog(page).getByRole("checkbox", { name: /^Bob/u }).click();
    await dialog(page)
      .getByRole("radio", { name: text("expenses.filters.periods.custom") })
      .click();
    await dialog(page).getByTestId("since").locator("[data-segment=year]").click();
    await page.keyboard.type("2026");
    await dialog(page).getByTestId("since").locator("[data-segment=month]").click();
    await page.keyboard.type("03");
    await dialog(page).getByTestId("since").locator("[data-segment=day]").click();
    await page.keyboard.type("01");
    await dialog(page)
      .getByRole("button", { name: countText("expenses.filters.show", 1), exact: true })
      .click();
    await expect(rows).toHaveText([/Tram/u]);
    await expect(page.getByRole("button", { name: text("filters.openActive", { count: 2 }) })).toBeVisible();
  });

  await test.step("keep the filters through an expense, a reload and another section", async () => {
    await openExpense(page, "Tram");
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await expect(rows).toHaveText([/Tram/u]);
    await page
      .getByRole("navigation", { name: text("group.sections") })
      .getByRole("link", { name: text("group.sectionNames.balance") })
      .click();
    await expect(page).toHaveURL(/\/balance\?/u);
    await page.goBack();
    await expect(rows).toHaveText([/Tram/u]);
  });

  await test.step("show an expense that they hide", async () => {
    const form = await openExpenseForm(page);

    await fillExpense(form, { title: "Old map", amount: "5", date: "2026-01-02" });
    await saveExpense(form);
    await expect(rows).toHaveText([/Tram/u]);
    await page.getByRole("button", { name: text("toasts.expenseHidden.showAll") }).click();
    await expect(rows).toHaveCount(4);
    await expect(expenseRow(page, "Old map")).toBeVisible();
  });
});
