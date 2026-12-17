import type { ActivityEntry, ActivityPage, Expense, Participant } from "@spendid/client";
import { flushPromises, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import { calendarDateOf } from "../dates";
import enUS from "../locales/en-US.json";
import type { LocalDatabase } from "../sync/database";
import { synchronizeGroup } from "../sync/synchronize";
import { API_URL, errorResponse, useMockedApi } from "./support/api";
import {
  ANA,
  BEN,
  BEN_USER,
  CHLOE,
  expenseOf,
  reimbursementOf,
  RESTAURANT,
  tripEntities,
  tripIn,
} from "./support/expenses";
import { emptyLocalDatabase } from "./support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "./support/shell";
import { applied, batchOf, changesPage, entryIdOf, snapshotPage } from "./support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const EXPENSES_PATH = `/groups/${GROUP.id}/expenses`;

function pathOf(expense: Expense): string {
  return `${EXPENSES_PATH}/${expense.id}`;
}

/** An entry of the activity of an expense, written by a participant. */
function entryOf(seq: number, expense: Expense, actor: Participant | null, at: string): ActivityEntry {
  return {
    seq,
    entity: "expense",
    entityId: expense.id,
    op: "upsert",
    actor: actor === null ? null : { id: actor.id, name: actor.name },
    participants: [],
    summary: {},
    at,
  };
}

function serveActivity(page: ActivityPage): void {
  server.use(http.get(`${GROUP_URL}/activity`, () => HttpResponse.json(page)));
}

/** A local copy that holds the group with some expenses. */
async function databaseWith(expenses: Expense[], currencyCode = "EUR"): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(tripIn(currencyCode), 1, tripEntities(expenses))),
    ),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    http.get(`${GROUP_URL}/activity`, () => HttpResponse.json({ entries: [], nextBefore: null })),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: GROUP.id, report: () => undefined });

  return database;
}

/** Opens a page of the group, in a browser history, with some expenses in its local copy. */
async function openTrip(width: number, path: string, expenses: Expense[], currencyCode = "EUR"): Promise<MountedShell> {
  setWindowWidth(width);
  const database = await databaseWith(expenses, currencyCode);
  /* An entry without the state of a router, as the first one of a tab: the previous test left its own. */
  window.history.pushState(null, "", "/");
  const mounted = await mountShellAt(path, createWebHistory(), database);
  await untilGroupShown(mounted.wrapper);

  return mounted;
}

/** The texts of the rows of the list, headings of the days included. */
function rowTexts(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-test="day"], [data-test="expense"]').map((row) => row.text().replace(/\s+/gu, " "));
}

function part(wrapper: VueWrapper, name: string): Omit<DOMWrapper<Element>, "exists"> {
  return wrapper.get(`[data-test="${name}"]`);
}

/** The texts of the lines of a list of the page. */
function lines(wrapper: VueWrapper, name: string): string[] {
  return part(wrapper, name)
    .findAll("li")
    .map((line) => line.text().replace(/\s+/gu, " "));
}

describe("list of the expenses", () => {
  const dinner = expenseOf(2, { title: "Harbor restaurant", date: "2025-12-03" });
  const hotel = expenseOf(1, {
    title: "Hotel",
    date: "2025-12-02",
    categoryId: null,
    payers: [
      { participantId: ANA.id, amountMinor: 6000 },
      { participantId: BEN.id, amountMinor: 3000 },
    ],
  });

  test.each(["phone", "normal", "large"] as const)(
    "shows the expenses under their days, with title, payers, amount and category (%s)",
    async (layout) => {
      const { wrapper } = await openTrip(WIDTHS[layout], EXPENSES_PATH, [hotel, dinner, reimbursementOf(3, 3000)]);
      const rows = rowTexts(wrapper);

      expect(rows).toHaveLength(6);
      expect(rows[0]).toContain("December 3");
      expect(rows[1]).toContain("Ben reimburses Ana");
      expect(rows[1]).toContain(enUS.expense.reimbursement);
      expect(rows[2]).toBe("Wednesday, December 3, 2025");

      for (const text of ["Harbor restaurant", "Ana", "€90.00", RESTAURANT.name]) {
        expect(rows[3]).toContain(text);
      }

      expect(rows[4]).toBe("Tuesday, December 2, 2025");

      for (const text of ["Hotel", "AnaMe, Ben", enUS.expense.uncategorized]) {
        expect(rows[5]).toContain(text);
      }
    },
  );

  test("gives the date, who the expense is for and how it is split, in the table", async () => {
    const forTwo = expenseOf(2, {
      title: "Taxi",
      splitMethod: "amounts",
      shares: [
        { participantId: BEN.id, shareMinor: 5000 },
        { participantId: CHLOE.id, shareMinor: 4000 },
      ],
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [expenseOf(1), forTwo, reimbursementOf(3, 3000)]);
    const [reimbursement, taxi, shared] = wrapper
      .findAll('[data-test="expense"]')
      .map((row) => row.findAll("td").map((cell) => cell.text()));

    expect(shared?.slice(1)).toEqual([
      "Dec 3, 2026",
      `${RESTAURANT.icon} ${RESTAURANT.name}`,
      "AnaMe",
      enUS.expenses.everyone,
      enUS.expenses.splitMethods.even,
      "€90.00",
    ]);
    expect(taxi?.[4]).toBe("Ben, Chloé");
    expect(taxi?.[5]).toBe(enUS.expenses.splitMethods.amounts);
    expect(reimbursement?.[4]).toBe("AnaMe");
    expect(reimbursement?.[5]).toBe("");
  });

  test.each(["phone", "normal"] as const)(
    "marks my participant, and only mine, among the payers (%s)",
    async (layout) => {
      const shared = expenseOf(1, {
        payers: [
          { participantId: BEN.id, amountMinor: 4500 },
          { participantId: ANA.id, amountMinor: 4500 },
        ],
      });
      const { wrapper } = await openTrip(WIDTHS[layout], EXPENSES_PATH, [
        shared,
        expenseOf(2, { payers: [{ participantId: BEN.id, amountMinor: 9000 }] }),
      ]);
      const payers = wrapper.findAll('[data-test="row-payers"]');

      expect(
        payers.map((cell) => cell.findAll('[data-test="me"]').length).toSorted((left, right) => left - right),
      ).toEqual([0, 1]);
      expect(payers.map((cell) => cell.text())).toContain(
        layout === "phone" ? "Ben, AnaMe · Restaurant" : "Ben, AnaMe",
      );
    },
  );

  test("says which day is today and which one is yesterday", async () => {
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [
      expenseOf(1, { date: calendarDateOf(now) }),
      expenseOf(2, { date: calendarDateOf(yesterday) }),
    ]);

    expect(rowTexts(wrapper)[0]).toMatch(/^Today · /u);
    expect(rowTexts(wrapper)[2]).toMatch(/^Yesterday · /u);
  });

  test.each([
    ["EUR", "€1,234.56", "Total €1,234.56"],
    ["JPY", "¥123,456", "Total ¥123,456"],
    ["TND", "TND 123.456", "Total TND 123.456"],
  ])("writes the amounts with the decimals of the currency (%s)", async (currency, amount, total) => {
    const expense = expenseOf(1, {
      amountMinor: 123_456,
      payers: [{ participantId: ANA.id, amountMinor: 123_456 }],
      shares: [{ participantId: BEN.id, shareMinor: 123_456 }],
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [expense], currency);
    const [, row] = rowTexts(wrapper).map((text) => text.replaceAll("\u00A0", " "));

    expect(row).toContain(amount);
    expect(part(wrapper, "total-spent").text().replaceAll("\u00A0", " ")).toBe(total);
  });

  test("draws only the rows of a long list that the window shows, and counts them all", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40);
    const expenses = Array.from({ length: 1000 }, (_, index) => expenseOf(index));
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, expenses);

    expect(rowTexts(wrapper).length).toBeGreaterThan(10);
    expect(rowTexts(wrapper).length).toBeLessThan(100);
    expect(wrapper.get("table").attributes("aria-rowcount")).toBe("1002");
    vi.restoreAllMocks();
  });

  test("says that the group has no expense", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, []);

    expect(wrapper.text()).toContain(enUS.expenses.emptyTitle);
  });
});

describe("beside the list", () => {
  test("shows the balances and the settlement plan on a large window", async () => {
    const { wrapper } = await openTrip(WIDTHS.large, EXPENSES_PATH, [expenseOf(1), reimbursementOf(2, 1000)]);

    expect(wrapper.find('[data-test="expense"]').exists()).toBe(true);
    expect(part(wrapper, "my-balance").text()).toContain("+€50.00");
    expect(lines(wrapper, "balances")).toEqual(["AnaMe+€50.00", "Ben-€20.00", "Chloé-€30.00"]);
    expect(lines(wrapper, "settlement")).toEqual(["Chloé pays AnaMe€30.00", "Ben pays AnaMe€20.00"]);
  });

  test("says that everyone is settled up", async () => {
    const shares = [{ participantId: ANA.id, shareMinor: 9000 }];
    const { wrapper } = await openTrip(WIDTHS.large, EXPENSES_PATH, [expenseOf(1, { shares })]);

    expect(wrapper.text()).toContain(enUS.balance.settled);
  });
});

describe("header of the group", () => {
  test.each(["phone", "normal", "large"] as const)(
    "shows the total spent without the reimbursements (%s)",
    async (layout) => {
      const { wrapper } = await openTrip(WIDTHS[layout], EXPENSES_PATH, [expenseOf(1), reimbursementOf(2, 3000)]);

      expect(part(wrapper, "total-spent").text()).toBe("Total €90.00");
    },
  );

  test("shows the initials of the participants", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, []);
    const initials = part(wrapper, "initials")
      .findAll('[data-slot="fallback"]')
      .map((avatar) => avatar.text());

    expect(initials.toSorted()).toEqual(["A", "B", "C"]);
  });
});

describe("detail of an expense", () => {
  const dinner = expenseOf(1, {
    title: "Harbor restaurant",
    description: "Last evening’s dinner.",
    amountMinor: 8800,
    splitMethod: "shares",
    payers: [
      { participantId: ANA.id, amountMinor: 6000 },
      { participantId: BEN.id, amountMinor: 2800 },
    ],
    shares: [
      { participantId: ANA.id, shareMinor: 2200, weight: 1 },
      { participantId: CHLOE.id, shareMinor: 6600, weight: 3 },
    ],
  });

  test.each(["phone", "normal", "large"] as const)("shows every field and the resolved shares (%s)", async (layout) => {
    const { wrapper } = await openTrip(WIDTHS[layout], pathOf(dinner), [dinner]);

    expect(wrapper.get("h2").text()).toBe("Harbor restaurant");
    expect(part(wrapper, "amount").text()).toBe("€88.00");
    expect(part(wrapper, "date-and-category").text()).toContain("Dec 3, 2026");
    expect(part(wrapper, "date-and-category").text()).toContain(RESTAURANT.name);
    expect(part(wrapper, "description").text()).toBe("Last evening’s dinner.");
    expect(lines(wrapper, "payers")).toEqual(["AnaMe€60.00", "Ben€28.00"]);
    expect(lines(wrapper, "shares")).toEqual(["AnaMe1 share€22.00", "Chloé3 shares€66.00"]);
  });

  test("shows the percentages of the shares", async () => {
    const expense = expenseOf(1, {
      splitMethod: "percentages",
      shares: [
        { participantId: ANA.id, shareMinor: 2250, basisPoints: 2500 },
        { participantId: BEN.id, shareMinor: 6750, basisPoints: 7500 },
      ],
    });
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(expense), [expense]);

    expect(lines(wrapper, "shares")).toEqual(["AnaMe25%€22.50", "Ben75%€67.50"]);
  });

  test("says who received a reimbursement", async () => {
    const reimbursement = reimbursementOf(1, 3000);
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(reimbursement), [reimbursement]);

    expect(wrapper.text()).toContain(enUS.expense.receivedBy);
    expect(lines(wrapper, "payers")).toEqual(["Ben€30.00"]);
    expect(lines(wrapper, "shares")).toEqual(["AnaMe€30.00"]);
  });

  test("says who added the expense from the local copy, and nothing of an edit when there was none", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

    expect(part(wrapper, "authors").text()).toBe("Added by Ben on Dec 3, 2026");
  });

  test("names who edited it last, and an author who left the group, from the activity", async () => {
    const edited = { ...dinner, rev: 3, createdBy: null, updatedAt: "2026-12-05T12:00:00.000Z" };
    const database = await databaseWith([edited]);
    setWindowWidth(WIDTHS.normal);
    let asked: string | null = null;
    server.use(
      http.get(`${GROUP_URL}/activity`, ({ request }) => {
        asked = new URL(request.url).searchParams.get("expenseId");

        return HttpResponse.json({
          entries: [
            entryOf(9, edited, CHLOE, edited.updatedAt),
            entryOf(7, edited, ANA, "2026-12-04T12:00:00.000Z"),
            entryOf(5, edited, BEN, edited.createdAt),
          ],
          nextBefore: null,
        });
      }),
    );
    const { wrapper } = await mountShellAt(pathOf(edited), undefined, database);

    await vi.waitFor(() => {
      expect(part(wrapper, "authors").text()).toBe("Added by Ben on Dec 3, 2026Edited by Chloé on Dec 5, 2026");
    });
    expect(asked).toBe(edited.id);
  });

  test("gives the dates alone when nothing names the authors", async () => {
    const edited = { ...dinner, rev: 2, createdBy: null, updatedAt: "2026-12-05T12:00:00.000Z" };
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(edited), [edited]);
    serveActivity({ entries: [entryOf(9, edited, null, edited.updatedAt)], nextBefore: 9 });

    expect(part(wrapper, "authors").text()).toBe("Added on Dec 3, 2026Edited on Dec 5, 2026");
  });

  test("links to the form that edits the expense", async () => {
    const { wrapper, router } = await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

    await wrapper.get(`a[href="${pathOf(dinner)}/edit"]`).trigger("click");
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(`${pathOf(dinner)}/edit`);
  });

  test("goes back to the list from the last of the expenses opened beside it", async () => {
    const other = expenseOf(2, { title: "Museum" });
    const { wrapper, router } = await openTrip(WIDTHS.large, EXPENSES_PATH, [dinner, other]);

    await wrapper.get(`a[href="${pathOf(dinner)}"]`).trigger("click");
    await flushPromises();
    await wrapper.get(`a[href="${pathOf(other)}"]`).trigger("click");
    await flushPromises();
    expect(wrapper.get("aside h2").text()).toBe("Museum");

    await wrapper.get(`button[aria-label="${enUS.expense.back}"]`).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
    });
  });
});

/** Presses the delete button of the open expense, and waits for the button that confirms. */
async function askToDelete(wrapper: VueWrapper): Promise<HTMLElement> {
  await part(wrapper, "delete").trigger("click");

  return await vi.waitFor(() => {
    const button = document.querySelector<HTMLElement>('[data-test="confirm-delete"]');

    if (button === null) {
      throw new Error("The deletion is not asked to be confirmed.");
    }

    return button;
  });
}

describe("deleting an expense", () => {
  const taxi = expenseOf(1, { title: "Taxi" });
  const museum = expenseOf(2, { title: "Museum" });

  test.each(["phone", "normal", "large"] as const)(
    "sends the deletion once confirmed, and returns to the list without the expense (%s)",
    async (layout) => {
      const { wrapper, router } = await openTrip(WIDTHS[layout], pathOf(taxi), [taxi, museum]);
      const sent: unknown[] = [];
      server.use(
        http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
          const batch = await batchOf(request);
          sent.push(...batch);

          return HttpResponse.json({ results: batch.map(({ mutationId }) => applied(mutationId, 2, 2)) });
        }),
      );

      (await askToDelete(wrapper)).click();

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
        expect(rowTexts(wrapper)).toHaveLength(2);
        expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
      });
      expect(rowTexts(wrapper)[1]).toContain("Museum");
      expect(part(wrapper, "total-spent").text()).toBe("Total €90.00");
    },
  );

  test("deletes nothing when the question is closed", async () => {
    const { wrapper, router } = await openTrip(WIDTHS.normal, pathOf(taxi), [taxi]);
    await askToDelete(wrapper);

    document
      .querySelector('[role="dialog"]')
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });
    expect(router.currentRoute.value.path).toBe(pathOf(taxi));
    expect(part(wrapper, "amount").text()).toBe("€90.00");
  });

  test.each(["phone", "normal", "large"] as const)(
    "says that the open expense is gone once another member deleted it (%s)",
    async (layout) => {
      const { wrapper } = await openTrip(WIDTHS[layout], pathOf(taxi), [taxi, museum]);
      await vi.waitFor(() => {
        expect(part(wrapper, "amount").text()).toBe("€90.00");
      });
      server.use(
        http.get(`${GROUP_URL}/changes`, () =>
          HttpResponse.json(
            changesPage(2, [
              {
                seq: 2,
                entryId: entryIdOf(2),
                entity: "expense",
                entityId: taxi.id,
                op: "delete",
                rev: 2,
                data: null,
                summary: {},
                actorUserId: BEN_USER,
                at: "2026-12-06T10:00:00.000Z",
              },
            ]),
          ),
        ),
      );

      await vi.waitFor(() => {
        // Repeated: coming back to the page while it is still synchronizing starts no other synchronization.
        document.dispatchEvent(new Event("visibilitychange"));
        expect(wrapper.text()).toContain(enUS.expense.gone);
      });
      expect(wrapper.find('[data-test="amount"]').exists()).toBe(false);
      expect(wrapper.find('[data-test="delete"]').exists()).toBe(false);
    },
  );

  test("waits for the synchronization before it says that a linked expense is gone", async () => {
    setWindowWidth(WIDTHS.normal);
    const database = await databaseWith([museum]);
    const caughtUp = Promise.withResolvers<void>();
    server.use(
      http.get(`${GROUP_URL}/changes`, async () => {
        await caughtUp.promise;

        return HttpResponse.json(
          changesPage(2, [
            {
              seq: 2,
              entryId: entryIdOf(2),
              entity: "expense",
              entityId: taxi.id,
              op: "upsert",
              rev: 1,
              data: taxi,
              summary: {},
              actorUserId: BEN_USER,
              at: taxi.createdAt,
            },
          ]),
        );
      }),
    );
    const { wrapper } = await mountShellAt(pathOf(taxi), undefined, database);
    await untilGroupShown(wrapper);

    expect(wrapper.text()).toContain(enUS.states.loading);
    expect(wrapper.text()).not.toContain(enUS.expense.gone);

    caughtUp.resolve();
    await vi.waitFor(() => {
      expect(wrapper.get("h2").text()).toBe("Taxi");
    });
  });

  test("keeps the expense when the server cannot delete it, and tells the failure", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(taxi), [taxi]);
    server.use(http.post(`${GROUP_URL}/mutations`, () => errorResponse(500, "internal_error")));

    (await askToDelete(wrapper)).click();

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.errors.codes.internalError);
    });
  });
});
