import type { Page } from "playwright/test";
import { submitSignIn, submitSignUp } from "../support/auth-screens";
import { MUTATION_REQUESTS } from "../support/config";
import {
  dialog,
  editOpenExpense,
  expenseRow,
  field,
  fillExpense,
  openExpenseForm,
  refuseStorage,
  returnToWindow,
  saveExpense,
  toast,
  visitGroup,
} from "../support/screens";
import { expect, newAccount, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

/** Requests to the API of the server. */
const API = "**/v1/**";

/** Answer of a server that fails. */
const FAILURE = { status: 500, contentType: "text/html", body: "<h1>Internal Server Error</h1>" } as const;

async function openLisbon(alice: Person): Promise<PreparedGroup> {
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(alice.page, group.id);
  await expect(alice.page.getByText(text("expenses.emptyTitle"))).toBeVisible();

  return group;
}

async function addExpense(page: Page, title: string, amount: string): Promise<void> {
  const form = await openExpenseForm(page);

  await fillExpense(form, { title, amount });
  await saveExpense(form);
}

/** Titles of the expenses that the server holds, in alphabetical order. */
async function storedTitles(person: Person, group: PreparedGroup): Promise<string[]> {
  return (await person.api.storedExpenses(group.id)).map(({ title }) => title).toSorted();
}

test("the overview says that the server cannot be reached, and tries again", async ({ alice }) => {
  const { page } = alice;

  await prepareGroup(alice, { title: "Lisbon" });
  await page.route(API, async (route) => await route.abort());
  await page.goto("/");
  await expect(page.getByText(text("states.errorTitle"))).toBeVisible();
  await page.unroute(API);
  await page.getByRole("button", { name: text("states.retry") }).click();
  await expect(page.getByRole("main").getByRole("link", { name: "Lisbon" })).toBeVisible();
});

test("the overview says that the server failed, and tries again", async ({ alice }) => {
  const { page } = alice;

  await prepareGroup(alice, { title: "Lisbon" });
  await page.route(API, async (route) => await route.fulfill(FAILURE));
  await page.goto("/");
  await expect(page.getByText(text("states.errorTitle"))).toBeVisible();
  await expect(toast(page).first()).toContainText(text("errors.unexpected"));
  await page.unroute(API);
  await page.getByRole("button", { name: text("states.retry") }).click();
  await expect(page.getByRole("main").getByRole("link", { name: "Lisbon" })).toBeVisible();
});

test("a group opened for the first time without the server tries again", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await page.route(`**/v1/groups/${group.id}/**`, async (route) => await route.abort());
  await visitGroup(page, group.id);
  await expect(page.getByText(text("states.errorTitle"))).toBeVisible();
  await page.unroute(`**/v1/groups/${group.id}/**`);
  await page.getByRole("button", { name: text("states.retry") }).click();
  await expect(page.getByText(text("expenses.emptyTitle"))).toBeVisible();
});

test("a group says that the browser refuses to store data, without another error", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await refuseStorage(page);
  await visitGroup(page, group.id);
  await expect(page.getByText(text("sync.unreadable"))).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  await page.getByRole("link", { name: text("states.toOverview") }).click();
  await expect(page.getByRole("main").getByRole("link", { name: "Lisbon" })).toBeVisible();
});

test("expenses added offline show at once and are sent once when the network is back", async ({ alice }) => {
  const { page } = alice;
  const group = await openLisbon(alice);

  await page.context().setOffline(true);
  await addExpense(page, "Dinner", "12");
  await addExpense(page, "Taxi", "7.50");
  await expect(page.getByTestId("expense")).toHaveCount(2);
  await page.context().setOffline(false);
  await returnToWindow(page);
  await expect.poll(async () => await storedTitles(alice, group)).toEqual(["Dinner", "Taxi"]);
  await expect(page.getByTestId("expense")).toHaveCount(2);
});

test("changes made offline in two groups are sent from another screen when the network is back", async ({ alice }) => {
  const { page } = alice;
  const lisbon = await openLisbon(alice);
  const porto = await prepareGroup(alice, { title: "Porto" });

  await page.route(MUTATION_REQUESTS, async (route) => await route.abort());
  await addExpense(page, "Dinner", "12");
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await visitGroup(page, porto.id);
  await expect(page.getByText(text("expenses.emptyTitle"))).toBeVisible();
  await addExpense(page, "Taxi", "7.50");
  await expect(expenseRow(page, "Taxi")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("link", { name: "Porto" })).toBeVisible();
  await page.context().setOffline(true);
  await page.unroute(MUTATION_REQUESTS);
  await page.context().setOffline(false);
  await expect.poll(async () => await storedTitles(alice, lisbon)).toEqual(["Dinner"]);
  await expect.poll(async () => await storedTitles(alice, porto)).toEqual(["Taxi"]);
});

test("an expense edited then deleted offline is gone for everyone afterwards", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const alicesId = participantId(group, "Alice");

  await api.addExpenses(group, [
    { title: "Dinner", amountMinor: 900, payerId: alicesId, sharedBy: [alicesId] },
    { title: "Taxi", amountMinor: 700, payerId: alicesId, sharedBy: [alicesId] },
  ]);
  await visitGroup(page, group.id);
  await expect(page.getByTestId("expense")).toHaveCount(2);
  await page.context().setOffline(true);
  await page.getByRole("link", { name: "Dinner" }).click();
  await editOpenExpense(page);
  await fillExpense(dialog(page), { title: "Supper" });
  await dialog(page).getByTestId("save").click();
  // The detail that the form covered shows again.
  await expect(dialog(page)).toContainText("Supper");
  await dialog(page)
    .getByRole("button", { name: text("expense.delete"), exact: true })
    .click();
  await page
    .getByRole("dialog", { name: text("expense.deleteTitle", { title: "Supper" }) })
    .getByRole("button", { name: text("expense.delete"), exact: true })
    .click();
  await expect(page.getByTestId("expense")).toHaveCount(1);
  await page.context().setOffline(false);
  await returnToWindow(page);
  await expect.poll(async () => await storedTitles(alice, group)).toEqual(["Taxi"]);
  await expect(page.getByTestId("sync-notices")).toHaveCount(0);
});

test("a change that the server failed to take stays on screen and is sent after a reload", async ({ alice }) => {
  const { page } = alice;
  const group = await openLisbon(alice);

  await page.route(MUTATION_REQUESTS, async (route) => await route.fulfill(FAILURE));
  await addExpense(page, "Dinner", "12");
  await expect(page.getByText(text("toasts.changesKept.title"), { exact: true })).toBeVisible();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  expect(await storedTitles(alice, group)).toEqual([]);
  await page.unroute(MUTATION_REQUESTS);
  await page.reload();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await expect.poll(async () => await storedTitles(alice, group)).toEqual(["Dinner"]);
});

test("a change whose answer was lost is not added twice", async ({ alice }) => {
  const { page } = alice;
  const group = await openLisbon(alice);

  await page.route(MUTATION_REQUESTS, async (route) => {
    await route.fetch();
    await route.abort();
  });
  await addExpense(page, "Dinner", "12");
  await expect.poll(async () => await storedTitles(alice, group)).toEqual(["Dinner"]);
  await page.unroute(MUTATION_REQUESTS);
  await page.reload();
  await expect(page.getByTestId("expense")).toHaveCount(1);
  await addExpense(page, "Taxi", "7");
  await expect.poll(async () => await storedTitles(alice, group)).toEqual(["Dinner", "Taxi"]);
  await expect(page.getByTestId("expense")).toHaveCount(2);
  await expect(page.getByTestId("sync-notices")).toHaveCount(0);
});

test("a group cannot be created without the server, and keeps what was typed", async ({ alice }) => {
  const { page, api } = alice;

  await page.goto("/groups/new");
  await field(dialog(page), text("groupForm.fields.title")).fill("Lisbon");
  await page.context().setOffline(true);
  await dialog(page)
    .getByRole("button", { name: text("groupForm.submit"), exact: true })
    .click();
  await expect(page.getByText(text("errors.unreachable")).first()).toBeVisible();
  await expect(field(dialog(page), text("groupForm.fields.title"))).toHaveValue("Lisbon");
  await page.context().setOffline(false);
  await dialog(page)
    .getByRole("button", { name: text("groupForm.submit"), exact: true })
    .click();
  await expect(page).toHaveURL(/\/groups\/[^/]+\/expenses$/u);
  expect(await api.groupIds()).toHaveLength(1);
});

test("signing in without the server says so and keeps what was typed", async ({ alice, openDevice }) => {
  const { page } = await openDevice();

  await page.goto("/sign-in");
  await expect(field(page, text("auth.fields.email"))).toBeVisible();
  await page.context().setOffline(true);
  await submitSignIn(page, alice.account);
  await expect(page.getByTestId("auth-failure")).toHaveText(text("errors.unreachable"));
  await expect(field(page, text("auth.fields.email"))).toHaveValue(alice.account.email);
  await page.context().setOffline(false);
  await page.getByRole("button", { name: text("auth.signIn"), exact: true }).click();
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("signing up on a server that fails says so, then works", async ({ page }) => {
  const account = newAccount("Dora");

  await page.goto("/sign-up");
  await page.route("**/auth/sign-up/**", async (route) => await route.fulfill(FAILURE));
  await submitSignUp(page, account);
  await expect(page.getByTestId("auth-failure")).toBeVisible();
  await page.unroute("**/auth/sign-up/**");
  await page.getByRole("button", { name: text("auth.signUp") }).click();
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test.describe("on a server with low limits", () => {
  test.use({ serverName: "limited" });

  test("an expense over the limit of the group is refused and explained", async ({ alice }) => {
    const { page, api } = alice;
    const group = await prepareGroup(alice, { title: "Lisbon" }, ["Bob"]);
    const alicesId = participantId(group, "Alice");

    await api.addExpenses(
      group,
      ["One", "Two", "Three"].map((title) => ({
        title,
        amountMinor: 100,
        payerId: alicesId,
        sharedBy: [alicesId],
      })),
    );
    await visitGroup(page, group.id);
    await expect(page.getByTestId("expense")).toHaveCount(3);
    await addExpense(page, "Four", "4");
    await expect(page.getByTestId("sync-notices")).toContainText(text("errors.codes.limitReached"));
    await expect(expenseRow(page, "Four")).toHaveCount(0);
    await expect(page.getByTestId("expense")).toHaveCount(3);
  });
});
