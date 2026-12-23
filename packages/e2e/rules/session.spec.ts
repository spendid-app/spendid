import { signOut, submitSignIn } from "../support/auth-screens";
import { expireSessions } from "../support/database";
import { fillExpense, openExpenseForm, visitGroup } from "../support/screens";
import { expect, prepareGroup, test } from "../support/test";
import { text } from "../support/text";

test("a visitor is sent to sign in, and told why", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/u);
  await expect(page.getByText(text("toasts.sessionLost.title"), { exact: true })).toBeVisible();
});

test("a session that expired opens the sign-in page, then the same page again", async ({ alice, serverName }) => {
  const { page, account } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id, "participants");
  await expect(page.getByTestId("participant")).toHaveCount(3);
  await expireSessions(serverName, account.email);
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\?/u);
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

test("signing out leaves nothing of the account behind the back button", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id);
  await expect(page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/u);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/u);
  await expect(page.getByText("Lisbon")).toHaveCount(0);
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
