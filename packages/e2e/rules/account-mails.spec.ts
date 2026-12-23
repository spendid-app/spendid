import type { Page } from "playwright/test";
import { submitSignIn, submitSignUp } from "../support/auth-screens";
import { REGISTRATION_CODE } from "../support/config";
import { linkMailedTo, mailsTo } from "../support/mails";
import { field } from "../support/screens";
import { expect, newAccount, test } from "../support/test";
import type { Account } from "../support/test";
import { text } from "../support/text";

const NEW_PASSWORD = "another long password";

test.use({ serverName: "invite" });

/** Registers an account and opens the link of its first e-mail. */
async function registerConfirmed(page: Page, name: string): Promise<Account> {
  const account = newAccount(name);

  await page.goto("/sign-up");
  await submitSignUp(page, { ...account, code: REGISTRATION_CODE });
  await expect(page.getByTestId("confirm-email")).toBeVisible();
  await page.goto(await linkMailedTo(account.email));

  return account;
}

async function askForReset(page: Page, email: string): Promise<void> {
  await page.goto("/forgot-password");
  await field(page, text("auth.fields.email")).fill(email);
  await page.getByRole("button", { name: text("auth.sendResetLink") }).click();
  await expect(page.getByTestId("reset-sent")).toBeVisible();
}

async function submitNewPassword(page: Page, password: string): Promise<void> {
  await field(page, text("auth.fields.newPassword")).fill(password);
  await field(page, text("auth.fields.passwordConfirmation")).fill(password);
  await page.getByRole("button", { name: text("auth.setPassword") }).click();
}

test("an account signs in only once its address is confirmed", async ({ page }) => {
  const account = newAccount("Alice");

  await page.goto("/sign-up");
  await submitSignUp(page, { ...account, code: REGISTRATION_CODE });
  await expect(page.getByTestId("confirm-email")).toBeVisible();
  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.emailNotVerified"));

  await page.goto(await linkMailedTo(account.email));
  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("a forgotten password is replaced with the link of the e-mail, which works once", async ({ page }) => {
  const account = await registerConfirmed(page, "Alice");

  await page.context().clearCookies();
  await askForReset(page, account.email);

  const link = await linkMailedTo(account.email, 1);

  await page.goto(link);
  await submitNewPassword(page, NEW_PASSWORD);
  await expect(page.getByTestId("reset-done")).toBeVisible();

  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.wrongCredentials"));
  await submitSignIn(page, { ...account, password: NEW_PASSWORD });
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();

  await page.goto(link);
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.invalidToken"));
  await expect(page.getByRole("link", { name: text("auth.requestNewLink") })).toBeVisible();
});

test("a reset signs out the other devices", async ({ page, openDevice }) => {
  const account = await registerConfirmed(page, "Alice");
  const other = await openDevice();

  await other.api.signIn(account);
  await other.page.goto("/");
  await expect(other.page.getByText(text("home.emptyTitle"))).toBeVisible();

  await page.context().clearCookies();
  await askForReset(page, account.email);
  await page.goto(await linkMailedTo(account.email, 1));
  await submitNewPassword(page, NEW_PASSWORD);
  await expect(page.getByTestId("reset-done")).toBeVisible();

  await other.page.reload();
  await expect(other.page).toHaveURL(/\/sign-in/u);
});

test("a forged reset link is refused when the password is sent", async ({ page }) => {
  await page.goto("/reset-password?token=forged");
  await submitNewPassword(page, NEW_PASSWORD);
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.invalidToken"));
});

test("a reset link without its token is refused at once", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.invalidToken"));
});

test("an unknown address gets the same answer, and no e-mail", async ({ page }) => {
  const { email } = newAccount("Nobody");

  await askForReset(page, email);
  // The e-mail of a later request, once received, proves that this one would have been received too.
  const account = newAccount("Alice");

  await page.goto("/sign-up");
  await submitSignUp(page, { ...account, code: REGISTRATION_CODE });
  await linkMailedTo(account.email);
  expect(await mailsTo(email)).toEqual([]);
});

test.describe("on a server without e-mail", () => {
  test.use({ serverName: "open" });

  test("a forgotten password is sent to the administrator", async ({ page }) => {
    await page.goto("/forgot-password");
    await expect(page.getByTestId("no-emails")).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await page.getByTestId("back-to-sign-in").click();
    await expect(page).toHaveURL(/\/sign-in/u);
  });
});
