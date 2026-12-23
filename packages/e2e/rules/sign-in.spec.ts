import { submitSignIn } from "../support/auth-screens";
import { field } from "../support/screens";
import { expect, newAccount, prepareGroup, test } from "../support/test";
import { text } from "../support/text";

/** Attempts on one account that the server accepts in a minute. */
const ATTEMPTS_PER_ACCOUNT = 5;

test("an empty form names both fields", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: text("auth.signIn"), exact: true }).click();
  await expect(page.getByText(text("auth.fields.required"), { exact: true })).toHaveCount(2);
});

test("a wrong password and an unknown address get the same answer", async ({ page, newPerson }) => {
  const { account } = await newPerson("Bob");

  await page.goto("/sign-in");
  await submitSignIn(page, { email: account.email, password: "not the password" });
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.wrongCredentials"));
  await submitSignIn(page, { email: newAccount("Nobody").email, password: account.password });
  await expect(page.getByTestId("auth-failure")).toHaveText(text("auth.errors.wrongCredentials"));
});

test("a failure leaves what was typed, and the right password then signs in", async ({ page, newPerson }) => {
  const { account } = await newPerson("Bob");

  await page.goto("/sign-in");
  await submitSignIn(page, { email: account.email, password: "not the password" });
  await expect(page.getByTestId("auth-failure")).toBeVisible();
  await expect(field(page, text("auth.fields.email"))).toHaveValue(account.email);
  await submitSignIn(page, account);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("the address is recognized whatever its case and the spaces around it", async ({ page, newPerson }) => {
  const { account } = await newPerson("Bob");

  await page.goto("/sign-in");
  await submitSignIn(page, { email: ` ${account.email.toUpperCase()} `, password: account.password });
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("too many attempts on an account are refused, even with the right password", async ({ page, newPerson }) => {
  const { account } = await newPerson("Bob");

  await page.goto("/sign-in");

  for (let attempt = 0; attempt < ATTEMPTS_PER_ACCOUNT; attempt += 1) {
    const answered = page.waitForResponse(/\/auth\/sign-in/u);

    await submitSignIn(page, { email: account.email, password: `wrong password ${attempt}` });
    await answered;
  }

  await submitSignIn(page, account);
  await expect(page.getByTestId("auth-failure")).toHaveText(text("errors.codes.rateLimited"));
});

test("a sign-in goes back to the page that asked for it", async ({ page, newPerson }) => {
  const bob = await newPerson("Bob");
  const group = await prepareGroup(bob, { title: "Lisbon" }, ["Carol"]);

  await page.goto(`/groups/${group.id}/balance`);
  await expect(page).toHaveURL(/\/sign-in\?/u);
  await submitSignIn(page, bob.account);
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/balance$`, "u"));
  await expect(page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
});

for (const target of ["https://example.com/", "//example.com/", "/\\example.com/", "javascript:alert(1)"]) {
  test(`a crafted address to return to is not followed: ${target}`, async ({ page, newPerson, origin }) => {
    const { account } = await newPerson("Bob");

    await page.goto(`/sign-in?redirect=${encodeURIComponent(target)}`);
    await submitSignIn(page, account);
    await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
    expect(page.url()).toBe(`${origin}/`);
  });
}
