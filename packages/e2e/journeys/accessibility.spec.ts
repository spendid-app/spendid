import type { Page } from "playwright/test";
import { expectAccessible, expectReadable } from "../support/accessibility";
import { registerUnconfirmed, signOut } from "../support/auth-screens";
import {
  GROUP_REQUESTS,
  INVITATION_REQUESTS,
  MUTATION_REQUESTS,
  SIGN_OUT_REQUEST,
  UNKNOWN_ID,
} from "../support/config";
import {
  dialog,
  expenseRow,
  fillExpense,
  isPhone,
  openExpenseForm,
  refuseStorage,
  saveExpense,
  stateHeading,
  visitGroup,
} from "../support/screens";
import type { GroupSection } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { text } from "../support/text";

/** What the screens show: a group with expenses that Bob, who has an account, still has to settle. */
type Content = {
  readonly group: PreparedGroup;
  readonly dinner: string;
  /** Creates a group of someone else, and gives the token of its invitation. */
  readonly invite: () => Promise<string>;
};

/** Screen to check, and how to bring it up from what it shows. */
type Screen<Shown> = { readonly name: string; readonly open: (page: Page, shown: Shown) => Promise<void> };

/** Screen of a section of the group, ready once an element shows. */
function section(name: GroupSection, landmark: string): Screen<Content> {
  return {
    name: `the section ${name}`,
    open: async (page, { group }) => {
      await visitGroup(page, group.id, name);
      await expect(page.getByTestId(landmark).first()).toBeVisible();
    },
  };
}

/** Screen of a tab of the settings of the account, ready once an element shows. */
function accountTab(name: string, landmark: string): Screen<Content> {
  return {
    name: `the tab ${name} of the account`,
    open: async (page) => {
      await page.goto(`/account?tab=${name}`);
      await expect(page.getByTestId(landmark)).toBeVisible();
    },
  };
}

const THEMES = ["light", "dark"] as const;

/** Pages of a visitor, which show without an account. */
const VISITOR_SCREENS: readonly Screen<void>[] = [
  ...[
    "/sign-in",
    "/sign-up",
    "/forgot-password",
    "/reset-password",
    "/confirm-email",
    "/confirm-email?error=TOKEN_EXPIRED",
  ].map((path) => ({
    name: `the page ${path}`,
    open: async (page: Page): Promise<void> => {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
    },
  })),
  {
    name: "the request to confirm an address",
    open: async (page) => {
      await registerUnconfirmed(page, "Dora");
    },
  },
];

const MEMBER_SCREENS: readonly Screen<Content>[] = [
  {
    name: "the overview",
    open: async (page) => {
      await page.goto("/");
      await expect(page.getByRole("main").getByRole("link", { name: "Lisbon" })).toBeVisible();
    },
  },
  {
    name: "the overview without any match",
    open: async (page) => {
      await page.goto("/?q=nothing");
      await expect(page.getByTestId("no-match")).toBeVisible();
    },
  },
  {
    name: "the creation of a group",
    open: async (page) => {
      await page.goto("/groups/new");
      await expect(dialog(page)).toBeVisible();
    },
  },
  {
    name: "the dialog that joins with a link",
    open: async (page) => {
      await page.goto("/join");
      await expect(dialog(page)).toBeVisible();
    },
  },
  {
    name: "the page of an invitation",
    open: async (page, { invite }) => {
      await page.goto(`/join/${await invite()}`);
      await expect(page.getByTestId("join")).toBeVisible();
    },
  },
  {
    name: "the page of an invalid invitation",
    open: async (page) => {
      await page.goto("/join/unknown");
      await expect(page.getByTestId("invalid-invitation")).toBeVisible();
    },
  },
  section("expenses", "expense"),
  section("balance", "balances"),
  section("participants", "participant"),
  section("settings", "group-settings"),
  {
    name: "the choice of what to add",
    open: async (page, { group }) => {
      await visitGroup(page, group.id);
      await expect(page.getByTestId("expense").first()).toBeVisible();

      if (await isPhone(page)) {
        await page.getByTestId("add-expense").getByRole("button").click();
        await expect(page.getByTestId("add-expense-choice")).toBeVisible();
      } else {
        await page.getByTestId("other-additions").click();
        await expect(page.getByRole("menuitem", { name: text("group.addReimbursement") })).toBeVisible();
        // The page behind is hidden from assistive technologies: the focus must not reach it.
        await page.keyboard.press("Tab");
        await expect(page.getByRole("menu")).toBeFocused();
      }
    },
  },
  {
    name: "the form of an expense",
    open: async (page, { group }) => {
      await page.goto(`/groups/${group.id}/expenses/new`);
      await expect(dialog(page).getByTestId("save")).toBeVisible();
    },
  },
  {
    name: "the calendar of the form of an expense",
    open: async (page, { group }) => {
      await page.goto(`/groups/${group.id}/expenses/new`);
      await dialog(page).getByTestId("open-calendar").click();
      await expect(page.getByTestId("calendar")).toBeVisible();
    },
  },
  {
    name: "the filters of the overview",
    open: async (page) => {
      await page.goto("/");
      await page.getByRole("button", { name: text("filters.open"), exact: true }).click();
      await expect(page.getByRole("radio", { name: text("home.filters.balances.owe") })).toBeVisible();
    },
  },
  {
    name: "the filters of the expenses",
    open: async (page, { group }) => {
      await page.goto(`/groups/${group.id}/expenses?period=custom&since=2020-01-01`);
      await page.getByRole("button", { name: text("filters.openActive", { count: 1 }) }).click();
      await expect(dialog(page).getByTestId("custom-period")).toBeVisible();
    },
  },
  {
    name: "the expenses without any match",
    open: async (page, { group }) => {
      await page.goto(`/groups/${group.id}/expenses?q=nothing`);
      await expect(page.getByTestId("no-match")).toBeVisible();
    },
  },
  {
    name: "the form of an expense with errors",
    open: async (page, { group }) => {
      await page.goto(`/groups/${group.id}/expenses/new`);
      await dialog(page).getByTestId("save").click();
      await expect(dialog(page).locator("[aria-invalid=true]").first()).toBeVisible();
    },
  },
  {
    name: "the detail of an expense",
    open: async (page, { dinner }) => {
      await page.goto(dinner);
      await expect(dialog(page)).toContainText("Dinner");
    },
  },
  {
    name: "the invitation of the group",
    open: async (page, { group }) => {
      await page.goto(`/groups/${group.id}/expenses?dialog=invite`);
      await expect(dialog(page)).toBeVisible();
    },
  },
  {
    name: "the deletion of the group",
    open: async (page, { group }) => {
      await visitGroup(page, group.id, "settings");
      await page.getByTestId("delete-group").click();
      await expect(page.getByTestId("typed-title")).toBeVisible();
    },
  },
  accountTab("profile", "profile"),
  accountTab("preferences", "theme"),
  {
    name: "the shortcuts, which a touch screen does not list",
    open: async (page) => {
      await page.goto("/account?tab=shortcuts");
      await expect(page.getByTestId((await isPhone(page)) ? "profile" : "shortcuts")).toBeVisible();
    },
  },
  accountTab("account", "change-password"),
  {
    name: "the change of the password",
    open: async (page) => {
      await page.goto("/account?tab=account");
      await page.getByTestId("change-password").click();
      await expect(page.getByTestId("password-form")).toBeVisible();
    },
  },
  accountTab("about", "server-limits"),
  {
    name: "an unavailable group",
    open: async (page) => {
      await visitGroup(page, UNKNOWN_ID);
      await expect(page.getByText(text("sync.gone"))).toBeVisible();
    },
  },
  {
    name: "an address that does not exist",
    open: async (page) => {
      await page.goto("/there-is-nothing-here");
      await expect(stateHeading(page, text("notFound.title"))).toBeVisible();
    },
  },
  {
    name: "an invitation that fails to load",
    open: async (page) => {
      await page.route(INVITATION_REQUESTS, async (route) => await route.abort());
      await page.goto("/join/unknown");
      await expect(stateHeading(page, text("states.errorTitle"))).toBeVisible();
      await page.unroute(INVITATION_REQUESTS);
    },
  },
  {
    name: "a group that fails to load",
    open: async (page) => {
      await page.route(GROUP_REQUESTS, async (route) => await route.abort());
      await visitGroup(page, UNKNOWN_ID);
      await expect(stateHeading(page, text("states.errorTitle"))).toBeVisible();
      await page.unroute(GROUP_REQUESTS);
    },
  },
  {
    // Before the screen that leaves an expense to send: the sign-out would ask about it.
    name: "a sign-out that the server does not answer",
    open: async (page) => {
      // The next screen leaves the page before the request reaches the server: the session goes on.
      await page.route(SIGN_OUT_REQUEST, () => undefined);
      await page.goto("/");
      await signOut(page);
      await expect(dialog(page)).toContainText(text("signOut.pending"));
      await expect(dialog(page)).toHaveCSS("opacity", "1");
    },
  },
  {
    name: "the question before a sign-out that loses an expense",
    open: async (page, { group }) => {
      await page.route(MUTATION_REQUESTS, async (route) => await route.abort());
      await visitGroup(page, group.id);
      const form = await openExpenseForm(page);

      await fillExpense(form, { title: "Museum", amount: "12" });
      await saveExpense(form);
      await expect(expenseRow(page, "Museum")).toBeVisible();
      // A phone shows the account menu on the overview only.
      await page.goto("/");

      // The overview tries to send the expense and tells that it is kept: the check would catch that toast fading out.
      const keptChange = page.getByText(text("toasts.changesKept.title"), { exact: true });

      await expect(keptChange).toBeVisible();
      await expect(keptChange).toHaveCount(0);
      await signOut(page);
      await expect(dialog(page).getByTestId("confirm")).toBeVisible();
      await expect(dialog(page)).toHaveCSS("opacity", "1");
      // The menu that asked for it closes under the dialog: the check would start on it, then find it gone.
      await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0);
      await page.unroute(MUTATION_REQUESTS);
    },
  },
  {
    // The last one: the page cannot read a group afterwards.
    name: "a group that the browser refuses to read",
    open: async (page, { group }) => {
      await refuseStorage(page);
      await visitGroup(page, group.id);
      await expect(stateHeading(page, text("sync.unreadable"))).toBeVisible();
    },
  },
];

async function prepareContent(alice: Person, newPerson: (name: string) => Promise<Person>): Promise<Content> {
  const group = await prepareGroup(alice, { title: "Lisbon", icon: "🌇", description: "Three days" });
  const [dinner = ""] = await alice.api.addExpenses(group, [
    {
      title: "Dinner",
      amountMinor: 9000,
      payerId: participantId(group, "Alice"),
      sharedBy: [...group.participants.values()],
    },
    {
      title: "Taxi",
      amountMinor: 1200,
      payerId: participantId(group, "Bob"),
      sharedBy: [participantId(group, "Alice"), participantId(group, "Bob")],
    },
  ]);

  return {
    group,
    dinner: `/groups/${group.id}/expenses/${dinner}`,
    invite: async () => (await prepareGroup(await newPerson("Dora"), { title: "Porto" })).invitationToken,
  };
}

test.describe("without an account", () => {
  // This server shows the most: the code of the registration, and the address to confirm.
  test.use({ serverName: "invite" });

  for (const screen of VISITOR_SCREENS) {
    test(`${screen.name} is accessible`, async ({ page }) => {
      await screen.open(page);
      await expectAccessible(page, screen.name);
    });
  }

  for (const colorScheme of THEMES) {
    test(`every text can be read with the ${colorScheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });

      for (const screen of VISITOR_SCREENS) {
        await screen.open(page);
        await expectReadable(page, `${screen.name}, ${colorScheme}`);
      }
    });
  }
});

test.describe("with an account", () => {
  for (const screen of MEMBER_SCREENS) {
    test(`${screen.name} is accessible`, async ({ alice, newPerson }) => {
      await screen.open(alice.page, await prepareContent(alice, newPerson));
      await expectAccessible(alice.page, screen.name);
    });
  }

  for (const colorScheme of THEMES) {
    test(`every text can be read with the ${colorScheme} theme`, async ({ alice, newPerson }) => {
      // It goes through every screen.
      test.slow();

      const content = await prepareContent(alice, newPerson);

      await alice.page.emulateMedia({ colorScheme });

      for (const screen of MEMBER_SCREENS) {
        await screen.open(alice.page, content);
        await expectReadable(alice.page, `${screen.name}, ${colorScheme}`);
      }
    });
  }
});
