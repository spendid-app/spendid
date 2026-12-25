import type { Page } from "playwright/test";
import { signOut, submitSignIn, submitSignUp } from "../support/auth-screens";
import { PRIVATE_HOST, PRIVATE_NETWORK } from "../support/config";
import {
  dialog,
  expenseRow,
  field,
  fillExpense,
  groupHeading,
  openExpenseForm,
  returnToWindow,
  saveExpense,
} from "../support/screens";
import { expect, newAccount, test } from "../support/test";
import { text } from "../support/text";

test.use({ serverName: "network", launchOptions: PRIVATE_NETWORK });

/** What a browser gives a page of a secure origin only. */
type SecureFeatures = { readonly secure: boolean; readonly locks: boolean; readonly clipboard: boolean };

async function secureFeaturesOf(page: Page): Promise<SecureFeatures> {
  return await page.evaluate(() => ({
    secure: window.isSecureContext,
    locks: "locks" in navigator,
    clipboard: "clipboard" in navigator,
  }));
}

/** Creates the group "Lisbon" from the screens: the API helper does not reach the address of the private network. */
async function createGroup(page: Page): Promise<void> {
  await page.goto("/groups/new");

  const form = dialog(page);

  await expect(field(form, text("groupForm.participantName", { number: 1 }))).not.toHaveValue("");
  await field(form, text("groupForm.fields.title")).fill("Lisbon");
  await form.getByTestId("create-group").click();
  await expect(groupHeading(page, "Lisbon")).toBeVisible();
}

async function signUpAt(page: Page, name: string): Promise<void> {
  await page.goto("/sign-up");
  await submitSignUp(page, newAccount(name));
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
}

test("a new account signs up, stays signed in, then signs in again", async ({ page }) => {
  const account = newAccount("Alice");

  await page.goto("/sign-up");
  expect(await secureFeaturesOf(page)).toEqual({ secure: false, locks: false, clipboard: false });
  await submitSignUp(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  expect(await page.context().cookies()).toMatchObject([{ secure: false, httpOnly: true, sameSite: "Lax" }]);

  await page.reload();
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();

  await signOut(page);
  await submitSignIn(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("two tabs that write to the same group at once both keep every expense", async ({ page }) => {
  await signUpAt(page, "Alice");
  await createGroup(page);

  const otherTab = await page.context().newPage();

  await otherTab.goto(page.url());
  await expect(groupHeading(otherTab, "Lisbon")).toBeVisible();

  const forms = [await openExpenseForm(page), await openExpenseForm(otherTab)] as const;

  await fillExpense(forms[0], { title: "Taxi", amount: "10" });
  await fillExpense(forms[1], { title: "Dinner", amount: "20" });
  await Promise.all(forms.map(saveExpense));

  for (const tab of [page, otherTab]) {
    await returnToWindow(tab);
    await expect(tab.getByTestId("expense")).toHaveCount(2);
    await tab.reload();
    await expect(expenseRow(tab, "Taxi")).toHaveCount(1);
    await expect(expenseRow(tab, "Dinner")).toHaveCount(1);
  }
});

test("the invitation link is copied, and what the browser cannot do is not offered", async ({ page }) => {
  await signUpAt(page, "Alice");
  await createGroup(page);
  await page.goto(`${page.url()}?dialog=invite`);

  const invitation = dialog(page);
  const link = await invitation.getByTestId("invitation-link").inputValue();

  await expect(invitation.getByTestId("copy-qr")).toHaveCount(0);
  await expect(invitation.getByTestId("share-qr")).toHaveCount(0);
  await expect(invitation.getByTestId("share-invitation")).toHaveCount(0);
  await invitation.getByTestId("copy-invitation").click();
  await expect(invitation.getByTestId("copy-invitation")).toHaveText(text("invitation.copied"));

  await page.evaluate(() => {
    document.execCommand = (): boolean => false;
  });
  await invitation.getByTestId("copy-invitation").click();
  await expect(page.getByText(text("invitation.copyByHandOverHttp"), { exact: true })).toBeVisible();

  await page.goto("/join");
  await dialog(page).getByTestId("invitation-link").focus();
  await page.keyboard.press("ControlOrMeta+V");
  await expect(dialog(page).getByTestId("invitation-link")).toHaveValue(link);
});

test("a page at another address than that of the server says so", async ({ page, origin }) => {
  const otherAddress = origin.replace(PRIVATE_HOST, "localhost");

  await page.goto(`${otherAddress}/sign-in`);
  await submitSignIn(page, newAccount("Alice"));
  await expect(page.getByTestId("auth-failure")).toContainText(text("errors.codes.originNotAllowed"));
  await expect(page.getByTestId("auth-failure")).toContainText(otherAddress);
});

test.describe("on a server set up for HTTPS", () => {
  test.use({ serverName: "secured" });

  test("a session that the browser refused is explained", async ({ page }) => {
    await page.goto("/sign-up");
    await submitSignUp(page, newAccount("Alice"));

    await expect(page).toHaveURL(/\/sign-in/u);
    await expect(page.getByRole("alert").filter({ hasText: text("errors.sessionNotKept") })).toContainText(
      text("errors.sessionNeedsHttps"),
    );
    expect(await page.context().cookies()).toEqual([]);
  });
});
