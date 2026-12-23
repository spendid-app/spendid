import {
  balanceRow,
  dialog,
  expenseRow,
  field,
  fillExpense,
  isPhone,
  openExpenseForm,
  openSection,
  planRows,
  saveExpense,
} from "../support/screens";
import { expect, newAccount, test } from "../support/test";
import { text } from "../support/text";

test("a new account creates a group, adds expenses, sees the balances and reimburses", async ({ page }) => {
  const account = newAccount("Alice");

  await test.step("sign up", async () => {
    await page.goto("/");
    await page.getByTestId("to-sign-up").click();
    await field(page, text("auth.fields.name")).fill(account.name);
    await field(page, text("auth.fields.email")).fill(account.email);
    await field(page, text("auth.fields.password")).fill(account.password);
    await field(page, text("auth.fields.passwordConfirmation")).fill(account.password);
    await page.getByRole("button", { name: text("auth.signUp") }).click();
    await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  });

  await test.step("create a group", async () => {
    await page
      .getByRole("main")
      .getByRole("link", { name: text("home.create") })
      .click();

    const form = dialog(page);

    await field(form, text("groupForm.fields.title")).fill("Lisbon");

    for (const [index, name] of ["Bob", "Carol"].entries()) {
      await form.getByTestId("add-participant").click();
      await field(form, text("groupForm.participantName", { number: index + 2 })).fill(name);
    }

    await form.getByTestId("create-group").click();
    await expect(page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
    await expect(page.getByText(text("expenses.emptyTitle"))).toBeVisible();
  });

  await test.step("add two expenses", async () => {
    const dinner = await openExpenseForm(page);

    await fillExpense(dinner, { title: "Dinner", amount: "90", date: "2026-03-14" });
    await saveExpense(dinner);
    await expect(expenseRow(page, "Dinner")).toContainText("€90.00");

    const tram = await openExpenseForm(page);

    await fillExpense(tram, { title: "Tram", amount: "9.00", date: "2026-03-15", payer: "Bob" });
    await saveExpense(tram);
    await expect(expenseRow(page, "Tram")).toContainText("€9.00");
  });

  await test.step("see the balances", async () => {
    await openSection(page, "balance");
    await expect(balanceRow(page, "Alice")).toContainText("+€57.00");
    await expect(balanceRow(page, "Bob")).toContainText("-€24.00");
    await expect(balanceRow(page, "Carol")).toContainText("-€33.00");
    await expect(planRows(page)).toHaveCount(2);
  });

  await test.step("reimburse", async () => {
    await planRows(page).filter({ hasText: "Carol" }).getByTestId("mark-reimbursed").click();

    const form = dialog(page);

    await expect(field(form, text("expenseForm.fields.amount"))).toHaveValue("33.00");
    await saveExpense(form);
    await expect(planRows(page)).toHaveCount(1);
    await planRows(page).getByTestId("mark-reimbursed").click();
    await saveExpense(dialog(page));
    await expect(page.getByText(text("balance.settledTitle"))).toBeVisible();
  });

  await test.step("find everything again after a reload", async () => {
    await page.reload();
    await expect(page.getByText(text("balance.settledTitle"))).toBeVisible();

    if (await isPhone(page)) {
      await openSection(page, "expenses");
    }

    await expect(page.getByTestId("expense")).toHaveCount(4);
  });
});
