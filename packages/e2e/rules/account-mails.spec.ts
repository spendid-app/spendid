import type { Page } from "playwright/test";
import { registerConfirmed, registerUnconfirmed, submitSignIn } from "../support/auth-screens";
import { NEW_PASSWORD } from "../support/config";
import { expiredLinkOf, linkMailedTo, mailsTo } from "../support/mails";
import { field } from "../support/screens";
import { expect, newAccount, test } from "../support/test";
import { text } from "../support/text";

test.use({ serverName: "invite" });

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
  const account = await registerUnconfirmed(page, "Alice");

  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await expect(page.getByTestId("auth-failure")).toContainText(text("auth.errors.emailNotVerified"));

  await page.goto(await linkMailedTo(account.email));
  await expect(page.getByTestId("email-confirmed")).toBeVisible();
  await expect(page.getByText(text("toasts.sessionLost.title"), { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: text("auth.signIn"), exact: true }).click();
  await submitSignIn(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("an expired link offers another one, which confirms the address", async ({ page, serverName }) => {
  const account = await registerUnconfirmed(page, "Alice");

  await page.goto(expiredLinkOf(await linkMailedTo(account.email), serverName));
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.invalidToken"));
  await field(page, text("auth.fields.email")).fill(account.email);
  await page.getByRole("button", { name: text("auth.sendConfirmationLink") }).click();
  await expect(page.getByTestId("confirmation-resent")).toContainText(account.email);

  await page.goto(await linkMailedTo(account.email, 1));
  await expect(page.getByTestId("email-confirmed")).toBeVisible();
  await page.getByRole("link", { name: text("auth.signIn"), exact: true }).click();
  await submitSignIn(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("an expired link offers another one while another account is signed in", async ({ page, serverName }) => {
  const waiting = await registerUnconfirmed(page, "Bob");
  const signedIn = await registerConfirmed(page, "Alice");

  await page.goto("/sign-in");
  await submitSignIn(page, signedIn);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();

  await page.goto(expiredLinkOf(await linkMailedTo(waiting.email), serverName));
  await field(page, text("auth.fields.email")).fill(waiting.email);
  await page.getByRole("button", { name: text("auth.sendConfirmationLink") }).click();
  await expect(page.getByTestId("confirmation-resent")).toContainText(waiting.email);
  await page.goto(await linkMailedTo(waiting.email, 1));
  await expect(page.getByTestId("email-confirmed")).toBeVisible();
});

test("a sign-up and a refused sign-in both send the link again", async ({ page }) => {
  const account = await registerUnconfirmed(page, "Alice");

  await page.getByTestId("resend-confirmation").click();
  await expect(page.getByTestId("resend-confirmation")).toHaveCount(0);
  await linkMailedTo(account.email, 1);

  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await page.getByTestId("resend-confirmation").click();
  await expect(page.getByTestId("confirmation-resent")).toContainText(account.email);
  await page.goto(await linkMailedTo(account.email, 2));
  await expect(page.getByTestId("email-confirmed")).toBeVisible();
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
  const account = await registerUnconfirmed(page, "Alice");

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
