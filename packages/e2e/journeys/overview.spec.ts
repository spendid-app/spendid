import type { Locator, Page } from "playwright/test";
import { field, isPhone } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person } from "../support/test";
import { countText, text } from "../support/text";

/** Row of a group in the overview. */
function groupLink(page: Page, title: string): Locator {
  return page.getByRole("main").getByRole("link", { name: title });
}

/** Opens the menu of a group, with its button or, on a phone, with a long press. */
async function chooseInMenu(page: Page, title: string, item: string): Promise<void> {
  await groupLink(page, title).click({ button: "right" });
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/** Two groups in euros, where Alice is owed 50 and owes 20, and a settled one in yens. */
async function prepareOverview(alice: Person): Promise<void> {
  const lisbon = await prepareGroup(alice, { title: "Été à Lisbonne" }, ["Bob"]);
  const flat = await prepareGroup(alice, { title: "Flat" }, ["Bob"]);

  await prepareGroup(alice, { title: "Tokyo", currencyCode: "JPY" }, ["Bob"]);
  await alice.api.addExpenses(lisbon, [
    {
      title: "Dinner",
      amountMinor: 10_000,
      payerId: participantId(lisbon, "Alice"),
      sharedBy: [...lisbon.participants.values()],
    },
  ]);
  await alice.api.addExpenses(flat, [
    {
      title: "Rent",
      amountMinor: 4000,
      payerId: participantId(flat, "Bob"),
      sharedBy: [...flat.participants.values()],
    },
  ]);
}

test("the overview adds up the balances, searches, filters and archives", async ({ alice }) => {
  const { page } = alice;

  await prepareOverview(alice);
  await page.goto("/");

  await test.step("totals by currency", async () => {
    const euros = page.getByRole("region", { name: "EUR", exact: true });

    await expect(euros).toContainText(text("home.net", { amount: "+€30.00" }));
    await expect(euros).toContainText("€50.00");
    await expect(euros).toContainText("€20.00");
    await expect(groupLink(page, "Flat")).toBeVisible();
  });

  await test.step("search without the accents", async () => {
    await field(page, text("home.search")).fill("ete a");
    await expect(groupLink(page, "Été à Lisbonne")).toBeVisible();
    await expect(groupLink(page, "Flat")).toHaveCount(0);
    await expect(page).toHaveURL(/q=ete/u);
    await page.reload();
    await expect(field(page, text("home.search"))).toHaveValue("ete a");
    await expect(groupLink(page, "Flat")).toHaveCount(0);
    await field(page, text("home.search")).fill("nothing like it");
    await expect(page.getByTestId("no-match")).toBeVisible();
    await page
      .getByRole("button", { name: text("home.filters.reset") })
      .last()
      .click();
    await expect(groupLink(page, "Flat")).toBeVisible();
  });

  await test.step("filter on what is owed", async () => {
    if (await isPhone(page)) {
      await page.getByRole("button", { name: text("home.filters.open") }).click();
    }

    await page.getByRole("radio", { name: text("home.filters.balances.owe") }).click();

    if (await isPhone(page)) {
      await page.getByRole("button", { name: countText("home.filters.show", 1), exact: true }).click();
    }

    await expect(groupLink(page, "Flat")).toBeVisible();
    await expect(groupLink(page, "Tokyo")).toHaveCount(0);
    await page.goto("/");
  });

  await test.step("archive, then undo", async () => {
    await chooseInMenu(page, "Tokyo", text("home.archive"));
    await expect(page.getByText(text("home.archivedNotice", { group: "Tokyo" })).first()).toBeVisible();
    await page.getByRole("button", { name: text("home.undo") }).click();
    await expect(page.getByRole("button", { name: text("home.archived", { count: 1 }) })).toHaveCount(0);
    await expect(groupLink(page, "Tokyo")).toBeVisible();
  });

  await test.step("archive, then restore", async () => {
    await chooseInMenu(page, "Tokyo", text("home.archive"));
    await page.getByRole("button", { name: text("home.archived", { count: 1 }) }).click();
    await expect(groupLink(page, "Tokyo")).toBeVisible();
    await chooseInMenu(page, "Tokyo", text("home.restore"));
    await expect(page.getByRole("button", { name: text("home.archived", { count: 1 }) })).toHaveCount(0);
    await expect(groupLink(page, "Tokyo")).toBeVisible();
  });
});
