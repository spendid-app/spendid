import type { ActivityEntry, ActivityPage, ActivityPerson, Expense, Membership, Participant } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import { EXPENSE_ROW_HEIGHTS, EXPENSE_TABLE_HEADER_HEIGHT } from "../../config/expenses";
import { calendarDateOf } from "../../lib/dates";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import {
  ANA,
  ANA_USER,
  ANA_WITHOUT_PARTICIPANT,
  BEN,
  BEN_USER,
  CHLOE,
  DAN,
  expenseOf,
  reimbursementOf,
  RESTAURANT,
  tripEntities,
  tripIn,
} from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { applied, batchOf, changesPage, entryIdOf, snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const EXPENSES_PATH = `/groups/${GROUP.id}/expenses`;

function pathOf(expense: Expense): string {
  return `${EXPENSES_PATH}/${expense.id}`;
}

/** An entry of the activity of an expense, written by a participant or by a member who is none of them. */
function entryOf(seq: number, expense: Expense, actor: ActivityPerson | null, at: string): ActivityEntry {
  return {
    seq,
    entity: "expense",
    entityId: expense.id,
    op: "upsert",
    actor: actor === null ? null : { id: actor.id, name: actor.name },
    member: null,
    bySomeoneElse: false,
    participants: [],
    summary: {},
    at,
  };
}

function serveActivity(page: ActivityPage): void {
  server.use(http.get(`${GROUP_URL}/activity`, () => HttpResponse.json(page)));
}

/** A local copy that holds the group with some expenses. */
async function databaseWith(
  expenses: Expense[],
  currencyCode = "EUR",
  participants?: Participant[],
  memberships?: Membership[],
): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(tripIn(currencyCode), 1, tripEntities(expenses, participants, memberships))),
    ),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    http.get(`${GROUP_URL}/activity`, () => HttpResponse.json({ entries: [], nextBefore: null })),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: GROUP.id, report: () => undefined });

  return database;
}

/** Opens a page of the group, in a browser history, with some expenses in its local copy. */
async function openTrip(
  width: number,
  path: string,
  expenses: Expense[],
  currencyCode = "EUR",
  participants?: Participant[],
): Promise<MountedShell> {
  setWindowWidth(width);
  const database = await databaseWith(expenses, currencyCode, participants);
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

/** The whole document: an expense opens in a modal, which is drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

/** A part of the open expense, or of the page. */
function part(name: string): Omit<DOMWrapper<Element>, "exists"> {
  return screen().get(`[data-test="${name}"]`);
}

/** Scrolls the area of the list of the expenses to a distance from its top. */
function scrollList(wrapper: VueWrapper, scrollTop: number): void {
  const area = wrapper.get("table").element.closest(".overflow-y-auto");
  Object.defineProperty(area, "scrollTop", { configurable: true, value: scrollTop });
  area?.dispatchEvent(new Event("scroll"));
}

/** The texts of the lines of a list of the page. */
function lines(name: string): string[] {
  return part(name)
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
      expect(rows[0]).not.toContain("€");
      expect(rows[2]).toBe("Wednesday, December 3, 2025 · €90.00");

      for (const text of ["Harbor restaurant", "Ana", "€90.00", RESTAURANT.name, "Dec 3, 2025"]) {
        expect(rows[3]).toContain(text);
      }

      expect(rows[4]).toBe("Tuesday, December 2, 2025 · €90.00");

      for (const text of ["Hotel", "Ana(me), Ben", enUS.expense.uncategorized]) {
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

    expect(shared?.slice(1, 7)).toEqual([
      "€90.00",
      "Ana(me)",
      enUS.expenses.everyone,
      `${RESTAURANT.icon} ${RESTAURANT.name}`,
      enUS.expenses.splitMethods.even,
      "Dec 3, 2026",
    ]);
    expect(taxi?.[3]).toBe("Ben, Chloé");
    expect(taxi?.[5]).toBe(enUS.expenses.splitMethods.amounts);
    expect(reimbursement?.[3]).toBe("Ana(me)");
    expect(reimbursement?.[5]).toBe("");
  });

  test("names an archived participant who shares the expense, rather than saying everyone", async () => {
    const withDan = expenseOf(1, {
      shares: [ANA, BEN, CHLOE, DAN].map(({ id }) => ({ participantId: id, shareMinor: 2250 })),
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [withDan], "EUR", [ANA, BEN, CHLOE, DAN]);
    const cells = wrapper.get('[data-test="expense"]').findAll("td");

    expect(cells[3]?.text()).toBe("Ana(me), Ben, Chloé, Dan");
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
        layout === "phone" ? `Ben, Ana(me) · ${RESTAURANT.icon} Restaurant` : "Ben, Ana(me)",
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
    ["EUR", "€1,234.56"],
    ["JPY", "¥123,456"],
    ["TND", "TND 123.456"],
  ])("writes the amounts with the decimals of the currency (%s)", async (currency, amount) => {
    const expense = expenseOf(1, {
      amountMinor: 123_456,
      payers: [{ participantId: ANA.id, amountMinor: 123_456 }],
      shares: [{ participantId: BEN.id, shareMinor: 123_456 }],
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [expense], currency);
    const [, row] = rowTexts(wrapper).map((text) => text.replaceAll("\u00A0", " "));

    expect(row).toContain(amount);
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

  test("keeps the heading of the day of the top row in sight, however far its day scrolled", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40);
    const expenses = Array.from({ length: 500 }, (_, index) => expenseOf(index));
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, expenses);

    scrollList(wrapper, 10_000);

    await vi.waitFor(() => {
      expect(Number(wrapper.get('[data-test="expense"]').attributes("data-index"))).toBeGreaterThan(100);
    });
    expect(wrapper.get('[data-test="stuck-day"]').text()).toContain("December 3");
    vi.restoreAllMocks();
  });

  test("lets the heading of the next day push up the one at the top", async () => {
    const expenses = [
      ...Array.from({ length: 10 }, (_, index) => expenseOf(index, { date: "2026-12-03" })),
      expenseOf(10, { date: "2026-12-02" }),
    ];
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, expenses);
    const { table } = EXPENSE_ROW_HEIGHTS;
    /* The heading of the second day, after the first one and its ten expenses. */
    const nextDayStart = table.day + 10 * table.expense;

    scrollList(wrapper, nextDayStart - EXPENSE_TABLE_HEADER_HEIGHT - 16);

    await vi.waitFor(() => {
      expect(wrapper.get<HTMLElement>('[data-test="stuck-day"]').element.style.transform).toBe(
        `translateY(${16 - table.day}px)`,
      );
    });
    expect(wrapper.get('[data-test="stuck-day"]').text()).toContain("December 3");
  });

  test("says that the group has no expense", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, []);

    expect(wrapper.text()).toContain(enUS.expenses.emptyTitle);
  });
});

describe("header of the group", () => {
  test("shows the initials of the participants", async () => {
    await openTrip(WIDTHS.normal, EXPENSES_PATH, []);
    const initials = part("initials")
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
    await openTrip(WIDTHS[layout], pathOf(dinner), [dinner]);

    expect(screen().get('[role="dialog"] h2').text()).toBe("Harbor restaurant");
    expect(part("amount").text()).toBe("€88.00");
    expect(part("category").text()).toContain(RESTAURANT.name);
    expect(part("date").text()).toBe("Dec 3, 2026");
    expect(part("description").text()).toBe("Last evening’s dinner.");
    expect(lines("payers")).toEqual(["Ana(me)€60.00", "Ben€28.00"]);
    expect(lines("shares")).toEqual(["Ana(me)1 share€22.00", "Chloé3 shares€66.00"]);
    expect(part("split-method").text()).toBe("Split by shares");
  });

  test("shows the percentages of the shares", async () => {
    const expense = expenseOf(1, {
      splitMethod: "percentages",
      shares: [
        { participantId: ANA.id, shareMinor: 2250, basisPoints: 2500 },
        { participantId: BEN.id, shareMinor: 6750, basisPoints: 7500 },
      ],
    });
    await openTrip(WIDTHS.normal, pathOf(expense), [expense]);

    expect(lines("shares")).toEqual(["Ana(me)25%€22.50", "Ben75%€67.50"]);
  });

  test("says who received a reimbursement", async () => {
    const reimbursement = reimbursementOf(1, 3000);
    await openTrip(WIDTHS.normal, pathOf(reimbursement), [reimbursement]);

    expect(screen().text()).toContain(enUS.expense.receivedBy);
    expect(screen().find('[data-test="split-method"]').exists()).toBe(false);
    expect(lines("payers")).toEqual(["Ben€30.00"]);
    expect(lines("shares")).toEqual(["Ana(me)€30.00"]);
  });

  test("says who added the expense from the local copy, and nothing of an edit when there was none", async () => {
    await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

    expect(part("authors").text()).toBe("Added by Ben on Dec 3, 2026");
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
    await mountShellAt(pathOf(edited), undefined, database);

    await vi.waitFor(() => {
      expect(part("authors").text()).toBe("Added by Ben on Dec 3, 2026Edited by Chloé on Dec 5, 2026");
    });
    expect(asked).toBe(edited.id);
  });

  test("names the account of an author who is none of the participants, from the activity", async () => {
    const database = await databaseWith(
      [{ ...dinner, createdBy: ANA_USER }],
      "EUR",
      undefined,
      ANA_WITHOUT_PARTICIPANT,
    );
    setWindowWidth(WIDTHS.normal);
    serveActivity({
      entries: [entryOf(5, dinner, { id: null, name: "Ana Lima" }, dinner.createdAt)],
      nextBefore: null,
    });
    await mountShellAt(pathOf(dinner), undefined, database);

    await vi.waitFor(() => {
      expect(part("authors").text()).toBe("Added by Ana Lima on Dec 3, 2026");
    });
  });

  test("names the author as the participant they were then, not the one they became since", async () => {
    const database = await databaseWith([dinner]);
    setWindowWidth(WIDTHS.normal);
    serveActivity({ entries: [entryOf(5, dinner, CHLOE, dinner.createdAt)], nextBefore: null });
    await mountShellAt(pathOf(dinner), undefined, database);

    await vi.waitFor(() => {
      expect(part("authors").text()).toBe("Added by Chloé on Dec 3, 2026");
    });
  });

  test("names no one when the activity names the author no more, even if they are another participant now", async () => {
    const database = await databaseWith([dinner]);
    setWindowWidth(WIDTHS.normal);
    serveActivity({ entries: [entryOf(5, dinner, null, dinner.createdAt)], nextBefore: null });
    await mountShellAt(pathOf(dinner), undefined, database);

    await vi.waitFor(() => {
      expect(part("authors").text()).toBe("Added on Dec 3, 2026");
    });
  });

  test("gives the dates alone when nothing names the authors", async () => {
    const edited = { ...dinner, rev: 2, createdBy: null, updatedAt: "2026-12-05T12:00:00.000Z" };
    const database = await databaseWith([edited]);
    setWindowWidth(WIDTHS.normal);
    let reads = 0;
    server.use(
      http.get(`${GROUP_URL}/activity`, () => {
        reads += 1;

        return HttpResponse.json({ entries: [entryOf(9, edited, null, edited.updatedAt)], nextBefore: 9 });
      }),
    );
    await mountShellAt(pathOf(edited), undefined, database);
    await vi.waitFor(() => {
      expect(reads).toBe(1);
    });
    await flushPromises();

    expect(part("authors").text()).toBe("Added on Dec 3, 2026Edited on Dec 5, 2026");
  });

  test("shows the expense without an alert while the server is unreachable", async () => {
    setWindowWidth(WIDTHS.normal);
    const database = await databaseWith([dinner]);
    let reads = 0;
    server.use(
      http.get(`${GROUP_URL}/activity`, () => {
        reads += 1;

        return HttpResponse.error();
      }),
    );
    window.history.pushState(null, "", "/");
    const { wrapper } = await mountShellAt(pathOf(dinner), createWebHistory(), database);
    await untilGroupShown(wrapper);
    await flushPromises();

    expect(reads).toBeGreaterThan(0);
    expect(part("authors").text()).toContain("Dec 3, 2026");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  test("links to the form that copies the expense", async () => {
    const { router } = await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

    await part("duplicate").trigger("click");
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe(`${EXPENSES_PATH}/new?duplicate=${dinner.id}`);
  });

  test("links to the form that edits the expense", async () => {
    const { router } = await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

    await screen()
      .get(`a[href="${pathOf(dinner)}/edit"]`)
      .trigger("click");
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(`${pathOf(dinner)}/edit`);
  });

  test.each(["phone", "normal", "large"] as const)(
    "opens an expense of the list in a modal over it, and goes back to the list as it closes (%s)",
    async (layout) => {
      const { wrapper, router } = await openTrip(WIDTHS[layout], EXPENSES_PATH, [dinner]);

      await wrapper.get(`a[href="${pathOf(dinner)}"]`).trigger("click");
      await flushPromises();

      expect(screen().get('[role="dialog"] h2').text()).toBe("Harbor restaurant");
      expect(rowTexts(wrapper).some((text) => text.includes("Harbor restaurant"))).toBe(true);

      await screen().get('[role="dialog"] button[aria-label="Close"]').trigger("click");

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
      });
    },
  );
});

/** The button of the row of an expense that opens its menu. */
function rowActions(wrapper: VueWrapper, title: string): Omit<DOMWrapper<Element>, "exists"> {
  const row = wrapper.findAll('[data-test="expense"]').find((line) => line.text().includes(title));

  if (row === undefined) {
    throw new Error(`No row shows "${title}".`);
  }

  return row.get('[data-test="expense-actions"]');
}

/** The items of the menu on screen, which is drawn outside of the mounted application. */
function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

/** Opens a menu with a press on its button, and waits for one of its items. */
async function menuItem(button: Omit<DOMWrapper<Element>, "exists">, label: string): Promise<HTMLElement> {
  button.element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
  await button.trigger("click");

  return await vi.waitFor(() => {
    const item = menuItems().find((element) => element.textContent?.includes(label));

    if (item === undefined) {
      throw new Error(`The menu has no "${label}".`);
    }

    return item;
  });
}

/** Waits for the button that confirms a deletion. */
async function confirmButton(): Promise<HTMLElement> {
  return await vi.waitFor(() => {
    const button = document.querySelector<HTMLElement>('[data-test="confirm-delete"]');

    if (button === null) {
      throw new Error("The deletion is not asked to be confirmed.");
    }

    return button;
  });
}

/** Presses the delete button of the open expense, and waits for the button that confirms. */
async function askToDelete(): Promise<HTMLElement> {
  await part("delete").trigger("click");

  return await confirmButton();
}

describe("menu of an expense of the table", () => {
  const taxi = expenseOf(1, { title: "Taxi" });

  test("edits or duplicates the expense", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);
    await menuItem(rowActions(wrapper, "Taxi"), enUS.expense.edit);
    const links = menuItems().map((item) => [item.textContent?.trim(), item.getAttribute("href")]);

    expect(links).toEqual([
      [enUS.expense.edit, `${pathOf(taxi)}/edit`],
      [enUS.expense.duplicate, `${EXPENSES_PATH}/new?duplicate=${taxi.id}`],
      [enUS.expense.delete, null],
    ]);
  });

  test("opens with a right click on the row, and leaves the browser its own menu elsewhere", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);
    const heading = wrapper.get('[data-test="day"]').element;
    const onHeading = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

    heading.dispatchEvent(onHeading);
    await flushPromises();
    expect(onHeading.defaultPrevented).toBe(false);
    expect(menuItems()).toEqual([]);

    const cell = wrapper.get('[data-test="expense"] td').element;
    cell.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));

    await vi.waitFor(() => {
      expect(menuItems().map((item) => item.textContent?.trim())).toEqual([
        enUS.expense.edit,
        enUS.expense.duplicate,
        enUS.expense.delete,
      ]);
    });
  });

  test("opens on a long press, which fires no right click on every browser", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);
    const cell = wrapper.get('[data-test="expense"] td').element;

    cell.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", clientX: 10, clientY: 10 }),
    );

    await vi.waitFor(() => {
      expect(menuItems().map((item) => item.getAttribute("href"))).toEqual([
        `${pathOf(taxi)}/edit`,
        `${EXPENSES_PATH}/new?duplicate=${taxi.id}`,
        null,
      ]);
    });
  });
});

describe("menu of an expense card of a phone", () => {
  const taxi = expenseOf(1, { title: "Taxi" });
  const labels = [enUS.expense.edit, enUS.expense.duplicate, enUS.expense.delete];

  test("opens with a right click, and asks to confirm the deletion it offers", async () => {
    const { wrapper } = await openTrip(WIDTHS.phone, EXPENSES_PATH, [taxi]);

    await wrapper.get('[data-test="expense"] a').trigger("contextmenu");
    await vi.waitFor(() => {
      expect(menuItems().map((item) => item.textContent?.trim())).toEqual(labels);
    });
    menuItems()[2]?.click();

    expect(await confirmButton()).toBeDefined();
  });

  test("opens on a long press, whose lifted finger does not open the expense", async () => {
    const { wrapper, router } = await openTrip(WIDTHS.phone, EXPENSES_PATH, [taxi]);
    const card = wrapper.get('[data-test="expense"] a');

    await card.trigger("pointerdown", { pointerType: "touch" });
    await card.trigger("contextmenu");
    await vi.waitFor(() => {
      expect(menuItems().map((item) => item.textContent?.trim())).toEqual(labels);
    });
    await card.trigger("click", { button: 0 });
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
  });
});

/** A button of the row of an expense, which the row shows where it is wide enough. */
function rowButton(wrapper: VueWrapper, title: string, action: string): Omit<DOMWrapper<Element>, "exists"> {
  const row = wrapper.findAll('[data-test="expense"]').find((line) => line.text().includes(title));

  if (row === undefined) {
    throw new Error(`No row shows "${title}".`);
  }

  return row.get(`[data-test="expense-${action}"]`);
}

/** The text of the tooltip on screen, which is drawn outside of the mounted application. */
function tooltipText(): string | undefined {
  return document.querySelector('[role="tooltip"]')?.textContent ?? undefined;
}

/** Rests the mouse on an element, at a distance from the left of the window. */
function pointAt(element: Element, clientX = 0): void {
  element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX, pointerType: "mouse" }));
}

describe("buttons of an expense of the table", () => {
  const taxi = expenseOf(1, { title: "Taxi" });

  test.each([
    ["edit", `${pathOf(taxi)}/edit`],
    ["duplicate", `${EXPENSES_PATH}/new?duplicate=${taxi.id}`],
  ])("opens the screen of an action (%s)", async (action, path) => {
    const { wrapper, router } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);

    await rowButton(wrapper, "Taxi", action).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(path);
    });
  });

  test("asks before it deletes the expense", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);
    const sent = recordSent();

    await rowButton(wrapper, "Taxi", "delete").trigger("click");
    (await confirmButton()).click();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id }]);
    });
  });
});

/** Lays the cells of each row side by side, a hundred pixels wide each. */
function layOutCells(): void {
  vi.spyOn(HTMLTableCellElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLTableCellElement,
  ) {
    return DOMRect.fromRect({ x: this.cellIndex * 100, y: 0, width: 100, height: 40 });
  });
}

describe("tooltips of the table", () => {
  test("gives what each beneficiary owes, over the cell under the pointer", async () => {
    layOutCells();
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [expenseOf(1)]);
    const link = wrapper.get('[data-test="expense"] a').element;

    pointAt(link, 350);

    await vi.waitFor(() => {
      expect(tooltipText()).toBe("Ana: €30.00\nBen: €30.00\nChloé: €30.00");
    });
    vi.restoreAllMocks();
  });

  test("gives the description of an expense over its title, and nothing over a cell that shows everything", async () => {
    layOutCells();
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [
      expenseOf(1, { title: "Taxi", description: "From the airport" }),
    ]);
    const link = wrapper.get('[data-test="expense"] a').element;

    pointAt(link, 50);
    await vi.waitFor(() => {
      expect(tooltipText()).toBe("Taxi\nFrom the airport");
    });

    pointAt(link, 150);
    await vi.waitFor(() => {
      expect(tooltipText()).toBeUndefined();
    });
    vi.restoreAllMocks();
  });

  test("names a button of a row", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [expenseOf(1, { title: "Taxi" })]);

    pointAt(rowButton(wrapper, "Taxi", "duplicate").element);

    await vi.waitFor(() => {
      expect(tooltipText()).toBe(enUS.expense.duplicate);
    });
  });
});

/** Records the changes that the outbox sends, and applies them. */
function recordSent(): unknown[] {
  const sent: unknown[] = [];
  server.use(
    http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      sent.push(...batch);

      return HttpResponse.json({ results: batch.map(({ mutationId }) => applied(mutationId, 2, 2)) });
    }),
  );

  return sent;
}

describe("deleting an expense", () => {
  const taxi = expenseOf(1, { title: "Taxi" });
  const museum = expenseOf(2, { title: "Museum" });

  test.each(["normal", "large"] as const)(
    "deletes an expense from the menu of its row, once confirmed (%s)",
    async (layout) => {
      const { wrapper, router } = await openTrip(WIDTHS[layout], EXPENSES_PATH, [taxi, museum]);
      const sent = recordSent();

      (await menuItem(rowActions(wrapper, "Taxi"), enUS.expense.delete)).click();
      (await confirmButton()).click();

      await vi.waitFor(() => {
        expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
        expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
      });
      expect(rowTexts(wrapper).some((text) => text.includes("Taxi"))).toBe(false);
    },
  );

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

      (await askToDelete()).click();

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
        expect(rowTexts(wrapper)).toHaveLength(2);
        expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
      });
      expect(rowTexts(wrapper)[1]).toContain("Museum");
    },
  );

  test("deletes nothing when the question is closed", async () => {
    const { router } = await openTrip(WIDTHS.normal, pathOf(taxi), [taxi]);
    const sent = recordSent();
    await askToDelete();

    /* The question opens over the modal of the expense, which stays. */
    [...document.querySelectorAll('[role="dialog"]')]
      .at(-1)
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    await vi.waitFor(() => {
      expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    });
    expect(router.currentRoute.value.path).toBe(pathOf(taxi));
    expect(part("amount").text()).toBe("€90.00");
    expect(sent).toEqual([]);
  });

  test.each(["phone", "normal", "large"] as const)(
    "says that the open expense is gone once another member deleted it (%s)",
    async (layout) => {
      await openTrip(WIDTHS[layout], pathOf(taxi), [taxi, museum]);
      await vi.waitFor(() => {
        expect(part("amount").text()).toBe("€90.00");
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
        expect(screen().text()).toContain(enUS.expense.gone);
      });
      expect(screen().find('[data-test="amount"]').exists()).toBe(false);
      expect(screen().find('[data-test="delete"]').exists()).toBe(false);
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

    expect(screen().text()).toContain(enUS.states.loading);
    expect(screen().text()).not.toContain(enUS.expense.gone);

    caughtUp.resolve();
    await vi.waitFor(() => {
      expect(screen().get('[role="dialog"] h2').text()).toBe("Taxi");
    });
  });

  test("keeps the deletion waiting when the server fails, tells the failure, and sends it later", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(taxi), [taxi, museum]);
    server.use(http.post(`${GROUP_URL}/mutations`, () => errorResponse(500, "internal_error")));

    (await askToDelete()).click();

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.errors.codes.internalError);
    });
    expect(rowTexts(wrapper).some((text) => text.includes("Taxi"))).toBe(false);

    const sent = recordSent();
    document.dispatchEvent(new Event("visibilitychange"));

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
    });
  });
});
