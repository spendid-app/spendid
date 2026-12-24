import { DISPLAY_NAME_LENGTH, PASSWORD_LENGTH } from "@spendid/shared";
import { signOut, submitSignIn, submitSignUp } from "../support/auth-screens";
import { REGISTRATION_CODE } from "../support/config";
import { field } from "../support/screens";
import { expect, newAccount, test } from "../support/test";
import { text } from "../support/text";

const passwordLengthMessage = text("auth.fields.passwordHelp", {
  min: PASSWORD_LENGTH.min,
  max: PASSWORD_LENGTH.max,
});

test.describe("sign-up", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/sign-up");
  });

  test("an empty form names each field to fill and sends nothing", async ({ page }) => {
    let requests = 0;

    page.on("request", (request) => {
      requests += request.url().includes("/auth/sign-up") ? 1 : 0;
    });
    await page.getByRole("button", { name: text("auth.signUp") }).click();
    await expect(page.getByText(text("auth.fields.required"), { exact: true })).toHaveCount(2);
    expect(requests).toBe(0);
  });

  test("a name of spaces only counts as empty", async ({ page }) => {
    await submitSignUp(page, newAccount("   "));
    await expect(page.getByText(text("auth.fields.required"), { exact: true })).toBeVisible();
  });

  test("a malformed address is refused in the form", async ({ page }) => {
    await submitSignUp(page, { ...newAccount("Alice"), email: "alice@example" });
    await expect(page.getByText(text("auth.fields.invalidEmail"))).toBeVisible();
  });

  test("two passwords that differ are refused", async ({ page }) => {
    await submitSignUp(page, { ...newAccount("Alice"), confirmation: "another password" });
    await expect(page.getByText(text("auth.fields.passwordMismatch"))).toBeVisible();
  });

  for (const length of [PASSWORD_LENGTH.min - 1, PASSWORD_LENGTH.max + 1]) {
    test(`a password of ${length} characters is refused`, async ({ page }) => {
      await submitSignUp(page, { ...newAccount("Alice"), password: "p".repeat(length) });
      await expect(page).toHaveURL(/\/sign-up$/u);
      await expect(page.locator("p, div").filter({ hasText: passwordLengthMessage }).first()).toBeVisible();
      await expect(field(page, text("auth.fields.password"))).toHaveAttribute("aria-invalid", "true");
    });
  }

  for (const length of [PASSWORD_LENGTH.min, PASSWORD_LENGTH.max]) {
    test(`a password of ${length} characters opens a session, and signs in again`, async ({ page }) => {
      const account = { ...newAccount("Alice"), password: "p".repeat(length) };

      await submitSignUp(page, account);
      await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
      await signOut(page);
      await submitSignIn(page, account);
      await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
    });
  }

  test("a name of the longest length, made of emojis, is kept whole", async ({ page }) => {
    // Each of these emojis is two UTF-16 units, the length the limit counts.
    const name = "🦊".repeat(DISPLAY_NAME_LENGTH.max / 2);

    await submitSignUp(page, newAccount(name));
    await expect(page.locator("[data-account-menu]")).toContainText(name);
  });

  test("a name longer than the limit is refused", async ({ page }) => {
    await submitSignUp(page, newAccount("a".repeat(DISPLAY_NAME_LENGTH.max + 1)));
    await expect(page.getByText(text("auth.fields.nameTooLong", { max: DISPLAY_NAME_LENGTH.max }))).toBeVisible();
  });

  test("spaces around the name and the address are dropped", async ({ page }) => {
    const account = newAccount("Alice");

    await submitSignUp(page, { ...account, name: `  ${account.name}  `, email: ` ${account.email} ` });
    await expect(page.locator("[data-account-menu]")).toContainText(account.email);
  });

  test("an address already used is refused, whatever its case", async ({ page, alice }) => {
    await page.context().clearCookies();
    await page.goto("/sign-up");
    await submitSignUp(page, { ...newAccount("Eve"), email: alice.account.email.toUpperCase() });
    await expect(page.getByTestId("auth-failure")).toContainText(text("auth.errors.emailTaken"));
  });

  test("a double click creates one account and signs in", async ({ page }) => {
    const account = newAccount("Alice");

    await field(page, text("auth.fields.name")).fill(account.name);
    await field(page, text("auth.fields.email")).fill(account.email);
    await field(page, text("auth.fields.password")).fill(account.password);
    await field(page, text("auth.fields.passwordConfirmation")).fill(account.password);
    await page.getByRole("button", { name: text("auth.signUp") }).dblclick();
    await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  });

  test("the password shows on request only", async ({ page }) => {
    const password = field(page, text("auth.fields.password"));

    await password.fill("a visible password");
    await expect(password).toHaveAttribute("type", "password");
    await page
      .getByRole("button", { name: text("auth.showPassword") })
      .first()
      .click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: text("auth.hidePassword") }).click();
    await expect(password).toHaveAttribute("type", "password");
  });
});

test.describe("registration by invitation", () => {
  test.use({ serverName: "invite" });

  test.beforeEach(async ({ page }) => {
    await page.goto("/sign-up");
  });

  test("the code is mandatory", async ({ page }) => {
    await submitSignUp(page, newAccount("Alice"));
    await expect(page.getByText(text("auth.fields.required"), { exact: true })).toBeVisible();
  });

  test("a wrong code is refused", async ({ page }) => {
    await submitSignUp(page, { ...newAccount("Alice"), code: "not the code" });
    await expect(page.getByTestId("auth-failure")).toContainText(text("auth.errors.invalidCode"));
  });

  test("the code of the server registers, then asks to confirm the address", async ({ page }) => {
    const account = newAccount("Alice");

    await submitSignUp(page, { ...account, code: REGISTRATION_CODE });
    await expect(page.getByTestId("confirm-email")).toContainText(account.email);
  });
});

test.describe("closed registration", () => {
  test.use({ serverName: "closed" });

  test("the sign-in page offers no sign-up", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByTestId("registration-closed")).toBeVisible();
    await expect(page.getByTestId("to-sign-up")).toBeHidden();
  });

  test("the sign-up page says so instead of its form", async ({ page }) => {
    await page.goto("/sign-up");
    await expect(page.getByTestId("registration-closed")).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
  });
});
