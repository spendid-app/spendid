import type { GroupListItem, GroupPage } from "@spendid/client";
import { flushPromises } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ACTION_TOAST_DURATION_MS } from "../../config/toasts";
import enUS from "../../locales/en-US.json";
import { API_URL, useMockedApi } from "../support/api";
import {
  ITALY,
  WIDTHS,
  listItem,
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  useCleanBrowser,
  type MountedShell,
} from "../support/shell";
import { clearToasts, toastDurations, toastText, untilToastOf } from "../support/toasts";

const server = useMockedApi();
useCleanBrowser();
afterEach(clearToasts);

/** Participant who paid the newest expense of the Italy trip, which Ben recorded. */
const ANNA = { id: "01900000-0000-7000-8000-000000000011", name: "Anna" };

const ITALY_BASE = listItem(ITALY, "8640");

const ITALY_ITEM: GroupListItem = {
  ...ITALY_BASE,
  summary: {
    ...ITALY_BASE.summary,
    totalSpentMinor: "184260",
    latestActivity: {
      seq: 12,
      entity: "expense",
      entityId: "01900000-0000-7000-8000-000000000101",
      op: "upsert",
      actor: { id: "01900000-0000-7000-8000-000000000012", name: "Ben" },
      member: null,
      bySomeoneElse: false,
      participants: [ANNA],
      summary: { type: "expense", title: "Groceries", amountMinor: "4200", payerIds: [ANNA.id] },
      at: "2026-12-02T10:00:00.000Z",
    },
  },
};

const FLATSHARE_ITEM = listItem(
  { ...ITALY, id: "01900000-0000-7000-8000-000000000002", title: "Flatshare", icon: null },
  "-1250",
);

/** A group where I am no participant. */
const TEAM_ITEM = listItem(
  { ...ITALY, id: "01900000-0000-7000-8000-000000000005", title: "Team", icon: "⚽", participantId: null },
  null,
);

const NEW_YORK_ITEM = listItem(
  { ...ITALY, id: "01900000-0000-7000-8000-000000000004", title: "New York", icon: "🗽", currencyCode: "USD" },
  "-4500",
);

const OLD_TRIP_ITEM = listItem(
  { ...ITALY, id: "01900000-0000-7000-8000-000000000003", title: "Old trip", archived: true },
  "3000",
);

/** Answers the list of groups with these groups, on one page. */
function useGroups(items: GroupListItem[]): void {
  server.use(
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ items, nextCursor: null })),
    ...shellHandlers(),
  );
}

async function mountOverview(width: number = WIDTHS.normal): Promise<VueWrapper> {
  setWindowWidth(width);
  const { wrapper } = await mountShellAt("/");
  await vi.waitFor(() => {
    expect(wrapper.find("main").text()).not.toContain(enUS.states.loading);
  });

  return wrapper;
}

/** What the totals card of a currency shows: what I am owed, what I owe and the net. */
function totalsOf(wrapper: VueWrapper, currency: string): string[] {
  const card = wrapper.findAll("main section").find((section) => section.get("h2").text() === currency);

  return [...(card?.findAll("[data-amount]").map((item) => item.text()) ?? []), card?.get("p").text() ?? ""];
}

/** Titles of the groups of the table of the main area. */
function tableTitles(wrapper: VueWrapper): string[] {
  return wrapper.findAll("main tbody tr a").map((link) => link.text());
}

/** Classes of the innermost element that holds a text, and of every element around it. */
function classesAround(wrapper: VueWrapper, text: string): string[] {
  const holder = wrapper.findAll("main span").findLast((span) => span.text().startsWith(text));
  const classes: string[] = [];

  for (let element: Element | null = holder?.element ?? null; element !== null; element = element.parentElement) {
    classes.push(...element.classList);
  }

  return classes;
}

describe("overview", () => {
  test("shows each group with its icon, title, balance and last activity", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview();

    const firstRow = wrapper.get("main tbody tr");
    expect(firstRow.text()).toContain("🍕");
    expect(firstRow.text()).toContain("Italy trip");
    expect(firstRow.text()).toContain("€1,842.60");
    expect(firstRow.text()).toContain("+€86.40");
    expect(firstRow.text()).toContain("Anna paid €42.00 for “Groceries” on Dec 2, 2026");
    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "FFlatshare"]);
  });

  test("names the table of the groups and the one of the archived groups", async () => {
    useGroups([ITALY_ITEM, OLD_TRIP_ITEM]);
    const wrapper = await mountOverview();
    const toggle = wrapper.findAll("main button").find((button) => button.text() === "Archived groups (1)");
    await toggle?.trigger("click");

    await vi.waitFor(() => {
      const names = wrapper.findAll("main table").map((table) => table.find("caption").text());

      expect(names).toEqual([enUS.home.groups, enUS.home.archivedGroups]);
    });
  });

  test("shows a dash for my balance in a group where I am no participant, here and in the sidebar", async () => {
    useGroups([TEAM_ITEM]);
    const wrapper = await mountOverview();

    expect(wrapper.get('main tbody [data-test="no-balance"]').text()).toBe(
      `${enUS.home.noBalance}${enUS.home.noBalanceHint}`,
    );
    expect(wrapper.get("nav").text()).toContain(enUS.home.noBalance);
  });

  test("totals what I am owed and what I owe once per currency", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM, OLD_TRIP_ITEM]);
    const wrapper = await mountOverview();

    expect(totalsOf(wrapper, "EUR")).toEqual(["+€116.40", "-€12.50", "Net +€103.90"]);
    expect(totalsOf(wrapper, "USD")).toEqual(["$0.00", "-$45.00", "Net -$45.00"]);
  });

  test("shows a zero for the side of a currency that has nothing", async () => {
    useGroups([FLATSHARE_ITEM, NEW_YORK_ITEM]);
    const wrapper = await mountOverview();

    expect(totalsOf(wrapper, "EUR")).toEqual(["€0.00", "-€12.50", "Net -€12.50"]);
    expect(totalsOf(wrapper, "USD")).toEqual(["$0.00", "-$45.00", "Net -$45.00"]);
  });

  test("shows the groups as a list on a phone", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview(WIDTHS.phone);

    const items = wrapper.findAll(`main ul[aria-label="${enUS.home.groups}"] > li`);
    expect(items.map((item) => item.text())).toEqual([
      expect.stringContaining("Italy tripAnna paid €42.00 for “Groceries” on Dec 2, 2026+€86.40"),
      expect.stringContaining("Flatshare-€12.50"),
    ]);
  });

  test.each([
    { device: "a computer", width: WIDTHS.normal },
    { device: "a phone", width: WIDTHS.phone },
  ])("lets the last activity wrap rather than cut it on $device", async ({ width }) => {
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview(width);

    // jsdom lays nothing out: only the classes that keep a text on one line can be checked.
    expect(classesAround(wrapper, "Anna paid")).not.toContain("truncate");
    expect(classesAround(wrapper, "Anna paid")).not.toContain("whitespace-nowrap");
  });

  test("filters the groups by title", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview();

    await wrapper.get(`main input[aria-label="${enUS.home.search}"]`).setValue("flat");
    expect(tableTitles(wrapper)).toEqual(["FFlatshare"]);

    await wrapper.get(`main input[aria-label="${enUS.home.search}"]`).setValue("ski");
    expect(wrapper.find("main tbody tr a").exists()).toBe(false);
    expect(wrapper.text()).toContain(enUS.home.noMatch);
  });
});

/** Finds the checkbox or the radio button of a filter by its label, in the page or in an open drawer. */
function option(role: "checkbox" | "radio", label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((element) =>
    element.closest("div")?.parentElement?.textContent.includes(label),
  );
}

async function pick(role: "checkbox" | "radio", label: string): Promise<void> {
  const element = await vi.waitUntil(() => option(role, label));
  element.click();
}

describe("filters", () => {
  test("narrow the table by currency and by the sign of my balance, and reset", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM]);
    const wrapper = await mountOverview();

    await pick("checkbox", "USD");
    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🗽New York"]);
    });

    await pick("radio", enUS.home.filters.balances.owed);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.home.noMatch);
    });

    const reset = wrapper.findAll("main button").find((button) => button.text() === enUS.home.filters.reset);
    await reset?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toHaveLength(3);
    });
    expect(wrapper.text()).not.toContain(enUS.home.filters.reset);
  });

  test("stand beside the table on a wide window and offer the number of groups of each option", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM]);
    const wrapper = await mountOverview();

    const column = wrapper.get(`main aside[aria-label="${enUS.home.filters.title}"]`);
    expect(column.text()).toContain("EUR 2");
    expect(column.text()).toContain("USD 1");
    expect(wrapper.text()).not.toContain(enUS.home.filters.open);

    await pick("radio", enUS.home.filters.balances.owe);
    await vi.waitFor(() => {
      expect(column.text()).toContain("USD 1");
      expect(column.text()).toContain("EUR 1");
    });
  });

  test("open in a drawer on a narrow window", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM]);
    const wrapper = await mountOverview(WIDTHS.drawer);

    expect(wrapper.find("main aside").exists()).toBe(false);
    const open = wrapper.findAll("main button").find((button) => button.text() === enUS.home.filters.open);
    await open?.trigger("click");

    await pick("checkbox", "USD");
    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🗽New York"]);
    });
    expect(wrapper.text()).toContain(enUS.home.filters.openActive.replace("{count}", "1"));

    const show = [...document.querySelectorAll("button")].find(
      (button) => button.textContent.trim() === "Show 1 group",
    );
    show?.click();
    await vi.waitFor(() => {
      expect(option("checkbox", "USD")).toBeUndefined();
    });
  });
});

/** The header button that sorts by a column. */
function sortButton(wrapper: VueWrapper, column: string): ReturnType<VueWrapper["find"]> {
  return wrapper.find(`main thead button[aria-label="${enUS.home.sort.by.replace("{column}", column)}"]`);
}

describe("sorting", () => {
  test("orders the rows by a column, ascending, then descending, then as the server gives them", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview();

    await sortButton(wrapper, enUS.home.columns.balance).trigger("click");
    expect(tableTitles(wrapper)).toEqual(["FFlatshare", "🍕Italy trip"]);

    await sortButton(wrapper, enUS.home.columns.balance).trigger("click");
    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "FFlatshare"]);

    await sortButton(wrapper, enUS.home.columns.group).trigger("click");
    expect(tableTitles(wrapper)).toEqual(["FFlatshare", "🍕Italy trip"]);

    await sortButton(wrapper, enUS.home.columns.group).trigger("click");
    await sortButton(wrapper, enUS.home.columns.group).trigger("click");
    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "FFlatshare"]);
  });

  test.each([
    ["ascending", 1],
    ["descending", 2],
  ])("puts the groups without activity last when %s", async (_direction, clicks) => {
    useGroups([FLATSHARE_ITEM, ITALY_ITEM]);
    const wrapper = await mountOverview();

    for (let click = 0; click < clicks; click += 1) {
      sortButton(wrapper, enUS.home.columns.lastActivity).element.dispatchEvent(new MouseEvent("click"));
    }

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "FFlatshare"]);
    });
  });

  test("puts the groups where I have no balance last, ascending as descending", async () => {
    useGroups([TEAM_ITEM, ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview();

    await sortButton(wrapper, enUS.home.columns.balance).trigger("click");
    expect(tableTitles(wrapper)).toEqual(["FFlatshare", "🍕Italy trip", "⚽Team"]);

    await sortButton(wrapper, enUS.home.columns.balance).trigger("click");
    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "FFlatshare", "⚽Team"]);
  });

  test("leaves the amount columns unsorted when the groups are in several currencies", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM]);
    const wrapper = await mountOverview();

    expect(sortButton(wrapper, enUS.home.columns.group).exists()).toBe(true);
    expect(sortButton(wrapper, enUS.home.columns.balance).exists()).toBe(false);
    expect(sortButton(wrapper, enUS.home.columns.totalSpent).exists()).toBe(false);
  });
});

describe("archived groups", () => {
  test("are collapsed at the bottom until opened", async () => {
    useGroups([OLD_TRIP_ITEM, ITALY_ITEM]);
    const wrapper = await mountOverview();

    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip"]);
    const toggle = wrapper.findAll("main button").find((button) => button.text() === "Archived groups (1)");
    expect(toggle?.attributes("aria-expanded")).toBe("false");

    await toggle?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "🍕Old trip"]);
    });
  });

  test.each([
    ["are opened when a filter finds some of them", "/?q=old", ["🍕Old trip"]],
    ["stay collapsed when a filter finds none of them", "/?q=italy", ["🍕Italy trip"]],
  ])("%s", async (_case, path, titles) => {
    useGroups([OLD_TRIP_ITEM, ITALY_ITEM]);
    setWindowWidth(WIDTHS.normal);
    const { wrapper } = await mountShellAt(path);

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(titles);
    });
  });

  test("name the group that could not be archived", async () => {
    server.use(http.put(`${API_URL}/groups/:groupId/archive`, () => new HttpResponse(null, { status: 500 })));
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview();

    await wrapper.get(`main button[aria-label="Archive Italy trip"]`).trigger("click");

    expect(toastText(await untilToastOf("error"), "title")).toBe("“Italy trip” could not be archived.");
  });

  test("offer to undo archiving a group", async () => {
    const requests: string[] = [];
    server.use(
      http.put(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        requests.push(`archive ${String(params["groupId"])}`);

        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        requests.push(`restore ${String(params["groupId"])}`);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview();

    await wrapper.get(`main button[aria-label="Archive Italy trip"]`).trigger("click");

    const toast = await untilToastOf("success");
    expect(toastDurations()).toEqual([ACTION_TOAST_DURATION_MS]);
    expect(toastText(toast, "title")).toBe("“Italy trip” was archived.");
    [...toast.querySelectorAll("button")].find((button) => button.textContent.trim() === enUS.home.undo)?.click();

    await vi.waitFor(() => {
      expect(requests).toEqual([`archive ${ITALY.id}`, `restore ${ITALY.id}`]);
    });
  });

  test("archive and restore a group, then read the list again", async () => {
    const page: GroupPage = { items: [{ ...ITALY_ITEM }, OLD_TRIP_ITEM], nextCursor: null };
    const requests: string[] = [];
    server.use(
      http.get(`${API_URL}/groups`, () => HttpResponse.json(page)),
      http.put(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        requests.push(`archive ${String(params["groupId"])}`);
        const archived = page.items.find((item) => item.id === params["groupId"]);

        if (archived !== undefined) {
          archived.archived = true;
        }

        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        requests.push(`restore ${String(params["groupId"])}`);

        return new HttpResponse(null, { status: 204 });
      }),
      ...shellHandlers(),
    );
    const wrapper = await mountOverview();

    await chooseAction(wrapper, "Italy trip", enUS.home.archive);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain("Archived groups (2)");
    });
    expect(wrapper.find("main tbody").exists()).toBe(false);

    const toggle = wrapper.findAll("main button").find((button) => button.text() === "Archived groups (2)");
    await toggle?.trigger("click");
    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toContain("🍕Old trip");
    });
    await chooseAction(wrapper, "Old trip", enUS.home.restore);

    await vi.waitFor(() => {
      expect(requests).toEqual([`archive ${ITALY.id}`, `restore ${OLD_TRIP_ITEM.id}`]);
    });
  });
});

describe("row", () => {
  test("archives from the button of its row, without opening the group", async () => {
    const requests: string[] = [];
    server.use(
      http.put(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        requests.push(String(params["groupId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview();

    await wrapper.get(`main button[aria-label="Archive Italy trip"]`).trigger("click");

    await vi.waitFor(() => {
      expect(requests).toEqual([ITALY.id]);
    });
    expect(wrapper.text()).not.toContain(enUS.home.emptyTitle);
  });
});

/** A response held back until the test releases it. */
interface Gate {
  opened: Promise<void>;
  open: () => void;
}

function closedGate(): Gate {
  const { promise, resolve } = Promise.withResolvers<void>();

  return { opened: promise, open: resolve };
}

describe("context menu of a row", () => {
  test("does not open the group when the finger of a long press is lifted", async () => {
    const { wrapper, router } = await mountAddress("/", WIDTHS.phone);
    const link = wrapper.get("main li a");

    await link.trigger("pointerdown", { pointerType: "touch" });
    await link.trigger("contextmenu");
    await vi.waitFor(() => {
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });
    await link.trigger("click", { button: 0 });
    await flushPromises();

    expect(router.currentRoute.value.path).toBe("/");
  });

  test.each([
    ["a finger, which opens a group by a tap", "touch", false],
    ["a mouse", "mouse", true],
  ])("offers to open a group from the menu held by %s only where it helps", async (_case, pointerType, offered) => {
    const { wrapper } = await mountAddress("/", WIDTHS.phone);
    const link = wrapper.get("main li a");

    await link.trigger("pointerdown", { pointerType });
    await link.trigger("contextmenu");

    const labels = await vi.waitFor(() => {
      const items = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim());
      expect(items.length).toBeGreaterThan(0);

      return items;
    });
    expect(labels.includes(enUS.home.open)).toBe(offered);
    expect(labels.includes(enUS.home.openInNewTab)).toBe(offered);
  });

  test("opens the group on a tap", async () => {
    const { wrapper, router } = await mountAddress("/", WIDTHS.phone);
    const link = wrapper.get("main li a");

    await link.trigger("pointerdown", { pointerType: "touch" });
    await link.trigger("click", { button: 0 });

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toContain(ITALY.id);
    });
  });

  test("offers the same actions on a row of the phone list", async () => {
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview(WIDTHS.phone);

    await wrapper.get("main li a").trigger("contextmenu");

    const labels = await vi.waitUntil(() => {
      const found = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent.trim());

      return found.length > 0 ? found : undefined;
    });
    expect(labels).toEqual([enUS.home.open, enUS.home.openInNewTab, enUS.home.archive]);
  });

  test("offers to open the group, in this tab or a new one, and to archive it", async () => {
    const requests: string[] = [];
    server.use(
      http.put(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        requests.push(String(params["groupId"]));

        return new HttpResponse(null, { status: 204 });
      }),
    );
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview();

    await wrapper.get("main tbody tr").trigger("contextmenu");

    const items = await vi.waitUntil(() => {
      const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

      return found.length > 0 ? found : undefined;
    });
    expect(items.map((item) => item.textContent.trim())).toEqual([
      enUS.home.open,
      enUS.home.openInNewTab,
      enUS.home.archive,
    ]);
    expect(items[1]?.getAttribute("target")).toBe("_blank");
    expect(items[1]?.getAttribute("href")).toContain(ITALY.id);

    items[2]?.click();

    await vi.waitFor(() => {
      expect(requests).toEqual([ITALY.id]);
    });
  });
});

describe("loading of the table", () => {
  test("is shown while a group is archived and while the list is read again", async () => {
    const archiving = closedGate();
    const reading = closedGate();
    let reads = 0;
    server.use(
      http.get(`${API_URL}/groups`, async () => {
        reads += 1;

        if (reads > 1) {
          await reading.opened;
        }

        return HttpResponse.json({ items: [ITALY_ITEM], nextCursor: null });
      }),
      http.put(`${API_URL}/groups/:groupId/archive`, async () => {
        await archiving.opened;

        return new HttpResponse(null, { status: 204 });
      }),
      ...shellHandlers(),
    );
    const wrapper = await mountOverview();
    expect(wrapper.get("main table").attributes("aria-busy")).toBeUndefined();

    await wrapper.get(`main button[aria-label="Archive Italy trip"]`).trigger("click");
    await vi.waitFor(() => {
      expect(wrapper.get("main table").attributes("aria-busy")).toBe("true");
    });
    expect(reads).toBe(1);

    archiving.open();
    await vi.waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(wrapper.get("main table").attributes("aria-busy")).toBe("true");

    reading.open();
    await vi.waitFor(() => {
      expect(wrapper.get("main table").attributes("aria-busy")).toBeUndefined();
    });
  });
});

/** Opens the overview at an address, with groups in two currencies. */
async function mountAddress(path: string, width: number = WIDTHS.normal): Promise<MountedShell> {
  useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM]);
  setWindowWidth(width);
  const mounted = await mountShellAt(path);
  await vi.waitFor(() => {
    expect(mounted.wrapper.find("main input").exists()).toBe(true);
  });

  return mounted;
}

describe("address of the overview", () => {
  test("applies the search and the filters it holds", async () => {
    const { wrapper } = await mountAddress("/?q=flat&currency=EUR&balance=owe");

    expect(tableTitles(wrapper)).toEqual(["FFlatshare"]);
    expect(wrapper.get<HTMLInputElement>(`main input[aria-label="${enUS.home.search}"]`).element.value).toBe("flat");
  });

  test("applies the sorting it holds", async () => {
    const { wrapper } = await mountAddress("/?currency=EUR&sort=balance:desc");

    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "FFlatshare"]);
  });

  test("takes a filter as soon as it is chosen, without a new entry in the history", async () => {
    const { router } = await mountAddress("/");
    const replace = vi.spyOn(router, "replace");
    const push = vi.spyOn(router, "push");

    await pick("checkbox", "USD");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ currency: "USD" });
    });
    expect(replace).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });

  test("takes the sorting of the table", async () => {
    const { wrapper, router } = await mountAddress("/");

    await sortButton(wrapper, enUS.home.columns.group).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ sort: "title:asc" });
    });
  });

  test("takes the search once the typing stops", async () => {
    const { wrapper, router } = await mountAddress("/");
    const replace = vi.spyOn(router, "replace");
    const input = wrapper.get(`main input[aria-label="${enUS.home.search}"]`);

    await input.setValue("f");
    await input.setValue("fl");
    await input.setValue("flat");

    expect(tableTitles(wrapper)).toEqual(["FFlatshare"]);
    expect(router.currentRoute.value.query).toEqual({});
    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ q: "flat" });
    });
    expect(replace).toHaveBeenCalledOnce();
  });

  test("clears the search and the filters when the overview is opened again without them", async () => {
    const { wrapper, router } = await mountAddress("/?q=flat&balance=owe");

    await router.push("/");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toHaveLength(3);
    });
    expect(wrapper.get<HTMLInputElement>(`main input[aria-label="${enUS.home.search}"]`).element.value).toBe("");
  });
});

/** The button of one side of the totals of a currency. */
function totalsButton(wrapper: VueWrapper, currency: string, label: string): ReturnType<VueWrapper["findAll"]>[number] {
  const card = wrapper.findAll("main section").find((section) => section.get("h2").text() === currency);
  const button = card?.findAll("button").find((candidate) => candidate.text().includes(label));

  if (button === undefined) {
    throw new Error(`The totals of ${currency} have no button "${label}".`);
  }

  return button;
}

describe("totals of a currency", () => {
  test("say how many groups make up each side", async () => {
    const { wrapper } = await mountAddress("/");

    expect(totalsButton(wrapper, "EUR", enUS.home.owed).text()).toContain("1 group");
  });

  test.each([
    ["what choosing a side will show", "/", "Show the group where I owe €12.50"],
    ["that choosing the chosen side again shows every group", "/?currency=EUR&balance=owe", "Show all groups"],
  ])("say in a tooltip %s", async (_case, path, tooltip) => {
    const { wrapper } = await mountAddress(path);

    await totalsButton(wrapper, "EUR", enUS.home.owe).trigger("focus");

    await vi.waitFor(() => {
      expect(document.querySelector('[role="tooltip"]')?.textContent).toContain(tooltip);
    });
  });

  test("filter the table to the groups that make up a side, and give every group back when chosen again", async () => {
    const { wrapper, router } = await mountAddress("/");

    await totalsButton(wrapper, "EUR", enUS.home.owe).trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["FFlatshare"]);
      expect(router.currentRoute.value.query).toEqual({ currency: "EUR", balance: "owe" });
    });
    expect(totalsButton(wrapper, "EUR", enUS.home.owe).attributes("aria-pressed")).toBe("true");
    expect(totalsButton(wrapper, "EUR", enUS.home.owed).attributes("aria-pressed")).toBe("false");

    await totalsButton(wrapper, "EUR", enUS.home.owe).trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toHaveLength(3);
      expect(router.currentRoute.value.query).toEqual({});
    });
  });

  test("drop the search and the role, which would hide groups of the total", async () => {
    const { wrapper, router } = await mountAddress("/?q=italy&role=member");

    await totalsButton(wrapper, "EUR", enUS.home.owed).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ currency: "EUR", balance: "owed" });
    });
    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip"]);
  });

  test("do not filter by a side that no group makes up", async () => {
    const { wrapper } = await mountAddress("/");

    expect(totalsButton(wrapper, "USD", enUS.home.owed).attributes("disabled")).toBeDefined();
  });
});

/** A button of the message shown when no group matches, by a part of its text. */
function noMatchButton(wrapper: VueWrapper, text: string): ReturnType<VueWrapper["findAll"]>[number] | undefined {
  return wrapper.findAll('main [data-test="no-match"] button').find((button) => button.text().includes(text));
}

describe("list that no group matches", () => {
  test("offers to reset the filters where it says so", async () => {
    const { wrapper, router } = await mountAddress("/?q=tokyo&balance=owe");

    await noMatchButton(wrapper, enUS.home.filters.reset)?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toHaveLength(3);
      expect(router.currentRoute.value.query).toEqual({});
    });
  });

  test("offers to drop a filter that hides groups, with the number of groups it hides", async () => {
    const { wrapper } = await mountAddress("/?q=flat&balance=owed");

    expect(noMatchButton(wrapper, "Without I am owed")?.text()).toContain("1 group");
    expect(noMatchButton(wrapper, "Without “flat”")?.text()).toContain("1 group");

    await noMatchButton(wrapper, "Without I am owed")?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["FFlatshare"]);
    });
    expect(wrapper.get<HTMLInputElement>(`main input[aria-label="${enUS.home.search}"]`).element.value).toBe("flat");
  });

  test("does not offer to drop a filter without which no group matches either", async () => {
    const { wrapper } = await mountAddress("/?q=tokyo&balance=owe");

    expect(noMatchButton(wrapper, "Without “tokyo”")).toBeDefined();
    expect(noMatchButton(wrapper, "Without I owe")).toBeUndefined();
  });
});

/** The chips of the filters in force, by their text. */
function chipLabels(wrapper: VueWrapper): string[] {
  return wrapper.findAll('main [data-test="filter-chips"] button').map((button) => button.text());
}

describe("chips of the filters in force", () => {
  test("show each filter of the drawer, a currency at a time", async () => {
    const { wrapper } = await mountAddress("/?currency=EUR,USD&balance=owe", WIDTHS.drawer);

    expect(chipLabels(wrapper)).toEqual(["€ EUR", "$ USD", enUS.home.filters.balances.owe, enUS.home.filters.clear]);
  });

  test("remove their own filter only", async () => {
    const { wrapper, router } = await mountAddress("/?currency=EUR,USD&balance=owe", WIDTHS.drawer);

    await wrapper.get('main button[aria-label="Remove the filter $ USD"]').trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ currency: "EUR", balance: "owe" });
    });
  });

  test("clear the filters of the drawer without clearing the search", async () => {
    const { wrapper, router } = await mountAddress("/?q=flat&balance=owe", WIDTHS.drawer);

    await wrapper
      .findAll('main [data-test="filter-chips"] button')
      .find((button) => button.text() === enUS.home.filters.clear)
      ?.trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ q: "flat" });
    });
  });
});

describe("search of the overview", () => {
  test("takes the focus when the slash key is pressed", async () => {
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview();
    const input = wrapper.get(`main input[aria-label="${enUS.home.search}"]`).element;
    expect(document.activeElement).not.toBe(input);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true }));

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(input);
    });
  });
});

describe("empty state", () => {
  test("offers to create or join a group", async () => {
    useGroups([]);
    const wrapper = await mountOverview();

    expect(wrapper.text()).toContain(enUS.home.emptyTitle);
    const links = wrapper.findAll("main a").map((link) => [link.attributes("aria-label"), link.attributes("href")]);
    expect(links).toEqual([
      [enUS.home.join, "/join"],
      [enUS.home.create, "/groups/new"],
    ]);
    expect(wrapper.find("main section").exists()).toBe(false);
  });
});

/** The floating button of the actions on a phone, with the choices it opened. */
function fab(wrapper: VueWrapper): ReturnType<VueWrapper["get"]> {
  return wrapper.get('[data-test="group-actions-fab"]');
}

function choices(wrapper: VueWrapper): string[] {
  return fab(wrapper)
    .findAll("a")
    .map((link) => link.text());
}

describe("actions on a phone", () => {
  test("open their two choices from one floating button, which a click outside or Escape closes", async () => {
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview(WIDTHS.phone);
    const toggle = fab(wrapper).get("button");

    expect(choices(wrapper)).toEqual([]);
    expect(toggle.attributes("aria-expanded")).toBe("false");

    await toggle.trigger("click");
    expect(choices(wrapper)).toEqual([enUS.home.join, enUS.home.create]);
    expect(toggle.attributes("aria-expanded")).toBe("true");

    /* A click outside counts once the click that opened the choices was handled, a task later. */
    await new Promise((resolve) => setTimeout(resolve, 0));
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    document.body.dispatchEvent(new PointerEvent("click", { bubbles: true }));
    await flushPromises();
    expect(choices(wrapper)).toEqual([]);

    await toggle.trigger("click");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(choices(wrapper)).toEqual([]);
  });
});

describe("group list", () => {
  test("reads every page of the groups", async () => {
    const second = { ...FLATSHARE_ITEM, title: "Group 51" };
    server.use(
      http.get(`${API_URL}/groups`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");

        return HttpResponse.json(
          cursor === "next" ? { items: [second], nextCursor: null } : { items: [ITALY_ITEM], nextCursor: "next" },
        );
      }),
      ...shellHandlers(),
    );
    const wrapper = await mountOverview(WIDTHS.large);

    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "G5Group 51"]);
    expect(wrapper.get("nav").text()).toContain("Group 51");
  });
});

/** Opens the menu of the actions of a group and chooses one of them. */
async function chooseAction(wrapper: VueWrapper, group: string, action: string): Promise<void> {
  await wrapper.get(`main button[aria-label="Actions of ${group}"]`).trigger("keydown", { key: "Enter" });
  const item = await vi.waitUntil(() =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
      element.textContent.includes(action),
    ),
  );
  item.click();
}
