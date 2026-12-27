import type { Expense, Participant } from "@spendid/client";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import { TODAY_REFRESH_MS } from "../../config/clock";
import enUS from "../../locales/en-US.json";
import { errorResponse, useMockedApi } from "../support/api";
import { ANA, BEN, BEN_USER, CHLOE, DAN, expenseOf, reimbursementOf, RESTAURANT, tripIn } from "../support/expenses";
import {
  mountShellAt,
  setWindowWidth,
  untilGroupShown,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { changesPage, entryIdOf } from "../support/sync";
import { comeBackToWindow } from "../support/browser";
import { itemLabel, menuItems, openMenu, pickInMenu, screen, type Found } from "../support/screen";
import { toastText, toastTexts, untilToastOf } from "../support/toasts";
import { serveMutations, TRIP, TRIP_URL, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();
afterEach(() => {
  vi.useRealTimers();
});

const EXPENSES_PATH = `/groups/${TRIP.id}/expenses`;

function pathOf(expense: Expense): string {
  return `${EXPENSES_PATH}/${expense.id}`;
}

/**
 * Opens a page of the group, in a browser history, with some expenses in its local copy.
 *
 * The synchronization of the opening is over by then: it would send a change written meanwhile, which the mocked server
 * never lists among its changes, so the next synchronization would send it again.
 */
async function openTrip(
  width: number,
  path: string,
  expenses: Expense[],
  currencyCode = "EUR",
  participants?: Participant[],
): Promise<MountedShell> {
  setWindowWidth(width);
  const database = await tripDatabase(server, { group: tripIn(currencyCode), expenses, participants });
  /* An entry without the state of a router, as the first one of a tab: the previous test left its own. */
  window.history.pushState(null, "", "/");
  const mounted = await mountShellAt(path, createWebHistory(), database);
  await untilGroupShown(mounted.wrapper);
  await untilReadsEnd(mounted.wrapper);

  return mounted;
}

/** The texts of the rows of the list, headings of the periods included. */
function rowTexts(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-test="period"], [data-test="expense"]').map((row) => row.text().replace(/\s+/gu, " "));
}

/** A part of the open expense, or of the page. */
function part(name: string): Found {
  return screen().get(`[data-test="${name}"]`);
}

/** The texts of the lines of a list of the page. */
function lines(name: string): string[] {
  return part(name)
    .findAll("li")
    .map((line) => line.text().replace(/\s+/gu, " "));
}

describe("list of the expenses", () => {
  const dinner = expenseOf(2, { title: "Harbor restaurant", date: "2026-12-02" });
  const hotel = expenseOf(1, {
    title: "Hotel",
    date: "2026-11-30",
    categoryId: null,
    payers: [
      { participantId: ANA.id, amountMinor: 6000 },
      { participantId: BEN.id, amountMinor: 3000 },
    ],
  });

  test.each(["phone", "normal"] as const)(
    "shows the expenses under their periods, with their payers, their amount and the total of the period (%s)",
    async (layout) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 3, 12) });
      const { wrapper } = await openTrip(WIDTHS[layout], EXPENSES_PATH, [hotel, dinner, reimbursementOf(3, 3000)]);
      const [reimbursementHeading, reimbursement, dinnerHeading, dinnerRow, hotelHeading, hotelRow, ...others] =
        rowTexts(wrapper);

      expect(others).toEqual([]);
      expect(reimbursementHeading).toContain("December 3");
      expect(reimbursementHeading).not.toContain("€");
      expect(reimbursement).toContain("Ben reimburses Ana");
      expect(dinnerHeading).toContain("€90.00");
      expect(dinnerRow).toContain("Harbor restaurant");
      expect(dinnerRow).toContain("€90.00");
      expect(hotelHeading).toContain("€90.00");
      expect(hotelRow).toContain("Hotel");
      expect(hotelRow).toContain("Ana(me), Ben");
    },
  );

  test("names an archived participant who shares the expense, rather than saying everyone", async () => {
    const withDan = expenseOf(1, {
      shares: [ANA, BEN, CHLOE, DAN].map(({ id }) => ({ participantId: id, shareMinor: 2250 })),
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [withDan], "EUR", [ANA, BEN, CHLOE, DAN]);

    expect(wrapper.get('[data-test="row-beneficiaries"]').text()).toBe("Ana(me), Ben, Chloé, Dan");
  });

  test("marks my participant, and only mine, among the payers", async () => {
    const shared = expenseOf(1, {
      payers: [
        { participantId: BEN.id, amountMinor: 4500 },
        { participantId: ANA.id, amountMinor: 4500 },
      ],
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [
      shared,
      expenseOf(2, { payers: [{ participantId: BEN.id, amountMinor: 9000 }] }),
    ]);

    expect(wrapper.findAll('[data-test="row-payers"]').map((cell) => cell.text())).toEqual(["Ben", "Ben, Ana(me)"]);
  });

  test("says which day is today, which one is yesterday and what is to come", async () => {
    /* Noon on the clock of the device, whatever its time zone. */
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 1, 12) });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [
      expenseOf(3, { date: "2027-01-09" }),
      expenseOf(1, { date: "2026-12-01" }),
      expenseOf(2, { date: "2026-11-30" }),
    ]);

    expect(rowTexts(wrapper)[0]).toMatch(/^Upcoming · /u);
    expect(rowTexts(wrapper)[2]).toMatch(/^Today · /u);
    expect(rowTexts(wrapper)[4]).toMatch(/^Yesterday · /u);
  });

  test("moves the expenses to the periods of the new day when it stays open past midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date(2026, 11, 1, 12) });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [
      expenseOf(2, { date: "2026-12-02" }),
      expenseOf(1, { date: "2026-12-01" }),
    ]);

    expect(rowTexts(wrapper)[0]).toMatch(/^Upcoming · /u);
    vi.setSystemTime(new Date(2026, 11, 2, 0, 1));
    vi.advanceTimersByTime(TODAY_REFRESH_MS);
    await flushPromises();

    expect(rowTexts(wrapper)[0]).toMatch(/^Today · /u);
    expect(rowTexts(wrapper)[2]).toMatch(/^Yesterday · /u);
  });

  test("writes the amounts with the decimals of the currency", async () => {
    const expense = expenseOf(1, {
      amountMinor: 123_456,
      payers: [{ participantId: ANA.id, amountMinor: 123_456 }],
      shares: [{ participantId: BEN.id, shareMinor: 123_456 }],
    });
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [expense], "JPY");

    expect(rowTexts(wrapper)[1]).toContain("¥123,456");
  });

  test("draws only the rows of a long list that the window shows, and counts them all", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40);
    const expenses = Array.from({ length: 1000 }, (_, index) => expenseOf(index));
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, expenses);

    expect(rowTexts(wrapper).length).toBeGreaterThan(10);
    expect(rowTexts(wrapper).length).toBeLessThan(100);
    expect(wrapper.get("table").attributes("aria-rowcount")).toBe("1002");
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

  test("shows every field and the resolved shares", async () => {
    await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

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

  test("shows the expense without an alert while the server is unreachable", async () => {
    setWindowWidth(WIDTHS.normal);
    const database = await tripDatabase(server, { expenses: [dinner] });
    let reads = 0;
    server.use(
      http.get(`${TRIP_URL}/activity`, () => {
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
    expect(toastTexts()).toEqual([]);
  });

  test("links to the forms that edit and copy the expense", async () => {
    await openTrip(WIDTHS.normal, pathOf(dinner), [dinner]);

    expect(
      screen()
        .find(`a[href="${pathOf(dinner)}/edit"]`)
        .exists(),
    ).toBe(true);
    expect(part("duplicate").attributes("href")).toBe(`${EXPENSES_PATH}/new?duplicate=${dinner.id}`);
  });

  test.each(["phone", "large"] as const)(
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
function rowActions(wrapper: VueWrapper, title: string): Found {
  const row = wrapper.findAll('[data-test="expense"]').find((line) => line.text().includes(title));

  if (row === undefined) {
    throw new Error(`No row shows "${title}".`);
  }

  return row.get('[data-test="expense-actions"]');
}

/** Waits for the button that confirms a deletion. */
async function confirmButton(): Promise<HTMLElement> {
  return await vi.waitFor(() => {
    const button = document.querySelector<HTMLElement>('[data-test="confirm"]');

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
    const links = (await openMenu(rowActions(wrapper, "Taxi"))).map((item) => [
      itemLabel(item),
      item.getAttribute("href"),
    ]);

    expect(links).toEqual([
      [enUS.expense.edit, `${pathOf(taxi)}/edit`],
      [enUS.expense.duplicate, `${EXPENSES_PATH}/new?duplicate=${taxi.id}`],
      [enUS.expense.delete, null],
    ]);
  });

  test("opens with a right click on the row, and leaves the browser its own menu elsewhere", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);
    const heading = wrapper.get('[data-test="period"]').element;
    const onHeading = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

    heading.dispatchEvent(onHeading);
    await flushPromises();
    expect(onHeading.defaultPrevented).toBe(false);
    expect(menuItems()).toEqual([]);

    const cell = wrapper.get('[data-test="expense"] td').element;
    cell.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));

    await vi.waitFor(() => {
      expect(menuItems().map(itemLabel)).toEqual([enUS.expense.edit, enUS.expense.duplicate, enUS.expense.delete]);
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
      expect(menuItems().map(itemLabel)).toEqual(labels);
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
      expect(menuItems().map(itemLabel)).toEqual(labels);
    });
    await card.trigger("click", { button: 0 });
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
  });
});

/** A button of the row of an expense, which the row shows where it is wide enough. */
function rowButton(wrapper: VueWrapper, title: string, action: string): Found<HTMLElement> {
  const row = wrapper.findAll('[data-test="expense"]').find((line) => line.text().includes(title));

  if (row === undefined) {
    throw new Error(`No row shows "${title}".`);
  }

  return row.get<HTMLElement>(`[data-test="expense-${action}"]`);
}

/** Presses the down arrow on an element. */
function pressDown(target: Element): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
  target.dispatchEvent(event);

  return event;
}

describe("arrows of the keyboard", () => {
  const expenses = Array.from({ length: 10 }, (_, index) => expenseOf(index + 1));

  test("go to an expense from the page, and stay to the panel of the group once it has the focus", async () => {
    const { wrapper } = await openTrip(WIDTHS.large, EXPENSES_PATH, expenses);
    const tab = wrapper.get<HTMLElement>("[data-panel-collapsed] a").element;

    tab.focus();
    expect(pressDown(tab).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(tab);

    tab.blur();
    pressDown(document.body);
    expect(document.activeElement?.closest('[data-test="expense"]')).not.toBeNull();
  });

  test("go from the search to an expense it found", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, expenses);
    const search = wrapper.get<HTMLElement>('input[type="search"]').element;

    search.focus();
    pressDown(search);

    expect(document.activeElement?.closest('[data-test="expense"]')).not.toBeNull();
  });
});

describe("buttons of an expense of the table", () => {
  const taxi = expenseOf(1, { title: "Taxi" });

  test.each([
    ["edit", `${pathOf(taxi)}/edit`],
    ["duplicate", `${EXPENSES_PATH}/new?duplicate=${taxi.id}`],
  ])("open the form that they name (%s)", async (action, address) => {
    const { wrapper, router } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);

    await rowButton(wrapper, "Taxi", action).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(address);
    });
  });

  test("asks before it deletes the expense", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi]);
    const sent = serveMutations(server);

    await rowButton(wrapper, "Taxi", "delete").trigger("click");
    (await confirmButton()).click();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id }]);
    });
  });
});

describe("deleting an expense", () => {
  const taxi = expenseOf(1, { title: "Taxi" });
  const museum = expenseOf(2, { title: "Museum" });

  test("deletes an expense from the menu of its row, once confirmed", async () => {
    const { wrapper, router } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi, museum]);
    const sent = serveMutations(server);

    await pickInMenu(rowActions(wrapper, "Taxi"), enUS.expense.delete);
    (await confirmButton()).click();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
    });
    expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
    expect(rowTexts(wrapper).some((text) => text.includes("Taxi"))).toBe(false);
  });

  test("gives the focus of the deleted row to the expense beside it", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, EXPENSES_PATH, [taxi, museum]);
    serveMutations(server);
    const remove = rowButton(wrapper, "Taxi", "delete");

    remove.element.focus();
    await remove.trigger("click");
    (await confirmButton()).click();

    await vi.waitFor(() => {
      expect(document.activeElement?.closest('[data-test="expense"]')?.textContent).toContain("Museum");
    });
  });

  test("sends the deletion once confirmed, and returns to the list without the expense", async () => {
    const { wrapper, router } = await openTrip(WIDTHS.phone, pathOf(taxi), [taxi, museum]);
    const sent = serveMutations(server);

    (await askToDelete()).click();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
      expect(rowTexts(wrapper)).toHaveLength(2);
      expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
    });
    expect(rowTexts(wrapper)[1]).toContain("Museum");
  });

  test("deletes nothing when the question is closed", async () => {
    const { router } = await openTrip(WIDTHS.normal, pathOf(taxi), [taxi]);
    const sent = serveMutations(server);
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

  test("says that the open expense is gone once another member deleted it", async () => {
    await openTrip(WIDTHS.normal, pathOf(taxi), [taxi, museum]);
    await vi.waitFor(() => {
      expect(part("amount").text()).toBe("€90.00");
    });
    server.use(
      http.get(`${TRIP_URL}/changes`, () =>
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
    comeBackToWindow();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.expense.gone);
    });
    expect(screen().find('[data-test="amount"]').exists()).toBe(false);
    expect(screen().find('[data-test="delete"]').exists()).toBe(false);
  });

  test("waits for the synchronization before it says that a linked expense is gone", async () => {
    setWindowWidth(WIDTHS.normal);
    const database = await tripDatabase(server, { expenses: [museum] });
    const caughtUp = Promise.withResolvers<void>();
    server.use(
      http.get(`${TRIP_URL}/changes`, async () => {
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

  test("keeps the deletion waiting when the server fails, says that it is kept, and sends it later", async () => {
    const { wrapper } = await openTrip(WIDTHS.normal, pathOf(taxi), [taxi, museum]);
    server.use(http.post(`${TRIP_URL}/mutations`, () => errorResponse(500, "internal_error")));

    (await askToDelete()).click();

    expect(toastText(await untilToastOf("info"), "title")).toBe(enUS.toasts.changesKept.title);
    expect(rowTexts(wrapper).some((text) => text.includes("Taxi"))).toBe(false);

    const sent = serveMutations(server);
    comeBackToWindow();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.delete", entityId: taxi.id, baseRev: 1 }]);
    });
  });
});
