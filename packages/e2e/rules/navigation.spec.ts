import type { Page } from "playwright/test";
import { LAPTOP_WINDOW, SERVER_INFO_REQUEST, UNKNOWN_ID } from "../support/config";
import {
  dialog,
  editOpenExpense,
  expenseRow,
  openExpenseForm,
  openSection,
  stateHeading,
  visitGroup,
} from "../support/screens";
import type { GroupSection } from "../support/screens";
import { expect, prepareDinner, test } from "../support/test";
import { text } from "../support/text";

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

/** How far the content of the window goes past its bottom, in CSS pixels, asked in the page. */
function windowOverflow(): number {
  return document.documentElement.scrollHeight - document.documentElement.clientHeight;
}

test("the banner of an outdated application leaves the whole shell in the window", async ({ alice }) => {
  const { page } = alice;

  await page.route(SERVER_INFO_REQUEST, async (route) => {
    const response = await route.fetch();

    await route.fulfill({ response, json: { ...(await response.json()), version: "999.0.0" } });
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(text("errors.outdated"));
  await expect(page.locator("[data-account-menu]")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(windowOverflow)).toBe(0);
});

test("a visitor reads that an address does not exist, without having to sign in", async ({ page }) => {
  await page.goto("/there-is-nothing-here");
  await expect(stateHeading(page, text("notFound.title"))).toBeVisible();
  await expect(page).toHaveURL(/\/there-is-nothing-here$/u);
});

test("an unknown section of a group says that the page does not exist", async ({ alice }) => {
  const { page } = alice;
  const { group } = await prepareDinner(alice);

  await page.goto(`/groups/${group.id}/nothing`);
  await expect(stateHeading(page, text("notFound.title"))).toBeVisible();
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
  await editOpenExpense(page);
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
