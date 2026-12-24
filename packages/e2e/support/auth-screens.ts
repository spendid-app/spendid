import { expect } from "playwright/test";
import type { Page } from "playwright/test";
import type { Account, Credentials } from "./api";
import { REGISTRATION_CODE } from "./config";
import { linkMailedTo } from "./mails";
import { confirm, dialog, field } from "./screens";
import { newAccount } from "./test";
import { text } from "./text";

/** Values of the sign-up form; the confirmation repeats the password unless it is given. */
export type SignUpValues = Account & { readonly confirmation?: string; readonly code?: string };

/** Fills the sign-up form on screen and submits it. */
export async function submitSignUp(page: Page, values: SignUpValues): Promise<void> {
  await field(page, text("auth.fields.name")).fill(values.name);
  await field(page, text("auth.fields.email")).fill(values.email);
  await field(page, text("auth.fields.password")).fill(values.password);
  await field(page, text("auth.fields.passwordConfirmation")).fill(values.confirmation ?? values.password);

  if (values.code !== undefined) {
    await field(page, text("auth.fields.registrationCode")).fill(values.code);
  }

  await page.getByRole("button", { name: text("auth.signUp") }).click();
}

/** Fills the sign-in form on screen and submits it. */
export async function submitSignIn(page: Page, account: Credentials): Promise<void> {
  await field(page, text("auth.fields.email")).fill(account.email);
  await field(page, text("auth.fields.password")).fill(account.password);
  await page.getByRole("button", { name: text("auth.signIn"), exact: true }).click();
}

/** Registers an account with the code of the server by invitation, whose address is still to confirm. */
export async function registerUnconfirmed(page: Page, name: string): Promise<Account> {
  const account = newAccount(name);

  await page.goto("/sign-up");
  await submitSignUp(page, { ...account, code: REGISTRATION_CODE });
  await expect(page.getByTestId("confirm-email")).toBeVisible();

  return account;
}

/** Registers an account with the code of the server by invitation, and opens the link of its first e-mail. */
export async function registerConfirmed(page: Page, name: string): Promise<Account> {
  const account = await registerUnconfirmed(page, name);

  await page.goto(await linkMailedTo(account.email));

  return account;
}

/** Fills the form that changes the password and submits it. */
export async function submitPasswordChange(
  page: Page,
  current: string,
  next: string,
  confirmation = next,
): Promise<void> {
  const form = dialog(page);

  await field(form, text("account.currentPassword")).fill(current);
  await field(form, text("auth.fields.newPassword")).fill(next);
  await field(form, text("auth.fields.passwordConfirmation")).fill(confirmation);
  await confirm(page);
}

/** Signs out from the account menu. */
export async function signOut(page: Page): Promise<void> {
  await page.locator("[data-account-menu]").click();
  await page.getByRole("menuitem", { name: text("nav.signOut") }).click();
}
