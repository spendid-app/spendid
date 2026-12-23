import { signOut, submitSignIn } from "../support/auth-screens";
import { choose, confirm, dialog, field } from "../support/screens";
import { expect, test } from "../support/test";
import { text } from "../support/text";

const NEW_PASSWORD = "another long password";

test("someone changes their name, theme, language and password, and signs in again", async ({ alice, openDevice }) => {
  const { page, account } = alice;
  const other = await openDevice();

  await other.api.signIn(account);
  await other.page.goto("/");
  await expect(other.page.getByText(text("home.emptyTitle"))).toBeVisible();

  await test.step("name", async () => {
    await page.goto("/account?tab=profile");
    await field(page, text("auth.fields.name")).fill("  Alicia 🌸 ");
    await page.getByTestId("save-profile").click();
    await expect(field(page, text("auth.fields.name"))).toHaveValue("Alicia 🌸");
    await page.reload();
    await expect(field(page, text("auth.fields.name"))).toHaveValue("Alicia 🌸");
  });

  await test.step("theme and language", async () => {
    await page.goto("/account?tab=preferences");
    await choose(page, page.getByTestId("theme"), text("nav.themes.dark"));
    await expect(page.locator("html")).toHaveClass(/dark/u);
    await choose(page, page.getByTestId("language"), "Français");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr-FR");
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/u);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr-FR");
    await choose(page, page.getByTestId("language"), "English");
    await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  });

  await test.step("password", async () => {
    await page.goto("/account?tab=account");
    await page.getByTestId("change-password").click();

    const form = dialog(page);

    await field(form, text("account.currentPassword")).fill("not the password");
    await field(form, text("auth.fields.newPassword")).fill(NEW_PASSWORD);
    await field(form, text("auth.fields.passwordConfirmation")).fill(NEW_PASSWORD);
    await confirm(page);
    await expect(form.getByTestId("auth-failure")).toHaveText(text("auth.errors.wrongPassword"));
    await field(form, text("account.currentPassword")).fill(account.password);
    await confirm(page);
    await expect(page.getByText(text("toasts.passwordChanged.title"), { exact: true }).first()).toBeVisible();
  });

  await test.step("the other device is signed out", async () => {
    await other.page.reload();
    await expect(other.page).toHaveURL(/\/sign-in/u);
    await submitSignIn(other.page, { ...account, password: NEW_PASSWORD });
    await expect(other.page.getByText(text("home.emptyTitle"))).toBeVisible();
  });

  await test.step("sign out", async () => {
    await page.goto("/");
    await signOut(page);
    await expect(page).toHaveURL(/\/sign-in$/u);
    await submitSignIn(page, { ...account, password: NEW_PASSWORD });
    await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  });
});

test("the deletion of an account is asked for, then cancelled by signing in", async ({ alice }) => {
  const { page, account } = alice;

  await page.goto("/account?tab=account");
  await page.getByTestId("delete-account").click();
  await confirm(page);
  await expect(page.getByTestId("deletion-requested")).toBeVisible();
  await submitSignIn(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  await page.reload();
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});
