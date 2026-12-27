import type { Expense } from "@spendid/client";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import { TODAY_REFRESH_MS } from "../../config/clock";
import enUS from "../../locales/en-US.json";
import { useMockedApi } from "../support/api";
import { BEN, CHLOE, expenseOf, reimbursementOf } from "../support/expenses";
import { screen } from "../support/screen";
import {
  mountShellAt,
  setWindowWidth,
  untilGroupShown,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { pressToastAction, toastElements } from "../support/toasts";
import { serveMutations, TRIP, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();
afterEach(() => {
  vi.useRealTimers();
});

const GROUP_PATH = `/groups/${TRIP.id}`;
const EXPENSES_PATH = `${GROUP_PATH}/expenses`;

const dinner = expenseOf(1, { title: "Dinner", date: "2026-12-03" });
const fuel = expenseOf(2, {
  title: "Fuel",
  date: "2026-11-02",
  categoryId: null,
  payers: [{ participantId: BEN.id, amountMinor: 9000 }],
  shares: [{ participantId: CHLOE.id, shareMinor: 9000 }],
});
const paidBack = reimbursementOf(3, 3000);

/** Opens a page of the group with three expenses, once its first synchronization is over. */
async function openTrip(path: string, width: number = WIDTHS.normal, expenses?: Expense[]): Promise<MountedShell> {
  /* Noon on the clock of the device: the periods of the list are counted from today. */
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date(2026, 11, 3, 12) });
  setWindowWidth(width);
  const database = await tripDatabase(server, { expenses: expenses ?? [dinner, fuel, paidBack] });
  window.history.pushState(null, "", "/");
  const mounted = await mountShellAt(path, createWebHistory(), database);
  await untilGroupShown(mounted.wrapper);
  await untilReadsEnd(mounted.wrapper);

  return mounted;
}

/** Titles of the expenses of the list. */
function titles(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-test="expense"] a').map((link) => link.text());
}

async function untilTitlesAre(wrapper: VueWrapper, expected: string[]): Promise<void> {
  await vi.waitFor(() => {
    expect(titles(wrapper)).toEqual(expected);
  });
}

function searchOf(wrapper: VueWrapper): ReturnType<VueWrapper["get"]> {
  return wrapper.get(`input[aria-label="${enUS.expenses.search}"]`);
}

/** Opens the panel of the filters, and picks one of its options by the start of its label. */
async function pick(wrapper: VueWrapper, role: "checkbox" | "radio", label: string): Promise<void> {
  const open = wrapper.findAll("main button").find((button) => button.text() === enUS.filters.open);
  await open?.trigger("click");
  const option = await vi.waitUntil(() =>
    [...document.querySelectorAll<HTMLElement>(`[role="dialog"] [role="${role}"]`)].find((element) =>
      element.closest("div")?.parentElement?.textContent.trim().startsWith(label),
    ),
  );
  option.click();
  await flushPromises();
}

/** The link of a section of the group, in its tabs. */
function sectionLink(wrapper: VueWrapper, section: "expenses" | "balance"): ReturnType<VueWrapper["get"]> {
  const link = wrapper
    .get(`nav[aria-label="${enUS.group.sections}"]`)
    .findAll("a")
    .find((candidate) => candidate.text().includes(enUS.group.sectionNames[section]));

  if (link === undefined) {
    throw new Error(`The tabs have no "${section}".`);
  }

  return link;
}

describe("search and filters of the expenses", () => {
  test("narrow the list and its periods, and stay in the address", async () => {
    const lunch = expenseOf(4, { title: "Lunch", date: dinner.date, amountMinor: 2000 });
    const { wrapper, router } = await openTrip(EXPENSES_PATH, WIDTHS.normal, [dinner, lunch, fuel]);
    const periodsSpent = (): string[] =>
      wrapper.findAll('[data-test="period"] [data-test="period-spent"]').map((spent) => spent.text());

    expect(periodsSpent()).toEqual(["€110.00", "€90.00"]);
    await searchOf(wrapper).setValue("dinner");

    await untilTitlesAre(wrapper, ["Dinner"]);
    expect(periodsSpent()).toEqual(["€90.00"]);
    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ q: "dinner" });
    });

    await searchOf(wrapper).setValue("");
    await pick(wrapper, "checkbox", enUS.expense.uncategorized);

    await untilTitlesAre(wrapper, ["Fuel"]);
    expect(router.currentRoute.value.query).toEqual({ category: "none" });
  });

  test("keep the expenses of a custom period of the address", async () => {
    const { wrapper } = await openTrip(`${EXPENSES_PATH}?period=custom&until=2026-11-30`);

    expect(titles(wrapper)).toEqual(["Fuel"]);
    expect(wrapper.get('[data-test="active-filters"]').text()).toBe("1");
    expect(wrapper.get('[data-test="filter-chips"]').text()).toContain("Nov 30, 2026");
  });

  test("follow the current day on a page left open past the end of the month", async () => {
    const taxi = expenseOf(4, { title: "Taxi", date: "2027-01-01" });
    const { wrapper } = await openTrip(`${EXPENSES_PATH}?period=thisMonth`, WIDTHS.normal, [dinner, taxi]);

    expect(titles(wrapper)).toEqual(["Dinner"]);
    vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
    vi.advanceTimersByTime(TODAY_REFRESH_MS);

    await untilTitlesAre(wrapper, ["Taxi"]);
  });

  test("ignore a category that the group does not have", async () => {
    const { wrapper } = await openTrip(`${EXPENSES_PATH}?category=${CHLOE.id}`);

    expect(titles(wrapper)).toHaveLength(3);
    expect(wrapper.find('[data-test="filter-chips"]').exists()).toBe(false);
  });

  test("are still there after another section of the group, and gone from the group opened again", async () => {
    const { wrapper, router } = await openTrip(`${EXPENSES_PATH}?q=fuel`);

    await sectionLink(wrapper, "balance").trigger("click");
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`${GROUP_PATH}/balance`);
      expect(wrapper.find('[data-test="balances"]').exists()).toBe(true);
    });
    await sectionLink(wrapper, "expenses").trigger("click");
    await untilTitlesAre(wrapper, ["Fuel"]);

    await router.push(EXPENSES_PATH);
    await vi.waitFor(() => {
      expect(titles(wrapper)).toHaveLength(3);
    });
  });

  test("filter the list beside the panel of a large window, which stays as the user left it", async () => {
    localStorage.setItem("spendid-group-panel", JSON.stringify({ collapsed: false, widthRem: null }));
    const { wrapper, router } = await openTrip(`${GROUP_PATH}/balance`, WIDTHS.large);
    const panel = (): ReturnType<VueWrapper["get"]> => wrapper.get("[data-panel-collapsed]");

    await wrapper.get("[data-panel-toggle]").trigger("click");
    await vi.waitFor(() => {
      expect(panel().attributes("data-panel-collapsed")).toBe("true");
    });
    await searchOf(wrapper).setValue("fuel");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(`${GROUP_PATH}/balance?q=fuel`);
    });
    expect(titles(wrapper)).toEqual(["Fuel"]);
    expect(panel().attributes("data-panel-collapsed")).toBe("true");
  });
});

/** The button of the header of a column. */
function sortButton(wrapper: VueWrapper, column: string): ReturnType<VueWrapper["get"]> {
  return wrapper.get(`main thead button[aria-label="${enUS.sort.by.replace("{column}", column)}"]`);
}

describe("order of the expenses", () => {
  test("follows the column chosen, without the periods unless it is the date, and stays in the address", async () => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH);

    await sortButton(wrapper, enUS.expenses.columns.title).trigger("click");
    await untilTitlesAre(wrapper, [paidBack.title, "Dinner", "Fuel"]);
    expect(wrapper.findAll('[data-test="period"]')).toHaveLength(0);
    expect(wrapper.get("main thead th").attributes("aria-sort")).toBe("ascending");
    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ sort: "title:asc" });
    });

    await sortButton(wrapper, enUS.expenses.columns.date).trigger("click");
    await sortButton(wrapper, enUS.expenses.columns.date).trigger("click");
    await vi.waitFor(() => {
      expect(titles(wrapper)[0]).toBe("Fuel");
    });
    expect(wrapper.findAll('[data-test="period"]')).toHaveLength(2);
  });

  test("stays by date on a phone, which has no header to change it", async () => {
    const { wrapper } = await openTrip(`${EXPENSES_PATH}?sort=title:desc`, WIDTHS.phone);

    expect(titles(wrapper).at(-1)).toContain("Fuel");
    expect(wrapper.findAll('[data-test="period"]')).toHaveLength(2);
  });
});

describe("list that no expense matches", () => {
  test("is told by a region that was on the page before", async () => {
    const { wrapper } = await openTrip(EXPENSES_PATH);
    const region = wrapper.get('[role="status"][data-test="filter-announcement"]');

    expect(region.text()).toBe("");
    await searchOf(wrapper).setValue("nothing");

    await untilTitlesAre(wrapper, []);
    expect(region.element.isConnected).toBe(true);
    expect(region.text()).toBe(enUS.expenses.noMatch);
  });

  test("offers to drop only the filters that bring expenses back", async () => {
    const { wrapper } = await openTrip(`${EXPENSES_PATH}?q=fuel&category=reimbursement&period=custom&until=2026-11-30`);
    const suggestions = wrapper.get('[data-test="no-match"]').findAll("button");

    expect(suggestions.map((button) => button.text())).toEqual([
      expect.stringContaining(enUS.expense.reimbursement),
      enUS.filters.reset,
    ]);

    await suggestions[0]?.trigger("click");
    await untilTitlesAre(wrapper, ["Fuel"]);
  });
});

/** Fills the form on the screen, and saves the expense. */
async function fillAndSave(title: string): Promise<void> {
  const input = await vi.waitFor(() => screen().get('[role="dialog"] input[name="title"]'));
  await input.setValue(title);
  await screen().get('input[name="amount"]').setValue("12");
  await screen().get('[role="dialog"] form').trigger("submit");
  await flushPromises();
}

/** Adds an expense from the form over the list. */
async function add(wrapper: VueWrapper, title: string): Promise<void> {
  await wrapper.get('[data-test="add-expense"]').trigger("click");
  await fillAndSave(title);
}

/** The toast of an expense that the filters hide, beside which a slow synchronization may show its own. */
function hiddenExpenseToast(): HTMLElement | undefined {
  return toastElements().find((toast) => toast.textContent.includes(enUS.toasts.expenseHidden.title));
}

describe("expense saved while the list is filtered", () => {
  test("says that the filters hide it, and shows it with every other one on demand", async () => {
    const { wrapper, router } = await openTrip(`${EXPENSES_PATH}?q=fuel`);
    serveMutations(server);

    await add(wrapper, "Museum");
    const toast = await vi.waitUntil(hiddenExpenseToast);

    pressToastAction(toast, enUS.toasts.expenseHidden.showAll);
    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(EXPENSES_PATH);
      expect(titles(wrapper)).toContain("Museum");
      expect(titles(wrapper)).toHaveLength(4);
    });
  });

  test("shows it beside what is typed in another section of a large window", async () => {
    const { wrapper, router } = await openTrip(`${GROUP_PATH}/settings?q=fuel&sort=title:asc`, WIDTHS.large);
    const groupTitle = (): HTMLInputElement =>
      wrapper.get<HTMLInputElement>('[data-test="group-settings"] input').element;
    serveMutations(server);
    await wrapper.get('[data-test="group-settings"] input').setValue("Not saved yet");

    await add(wrapper, "Museum");
    pressToastAction(await vi.waitUntil(hiddenExpenseToast), enUS.toasts.expenseHidden.showAll);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(`${GROUP_PATH}/settings?sort=title:asc`);
      expect(titles(wrapper)).toContain("Museum");
    });
    expect(groupTitle().value).toBe("Not saved yet");
  });

  test("says that the filters hide it after the form was reloaded", async () => {
    const opened = await openTrip(`${EXPENSES_PATH}?q=fuel`);
    await opened.wrapper.get('[data-test="add-expense"]').trigger("click");
    await vi.waitFor(() => {
      expect(window.location.pathname).toBe(`${EXPENSES_PATH}/new`);
    });
    opened.wrapper.unmount();

    const database = await tripDatabase(server, { expenses: [dinner, fuel, paidBack] });
    const { wrapper } = await mountShellAt(`${EXPENSES_PATH}/new`, createWebHistory(), database);
    serveMutations(server);
    await untilGroupShown(wrapper);
    await fillAndSave("Museum");

    await vi.waitUntil(hiddenExpenseToast);
    await untilTitlesAre(wrapper, ["Fuel"]);
  });

  test("says nothing when the list shows it", async () => {
    const { wrapper } = await openTrip(`${EXPENSES_PATH}?q=mus`);
    serveMutations(server);

    await add(wrapper, "Museum");

    await untilTitlesAre(wrapper, ["Museum"]);
    expect(hiddenExpenseToast()).toBeUndefined();
  });
});
