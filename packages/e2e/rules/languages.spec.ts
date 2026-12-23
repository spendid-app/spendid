import { dialog, expenseRow, field, fillExpense, visitGroup } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import { text } from "../support/text";

/** Spaces that French puts in numbers, which look the same and are not. */
const SPACES = /[\u00A0\u202F]/gu;

test.describe("in a French browser", () => {
  test.use({ locale: "fr-FR" });

  test("the page is French, with the amounts and the dates of France", async ({ alice }) => {
    const { page, api } = alice;
    const group = await prepareGroup(alice, { title: "Lisbonne" }, ["Bob"]);
    const alicesId = participantId(group, "Alice");

    await api.addExpenses(group, [
      { title: "Location", amountMinor: 123_456, payerId: alicesId, sharedBy: [alicesId] },
    ]);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr-FR");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vue d’ensemble");
    await visitGroup(page, group.id);

    const row = expenseRow(page, "Location");

    await expect(row).toBeVisible();
    expect((await row.innerText()).replaceAll(SPACES, " ")).toContain("1 234,56 €");
    await expect(page.getByText(/14 mars/u).first()).toBeVisible();
  });

  test("an amount is typed with a comma", async ({ alice }) => {
    const { page, api } = alice;
    const group = await prepareGroup(alice, { title: "Lisbonne" }, ["Bob"]);

    await page.goto(`/groups/${group.id}/expenses/new`);
    await fillExpense(dialog(page), { title: "Café", amount: "1234,56" });
    await dialog(page).getByTestId("save").click();
    await expect(expenseRow(page, "Café")).toBeVisible();
    await expect.poll(async () => (await api.storedExpenses(group.id)).at(0)?.amountMinor).toBe(123_456);
  });
});

test.describe("in a browser whose language spendid does not have", () => {
  test.use({ locale: "ja-JP" });

  test("the page is in English", async ({ alice }) => {
    await alice.page.goto("/");
    await expect(alice.page.locator("html")).toHaveAttribute("lang", "en-US");
    await expect(alice.page.getByText(text("home.emptyTitle"))).toBeVisible();
    await alice.page.goto("/groups/new");
    await expect(field(dialog(alice.page), text("groupForm.fields.title"))).toBeVisible();
  });
});
