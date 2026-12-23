import type { Page } from "playwright/test";
import { field } from "./screens";
import type { Account } from "./test";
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
export async function submitSignIn(page: Page, account: Pick<Account, "email" | "password">): Promise<void> {
  await field(page, text("auth.fields.email")).fill(account.email);
  await field(page, text("auth.fields.password")).fill(account.password);
  await page.getByRole("button", { name: text("auth.signIn"), exact: true }).click();
}

/** Signs out from the account menu. */
export async function signOut(page: Page): Promise<void> {
  await page.locator("[data-account-menu]").click();
  await page.getByRole("menuitem", { name: text("nav.signOut") }).click();
}
