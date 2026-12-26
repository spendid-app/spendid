import type { Locator, Page } from "playwright/test";
import { signOut, submitSignIn } from "../support/auth-screens";
import { MUTATION_REQUESTS, SIGN_OUT_REQUEST } from "../support/config";
import { expireSessions } from "../support/database";
import {
  confirm,
  dialog,
  expenseRow,
  field,
  fillExpense,
  groupHeading,
  openExpenseForm,
  returnToWindow,
  saveExpense,
  visitGroup,
} from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import { countText, text } from "../support/text";

function lostSessionMessage(page: Page): Locator {
  return page.getByText(text("toasts.sessionLost.title"), { exact: true });
}

test("a first visit opens the sign-in page, without a word of a lost session", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/u);
  await expect(page.getByRole("button", { name: text("auth.signIn"), exact: true })).toBeVisible();
  await expect(lostSessionMessage(page)).toHaveCount(0);
});

test("a browser whose account signed out is a new visitor again", async ({ alice }) => {
  const { page } = alice;

  await page.goto("/");
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/u);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in\?/u);
  await expect(lostSessionMessage(page)).toHaveCount(0);
});

test("a session that expired opens the sign-in page, says so, then the same page again", async ({
  alice,
  serverName,
}) => {
  const { page, account } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id, "participants");
  await expect(page.getByTestId("participant")).toHaveCount(3);
  await expireSessions(serverName, account.email);
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\?/u);
  await expect(lostSessionMessage(page)).toBeVisible();
  await submitSignIn(page, account);
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/participants$`, "u"));
  await expect(page.getByTestId("participant")).toHaveCount(3);
});

test("an expense saved after the session was lost is sent once signed in again", async ({ alice }) => {
  const { page, account, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id);

  const form = await openExpenseForm(page);

  await fillExpense(form, { title: "Dinner", amount: "12" });
  await page.context().clearCookies();
  await form.getByTestId("save").click();
  await expect(page).toHaveURL(/\/sign-in/u);
  await submitSignIn(page, account);
  await expect(page.getByTestId("expense")).toContainText("Dinner");
  await expect.poll(async () => (await api.readGroup(group.id)).changeSeq).toBeGreaterThan(group.changeSeq + 2);
});

test("another account of the group never sends the expense saved after the session was lost", async ({
  alice,
  newPerson,
}) => {
  const { page } = alice;
  const bob = await newPerson("Bob");
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  const { changeSeq } = await bob.api.readGroup(group.id);

  await visitGroup(page, group.id);

  const form = await openExpenseForm(page);

  await fillExpense(form, { title: "Secret of Alice", amount: "12" });
  await page.context().clearCookies();
  await form.getByTestId("save").click();
  await expect(page).toHaveURL(/\/sign-in/u);
  await submitSignIn(page, bob.account);
  await expect(groupHeading(page, "Lisbon")).toBeVisible();
  await visitGroup(page, group.id);
  await expect(groupHeading(page, "Lisbon")).toBeVisible();
  await expect(page.getByText("Secret of Alice")).toHaveCount(0);
  expect((await bob.api.readGroup(group.id)).changeSeq).toBe(changeSeq);
});

test("a tab left open forgets its account once another one signs in elsewhere", async ({ alice, newPerson }) => {
  const { page } = alice;
  const bob = await newPerson("Bob");
  const group = await prepareGroup(alice, { title: "Secret of Alice" });

  await visitGroup(page, group.id);
  await expect(groupHeading(page, "Secret of Alice")).toBeVisible();

  const otherTab = await page.context().newPage();

  await otherTab.goto("/sign-in");
  await submitSignIn(otherTab, bob.account);
  await expect(otherTab.getByText(text("home.emptyTitle"))).toBeVisible();
  await returnToWindow(page);
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  await expect(page.getByText("Secret of Alice")).toHaveCount(0);
});

test("a form left open closes once another account opens the group beside it", async ({ alice, newPerson }) => {
  const { page } = alice;
  const bob = await newPerson("Bob");
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  const { changeSeq } = await bob.api.readGroup(group.id);

  await visitGroup(page, group.id);

  const form = await openExpenseForm(page);

  await fillExpense(form, { title: "Secret of Alice", amount: "12" });

  const otherWindow = await page.context().newPage();

  await otherWindow.goto("/sign-in");
  await submitSignIn(otherWindow, bob.account);
  await expect(otherWindow).toHaveURL(/\/$/u);
  await visitGroup(otherWindow, group.id);
  await expect(groupHeading(otherWindow, "Lisbon")).toBeVisible();
  /* Both windows are in view: nothing tells the first one that the user came back to it. */
  await expect(page).toHaveURL(/\/$/u);
  await expect(form).toHaveCount(0);
  await visitGroup(otherWindow, group.id);
  await expect(groupHeading(otherWindow, "Lisbon")).toBeVisible();
  await expect(otherWindow.getByText("Secret of Alice")).toHaveCount(0);
  expect((await bob.api.readGroup(group.id)).changeSeq).toBe(changeSeq);
});

test("a page left open creates no group for the account that signed in after it", async ({ alice, newPerson }) => {
  const { page } = alice;
  const bob = await newPerson("Bob");

  await page.goto("/groups/new");

  const form = dialog(page);

  /* The form names its first participant after the account of the page, once it is read. */
  await expect(field(form, text("groupForm.participantName", { number: 1 }))).not.toHaveValue("");
  await field(form, text("groupForm.fields.title")).fill("Secret of Alice");

  const otherWindow = await page.context().newPage();

  await otherWindow.goto("/sign-in");
  await submitSignIn(otherWindow, bob.account);
  await expect(otherWindow).toHaveURL(/\/$/u);
  await form.getByRole("button", { name: text("groupForm.submit"), exact: true }).click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  expect(await bob.api.groupIds()).toEqual([]);
});

test("signing out leaves nothing of the account behind the back button", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id);
  await expect(groupHeading(page, "Lisbon")).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/u);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/u);
  await expect(page.getByText("Lisbon")).toHaveCount(0);
});

test("signing out asks first when an expense was never sent, and keeps it until the answer", async ({ alice }) => {
  const { page, account } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await page.route(MUTATION_REQUESTS, async (route) => await route.abort());
  await visitGroup(page, group.id);
  const form = await openExpenseForm(page);

  await fillExpense(form, { title: "Dinner", amount: "12" });
  await saveExpense(form);
  await signOut(page);
  await expect(dialog(page)).toContainText(countText("signOut.title", 1));
  await dialog(page)
    .getByRole("button", { name: text("participants.cancel") })
    .click();
  await expect(page.locator("[data-account-menu]")).toBeFocused();
  await expect(expenseRow(page, "Dinner")).toBeVisible();
  await signOut(page);
  await confirm(page);
  await expect(page).toHaveURL(/\/sign-in$/u);
  await page.unroute(MUTATION_REQUESTS);
  await submitSignIn(page, account);
  await expect(page).toHaveURL(/\/$/u);
  await visitGroup(page, group.id);
  await expect(page.getByText(text("expenses.emptyTitle"))).toBeVisible();
});

test("a page that signs out stays out of reach until a slow server answers", async ({ alice }) => {
  const { page, account } = alice;
  const answered = Promise.withResolvers<void>();
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await page.route(SIGN_OUT_REQUEST, async (route) => {
    await answered.promise;
    await route.continue();
  });
  await visitGroup(page, group.id);
  await page.goto("/");
  await signOut(page);

  const waiting = page.getByRole("dialog", { name: text("signOut.pending") });

  await expect(waiting).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(waiting).toBeVisible();
  await expect(page).toHaveURL(/\/$/u);
  answered.resolve();
  await expect(page).toHaveURL(/\/sign-in$/u);
  await submitSignIn(page, account);
  await expect(page.getByRole("main").getByRole("link", { name: "Lisbon" })).toBeVisible();
});

test("the next account of the same browser sees nothing of the previous one", async ({ alice, newPerson }) => {
  const { page } = alice;
  const bob = await newPerson("Bob");

  await prepareGroup(alice, { title: "Secret of Alice" });
  await page.goto("/");
  await expect(page.getByText("Secret of Alice").first()).toBeVisible();
  await signOut(page);
  await submitSignIn(page, bob.account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  await expect(page.getByText("Secret of Alice")).toHaveCount(0);
});
