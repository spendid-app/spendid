import type { Page } from "playwright/test";
import { field, toast, visitGroup } from "../support/screens";
import { expect, prepareGroup, test } from "../support/test";
import { text } from "../support/text";

/** The file of the page that creates an account, whose name holds a hash of its content. */
const SIGN_UP_FILE = "**/assets/SignUpPage-*.js";

async function openSignIn(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await expect(field(page, text("auth.fields.email"))).toBeVisible();
  // The other pages are asked for once the first one shows, and nothing else is then.
  await page.waitForLoadState("networkidle");
}

async function chooseSignUp(page: Page): Promise<void> {
  await page.getByRole("link", { name: text("auth.noAccount") }).click();
}

async function expectSignUp(page: Page): Promise<void> {
  await expect(field(page, text("auth.fields.name"))).toBeVisible();
  await expect(page).toHaveURL(/\/sign-up$/u);
}

test("a page that was never visited opens without a network", async ({ page }) => {
  await openSignIn(page);
  await page.context().setOffline(true);
  await chooseSignUp(page);
  await expectSignUp(page);
});

test("the overview that was never visited opens without a network", async ({ alice }) => {
  const { page } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id);
  await expect(page.getByText(text("expenses.emptyTitle"))).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.context().setOffline(true);
  await page
    .getByRole("link", { name: text("home.title"), exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.getByRole("heading", { level: 1, name: text("home.title") })).toBeVisible();
});

test("a page that the network left no time to load opens once it is back", async ({ page }) => {
  await page.route(SIGN_UP_FILE, async (route) => await route.abort());
  await openSignIn(page);
  await page.context().setOffline(true);
  await chooseSignUp(page);
  await expect(toast(page)).toContainText(text("errors.unreachable"));
  await expect(page).toHaveURL(/\/sign-in$/u);
  await expect(field(page, text("auth.fields.email"))).toBeVisible();
  await page.unroute(SIGN_UP_FILE);
  await page.context().setOffline(false);
  await chooseSignUp(page);
  await expectSignUp(page);
});

test("a page whose file an update took away opens in the new version", async ({ page }) => {
  await page.route(SIGN_UP_FILE, async (route) => await route.fulfill({ status: 404 }));
  await openSignIn(page);
  // The new version comes with the document that the application asks the server for.
  await page.route("**/sign-up", async (route) => {
    await page.unroute(SIGN_UP_FILE);
    await route.continue();
  });
  await chooseSignUp(page);
  await expectSignUp(page);
  await expect(toast(page)).toHaveCount(0);
});
