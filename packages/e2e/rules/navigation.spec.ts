import type { Page } from "playwright/test";
import { LAPTOP_WINDOW } from "../support/config";
import { dialog, expenseRow, openExpenseForm, openSection, visitGroup } from "../support/screens";
import type { GroupSection } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

/** Identifier that no group and no expense has. */
const UNKNOWN_ID = "01a2a4df-0000-7000-8000-000000000000";

type SharedDinner = { readonly group: PreparedGroup; readonly dinner: string };

/** Group of Alice with one dinner, and the address of that dinner. */
async function prepareDinner(alice: Person): Promise<SharedDinner> {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const [id = ""] = await alice.api.addExpenses(group, [
    {
      title: "Dinner",
      amountMinor: 9000,
      payerId: participantId(group, "Alice"),
      sharedBy: [...group.participants.values()],
    },
  ]);

  return { group, dinner: `/groups/${group.id}/expenses/${id}` };
}

/** What shows that a section is on screen. */
async function expectSection(page: Page, section: GroupSection): Promise<void> {
  const landmarks: Record<GroupSection, () => Promise<void>> = {
    expenses: async () => await expect(page.getByTestId("expense")).toHaveCount(1),
    balance: async () => await expect(page.getByTestId("balances")).toBeVisible(),
    stats: async () => await expect(page.getByText(text("states.notAvailable"))).toBeVisible(),
    activity: async () => await expect(page.getByText(text("states.notAvailable"))).toBeVisible(),
    participants: async () => await expect(page.getByTestId("participant")).toHaveCount(3),
    settings: async () => await expect(page.getByTestId("group-settings")).toBeVisible(),
  };

  await landmarks[section]();
}

const SECTIONS = ["expenses", "balance", "stats", "activity", "participants", "settings"] as const;

for (const section of SECTIONS) {
  test(`the address of the section "${section}" opens it, and so does a reload`, async ({ alice }) => {
    const { group } = await prepareDinner(alice);

    await visitGroup(alice.page, group.id, section);
    await expectSection(alice.page, section);
    await alice.page.reload();
    await expectSection(alice.page, section);
    await expect(alice.page).toHaveURL(new RegExp(`/${section}$`, "u"));
  });
}

test("a laptop shows one section at a time, under tabs", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await page.setViewportSize(LAPTOP_WINDOW);
  await visitGroup(page, group.id);
  await expectSection(page, "expenses");

  for (const section of ["balance", "participants", "settings"] as const) {
    await openSection(page, section);
    await expectSection(page, section);
    await expect(page.getByTestId("expense")).toHaveCount(0);
  }

  await page.goBack();
  await expectSection(page, "participants");
});

test("an address that does not exist leads somewhere", async ({ alice }) => {
  const { page } = alice;

  await page.goto("/there-is-nothing-here");
  await expect(page.getByRole("link").or(page.getByRole("button")).first()).toBeVisible();
});

test("an unknown section of a group leads somewhere", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await page.goto(`/groups/${group.id}/nothing`);
  await expect(page.getByRole("link").or(page.getByRole("button")).first()).toBeVisible();
});

test("a group that does not exist says it is not available", async ({ alice }) => {
  await visitGroup(alice.page, UNKNOWN_ID);
  await expect(alice.page.getByText(text("sync.gone"))).toBeVisible();
});

test("the address of a group cut in the middle says it is not available", async ({ alice }) => {
  await visitGroup(alice.page, UNKNOWN_ID.slice(0, 20));
  await expect(alice.page.getByText(text("sync.gone"))).toBeVisible();
});

test("a group of someone else says it is not available", async ({ alice, newPerson }) => {
  const { group } = await prepareDinner(alice);
  const eve = await newPerson("Eve");

  await visitGroup(eve.page, group.id);
  await expect(eve.page.getByText(text("sync.gone"))).toBeVisible();
  await expect(eve.page.getByText("Lisbon")).toHaveCount(0);
});

test("the address of an expense opens it over the group", async ({ alice }) => {
  const { page } = alice;
  const { group, dinner } = await prepareDinner(alice);

  await page.goto(dinner);
  await expect(dialog(page)).toContainText("Dinner");
  await page.reload();
  await expect(dialog(page)).toContainText("Dinner");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/expenses$`, "u"));
  await expect(expenseRow(page, "Dinner")).toBeVisible();
});

test("the address of the edition of an expense opens its form", async ({ alice }) => {
  const { page } = alice;
  const { dinner } = await prepareDinner(alice);

  await page.goto(`${dinner}/edit`);
  await expect(dialog(page).getByTestId("save")).toHaveText(text("expenseForm.save"));
});

test("an expense that does not exist says it is not available", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await page.goto(`/groups/${group.id}/expenses/${UNKNOWN_ID}`);
  await expect(dialog(page)).toContainText(text("expense.gone"));
  await page.keyboard.press("Escape");
  await expect(expenseRow(page, "Dinner")).toBeVisible();
});

test("the Back button closes the form, then the expense, then leaves the group", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "Lisbon" }).click();
  await page.getByRole("link", { name: "Dinner" }).click();
  await dialog(page)
    .getByRole("link", { name: text("expense.edit") })
    .click();
  await expect(page).toHaveURL(/\/edit$/u);
  await page.goBack();
  await expect(dialog(page).getByRole("link", { name: text("expense.edit") })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/expenses$`, "u"));
  await page.goBack();
  await expect(page).toHaveURL(/\/$/u);
});

test("the Forward button opens again the form that Back closed", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await visitGroup(page, group.id);
  await openExpenseForm(page);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goForward();
  await expect(dialog(page).getByTestId("save")).toBeVisible();
});

test("the address of a new expense opens an empty form", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await page.goto(`/groups/${group.id}/expenses/new`);
  await expect(dialog(page).getByTestId("save")).toBeVisible();
  await expect(dialog(page)).toContainText(text("expense.new"));
});
