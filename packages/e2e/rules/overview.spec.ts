import type { Locator, Page } from "playwright/test";
import { field } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person } from "../support/test";
import { countText, text } from "../support/text";

/** More groups than a window shows. */
const MANY_GROUPS = 40;

/** Titles of the groups on screen, in their order. */
function titles(page: Page): Locator {
  return page.getByRole("main").getByLabel(text("home.groups"), { exact: true }).getByRole("link");
}

/** Button that sorts the groups by a column. */
function sortButton(page: Page, column: "group" | "balance"): Locator {
  return page.getByRole("button", { name: text("home.sort.by", { column: text(`home.columns.${column}`) }) });
}

/** Creates groups where Alice paid an amount for Bob alone, in cents; a negative one was paid by Bob for her. */
async function prepareBalances(alice: Person, balances: Readonly<Record<string, number>>): Promise<void> {
  await Promise.all(
    Object.entries(balances).map(async ([title, amountMinor]) => {
      const group = await prepareGroup(alice, { title }, ["Bob"]);
      const [payer, other] = amountMinor > 0 ? ["Alice", "Bob"] : ["Bob", "Alice"];

      if (amountMinor !== 0) {
        await alice.api.addExpenses(group, [
          {
            title: "Paid",
            amountMinor: Math.abs(amountMinor),
            payerId: participantId(group, payer ?? ""),
            sharedBy: [participantId(group, other ?? "")],
          },
        ]);
      }
    }),
  );
}

test("the table of the groups has a name", async ({ alice }) => {
  await prepareBalances(alice, { Lisbon: 500 });
  await alice.page.goto("/");
  await expect(titles(alice.page)).toHaveCount(1);
  await expect(alice.page.getByRole("table", { name: text("home.groups"), exact: true })).toBeVisible();
});

test("the groups are sorted by a column, and the address keeps the order", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Banana: 500, apple: -900, Cherry: 10_000 });
  await page.goto("/");
  await sortButton(page, "group").click();
  await expect(titles(page)).toHaveText([/apple/u, /Banana/u, /Cherry/u]);
  await expect(page).toHaveURL(/sort=title(:|%3A)asc/u);
  await sortButton(page, "balance").click();
  await expect(titles(page)).toHaveText([/apple/u, /Banana/u, /Cherry/u]);
  await sortButton(page, "balance").click();
  await expect(titles(page)).toHaveText([/Cherry/u, /Banana/u, /apple/u]);
  await page.reload();
  await expect(titles(page)).toHaveText([/Cherry/u, /Banana/u, /apple/u]);
});

test("amounts of several currencies cannot be sorted together", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Euros: 500 });
  await prepareGroup(alice, { title: "Yens", currencyCode: "JPY" });
  await page.goto("/");
  await expect(titles(page)).toHaveCount(2);
  await expect(sortButton(page, "balance")).toHaveCount(0);
  await page.getByRole("button", { name: text("home.filters.open"), exact: true }).click();
  await page.getByRole("checkbox", { name: /EUR|Euro/u }).click();
  await page.getByRole("button", { name: countText("home.filters.show", 1), exact: true }).click();
  await expect(titles(page)).toHaveText([/Euros/u]);
  await expect(sortButton(page, "balance")).toBeVisible();
});

test("a side of the totals filters its groups, then shows them all again", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Owed: 500, Owing: -900, Settled: 0 });
  await page.goto("/");

  const owe = page
    .getByRole("region", { name: "EUR", exact: true })
    .getByRole("button")
    .filter({ hasText: text("home.owe") })
    .filter({ hasNotText: text("home.owed") });

  await owe.click();
  await expect(titles(page)).toHaveText([/Owing/u]);
  await expect(owe).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/balance=owe/u);
  await owe.click();
  await expect(titles(page)).toHaveCount(3);
});

test("a filter without any group offers what to drop", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Lisbon: 500 });
  await page.goto("/?q=lisbon&balance=owe");
  await expect(page.getByTestId("no-match")).toContainText(text("home.noMatch"));

  const drop = page.getByTestId("no-match").getByRole("button", {
    name: text("home.without", { filter: text("home.filters.balances.owe") }),
  });

  await expect(drop).toContainText(countText("home.groupCount", 1));
  await drop.click();
  await expect(titles(page)).toHaveText([/Lisbon/u]);
  await expect(field(page, text("home.search"))).toHaveValue("lisbon");
});

test("an address with unknown filters shows every group", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Lisbon: 500 });
  await page.goto("/?balance=nonsense&currency=euro,%F0%9F%8D%B7&role=king&sort=title:sideways");
  await expect(titles(page)).toHaveText([/Lisbon/u]);
});

test("a search with characters of a pattern finds what they say", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { "50% (.*) [a]": 0, Lisbon: 0, "Fête 🎉": 0 });
  await page.goto("/");
  await field(page, text("home.search")).fill("(.*)");
  await expect(titles(page)).toHaveText([/50%/u]);
  await field(page, text("home.search")).fill("🎉");
  await expect(titles(page)).toHaveText([/Fête/u]);
  await field(page, text("home.search")).fill("   ");
  await expect(titles(page)).toHaveCount(3);
});

test("the slash key moves to the search, except while typing", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Lisbon: 0 });
  await page.goto("/");
  await expect(titles(page)).toHaveCount(1);
  await page.keyboard.press("/");
  await expect(field(page, text("home.search"))).toBeFocused();
  await expect(field(page, text("home.search"))).toHaveValue("");
  await page.keyboard.type("a/b");
  await expect(field(page, text("home.search"))).toHaveValue("a/b");
});

test("the filters show in a panel, as a number on their button and as chips", async ({ alice }) => {
  const { page } = alice;

  await prepareBalances(alice, { Owed: 500, Owing: -900 });
  await page.goto("/");
  await page.getByRole("button", { name: text("home.filters.open"), exact: true }).click();
  await page.getByRole("radio", { name: text("home.filters.balances.owe") }).click();
  await page.getByRole("button", { name: countText("home.filters.show", 1), exact: true }).click();
  await expect(titles(page)).toHaveText([/Owing/u]);
  await expect(page.getByRole("button", { name: text("home.filters.openActive", { count: 1 }) })).toBeVisible();
  await page
    .getByRole("button", { name: text("home.filters.remove", { filter: text("home.filters.balances.owe") }) })
    .click();
  await expect(titles(page)).toHaveCount(2);
  await expect(page.getByTestId("filter-chips")).toHaveCount(0);
});

test("the number on the filters button does not keep a click from it", async ({ alice }) => {
  const { page } = alice;
  const owe = page.getByRole("radio", { name: text("home.filters.balances.owe") });

  await prepareBalances(alice, { Owed: 500, Owing: -900 });
  await page.goto("/");
  await page.getByRole("button", { name: text("home.filters.open"), exact: true }).click();
  await owe.click();
  await page.getByRole("button", { name: countText("home.filters.show", 1), exact: true }).click();
  await expect(owe).toBeHidden();

  const filters = page.getByRole("button", { name: text("home.filters.openActive", { count: 1 }) });
  const width = await filters.evaluate((button) => button.getBoundingClientRect().width);

  // The corner of the button, under its number.
  await filters.click({ position: { x: width - 3, y: 3 } });
  await expect(owe).toBeVisible();
});

test("a filter opens the archived groups that it finds", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Old trip" });

  await prepareGroup(alice, { title: "New trip" });
  await api.archiveGroup(group.id);
  await page.goto("/");
  await expect(titles(page)).toHaveText([/New trip/u]);
  await expect(page.getByText("Old trip")).toHaveCount(0);
  await field(page, text("home.search")).fill("old");
  await expect(page.getByLabel(text("home.archivedGroups"), { exact: true })).toContainText("Old trip");
});

test("an account whose only group is archived still finds it", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Old trip" });

  await api.archiveGroup(group.id);
  await page.goto("/");
  await page.getByRole("button", { name: text("home.archived", { count: 1 }) }).click();
  await page.getByRole("link", { name: "Old trip" }).click();
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/expenses$`, "u"));
});

test("archiving a group changes nothing for the other members", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const bob = await newPerson("Bob");

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await alice.api.archiveGroup(group.id);
  await bob.page.goto("/");
  await expect(titles(bob.page)).toHaveText([/Lisbon/u]);
});

test("a member who is no participant has no balance in the group", async ({ alice, newPerson }) => {
  const group = await prepareGroup(alice, { title: "Lisbon" });
  const eve = await newPerson("Eve");

  await eve.api.join(group.invitationToken, { withoutParticipant: true });
  await eve.page.goto("/");
  await expect(eve.page.getByRole("table").getByRole("row", { name: /Lisbon/u })).toContainText(text("home.noBalance"));
});

test("a long list of groups scrolls, and Back returns to where it was left", async ({ alice }) => {
  const { page, api } = alice;

  await Promise.all(
    Array.from(
      { length: MANY_GROUPS },
      async (_, index) => await api.createGroup({ title: `Group ${String(index).padStart(2, "0")}` }),
    ),
  );
  await page.goto("/?sort=title:asc");
  await expect(titles(page)).toHaveCount(MANY_GROUPS);

  const last = titles(page).last();

  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page).toHaveURL(/\/groups\//u);
  await page.goBack();
  await expect(last).toBeInViewport();
});
