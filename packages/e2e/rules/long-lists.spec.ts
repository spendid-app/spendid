import type { Locator, Page } from "playwright/test";
import { dialog, expenseRow, field, fillExpense, visitGroup } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

const EXPENSE_COUNT = 300;

const PARTICIPANT_COUNT = 40;

function numbered(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix} ${String(index + 1).padStart(3, "0")}`);
}

/** Year of the first expenses: with ten a year, the last ones are old enough to be grouped by year on any day. */
const FIRST_YEAR = 1990;

/** Day of an expense, ten a year, the first ones the oldest, so that a long list has many headings. */
function dayOf(index: number): string {
  return `${FIRST_YEAR + Math.floor(index / 10)}-06-15`;
}

async function prepareManyExpenses(alice: Person): Promise<PreparedGroup> {
  const group = await prepareGroup(alice, { title: "Long trip" }, ["Bob"]);

  await alice.api.addExpenses(
    group,
    numbered("Expense", EXPENSE_COUNT).map((title, index) => ({
      title,
      date: dayOf(index),
      amountMinor: 1000,
      payerId: participantId(group, "Alice"),
      sharedBy: [...group.participants.values()],
    })),
  );

  return group;
}

/** Turns the wheel over the list until an expense is drawn: a step longer than the list may go past it. */
async function scrollTo(page: Page, title: string, step: number): Promise<void> {
  await page.getByTestId("expense").first().hover();
  await expect(async () => {
    await page.mouse.wheel(0, step);
    await expect(expenseRow(page, title)).toBeInViewport({ timeout: 100 });
  }).toPass({ intervals: [50] });
}

test("hundreds of expenses scroll from the newest to the oldest, and Back returns to the same place", async ({
  alice,
}) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);

  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeVisible();
  // The list draws only the rows around the window.
  expect(await page.getByTestId("expense").count()).toBeLessThan(EXPENSE_COUNT / 2);
  await scrollTo(page, "Expense 001", 3000);
  await page.getByRole("link", { name: "Expense 001" }).click();
  await expect(dialog(page)).toContainText("Expense 001");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(expenseRow(page, "Expense 001")).toBeInViewport();
  await scrollTo(page, "Expense 300", -3000);
});

/** Whether nothing covers what has the focus, asked in the page. */
function isFocusedOnTop(): boolean {
  const focused = document.activeElement;

  if (focused === null) {
    return false;
  }

  const { left, top, height } = focused.getBoundingClientRect();
  const drawn = document.elementFromPoint(left + 2, top + height / 2);

  return drawn !== null && (focused.contains(drawn) || drawn.contains(focused));
}

test("the search stays in sight down a long list, and shows what it finds from the top", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);
  const search = field(page, text("expenses.search"));

  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeVisible();
  await scrollTo(page, "Expense 001", 3000);
  await expect(search).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await expect(expenseRow(page, "Expense 001")).toBeInViewport();
  await search.fill("expense 2");
  await expect(expenseRow(page, "Expense 300")).toHaveCount(0);
  await expect(expenseRow(page, "Expense 299")).toBeInViewport({ ratio: 1 });
});

test("a row that takes the focus on the way up is never under what stays at the top", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);

  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeVisible();
  await scrollTo(page, "Expense 200", 500);
  await expenseRow(page, "Expense 200").getByRole("link").focus();

  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press("Shift+Tab");
    await expect
      .poll(async () => await page.evaluate(isFocusedOnTop), {
        message: `What has the focus after ${press + 1} presses.`,
      })
      .toBe(true);
  }
});

/** The expense that has the focus. */
function focusedExpense(page: Page): Locator {
  return page.getByTestId("expense").filter({ has: page.locator(":focus") });
}

/** Position in the whole table of the first expense drawn. */
async function firstDrawnRow(page: Page): Promise<number> {
  return Number(await page.getByTestId("expense").first().getAttribute("aria-rowindex"));
}

/** Holds a key down, which the browser then repeats. */
async function holdKey(page: Page, key: string, times: number): Promise<void> {
  for (let press = 0; press < times; press += 1) {
    await page.keyboard.down(key);
  }

  await page.keyboard.up(key);
}

/** Checks that the whole row with the focus is in sight, and that nothing covers it. */
async function expectFocusInSight(page: Page): Promise<void> {
  await expect(focusedExpense(page)).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => await page.evaluate(isFocusedOnTop)).toBe(true);
}

test("the arrows go past the rows drawn, always in sight, and Delete acts on the row that has the focus", async ({
  alice,
}) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);

  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeVisible();

  const drawnCount = await page.getByTestId("expense").count();

  await holdKey(page, "ArrowDown", drawnCount * 2);
  await expect(expenseRow(page, "Expense 300")).toHaveCount(0);
  await expectFocusInSight(page);
  await holdKey(page, "ArrowUp", drawnCount);
  await expectFocusInSight(page);

  const title = await focusedExpense(page).getByRole("link").innerText();

  await page.keyboard.press("Delete");
  await expect(dialog(page)).toContainText(title);
});

test("the arrows never hide the row that has the focus in a window too low for a whole row", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);

  // A window of 1280 by 1024 zoomed four times.
  await page.setViewportSize({ width: 320, height: 256 });
  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeAttached();

  for (let press = 0; press < 3; press += 1) {
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => await page.evaluate(isFocusedOnTop)).toBe(true);
  }

  const title = await focusedExpense(page)
    .getByText(/^Expense \d+$/u)
    .innerText();

  await page.keyboard.press("Delete");
  await expect(dialog(page)).toContainText(title);
});

test("Delete spares an expense scrolled out of sight, and the keys go on scrolling and moving from there", async ({
  alice,
}) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);

  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expectFocusInSight(page);
  await page.getByTestId("expense").first().hover();
  // Far enough to hide the row, and not to take it away.
  await page.mouse.wheel(0, 300);
  await expect(focusedExpense(page)).not.toBeInViewport();
  await page.keyboard.press("Delete");
  // An open dialog would keep these keys from the list.
  await expect(async () => {
    await page.keyboard.press("PageDown");
    expect(await firstDrawnRow(page)).toBeGreaterThan(100);
  }).toPass();
  await expect(focusedExpense(page)).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expectFocusInSight(page);
});

test("the heading at the top of the list is drawn over the rows only once they scroll under it", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareManyExpenses(alice);
  const stuck = page.getByTestId("stuck-period");

  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Expense 300")).toBeVisible();
  // Two copies would come apart where the browser lets the list bounce.
  await expect(stuck).toBeHidden();
  await scrollTo(page, "Expense 280", 300);
  await expect(stuck).toBeVisible();
  await scrollTo(page, "Expense 300", -3000);
  await expect(stuck).toBeHidden();
});

test("the balances add up hundreds of expenses", async ({ alice }) => {
  const group = await prepareManyExpenses(alice);

  await visitGroup(alice.page, group.id, "balance");
  await expect(alice.page.getByTestId("balances")).toContainText("+€1,500.00");
});

test("an expense is shared by dozens of participants to the cent", async ({ alice }) => {
  const { page, api } = alice;
  const names = numbered("Friend", PARTICIPANT_COUNT - 1);
  const group = await prepareGroup(alice, { title: "Festival" }, names);

  await page.goto(`/groups/${group.id}/expenses/new`);

  const form = dialog(page);

  await expect(form.getByTestId("share-row")).toHaveCount(PARTICIPANT_COUNT);
  await fillExpense(form, { title: "Tickets", amount: "100.01" });
  // Who gets the cent that remains depends on the identifiers of the participants, which are random.
  await expect
    .poll(async () => (await form.getByTestId("share").allTextContents()).toSorted())
    .toEqual([...Array.from({ length: PARTICIPANT_COUNT - 1 }, () => "€2.50"), "€2.51"]);
  await form.getByTestId("save").click();
  await expect(expenseRow(page, "Tickets")).toBeVisible();
  await expect
    .poll(async () => {
      const [expense] = await api.storedExpenses(group.id);

      return expense?.shares.reduce((sum, share) => sum + share.shareMinor, 0);
    })
    .toBe(10_001);
});
