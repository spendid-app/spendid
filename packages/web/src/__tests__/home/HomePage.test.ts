import { useMutationCache } from "@pinia/colada";
import type { GroupListItem, GroupPage } from "@spendid/client";
import { flushPromises } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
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
import { pressToastAction, toastTexts, untilToastOf } from "../support/toasts";
import { itemLabelled, menuItems, pickInMenu } from "../support/screen";

const server = useMockedApi();
useCleanBrowser();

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

describe("overview", () => {
  test("shows each group with its total spent, my balance and its last activity", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview();

    const [italy, flatshare] = wrapper.findAll("main tbody tr").map((row) => row.text());
    expect(italy).toContain("Italy trip");
    expect(italy).toContain("€1,842.60");
    expect(italy).toContain("+€86.40");
    expect(italy).toContain("Groceries");
    expect(flatshare).toContain("-€12.50");
  });

  test("shows no amount for my balance in a group where I am no participant, here and in the sidebar", async () => {
    useGroups([TEAM_ITEM]);
    const wrapper = await mountOverview();

    expect(wrapper.find('main tbody [data-test="no-balance"]').exists()).toBe(true);
    expect(wrapper.get("nav").text()).toContain("Team");
    expect(wrapper.get("nav").text()).not.toContain("€");
  });

  test("totals what I am owed and what I owe once per currency", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM, OLD_TRIP_ITEM]);
    const wrapper = await mountOverview();

    expect(totalsOf(wrapper, "EUR")).toEqual(["+€116.40", "-€12.50", "Net +€103.90"]);
    expect(totalsOf(wrapper, "USD")).toEqual(["$0.00", "-$45.00", "Net -$45.00"]);
  });

  test("shows no totals for a currency where every group is settled", async () => {
    const settled = listItem({ ...ITALY, id: "01900000-0000-7000-8000-000000000006", title: "Settled" }, "0");
    useGroups([settled, NEW_YORK_ITEM]);
    const wrapper = await mountOverview();

    const currencies = wrapper.findAll("main section h2").map((heading) => heading.text());
    expect(currencies).toEqual(["USD"]);
  });

  test("shows my balance in each group on a phone", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM]);
    const wrapper = await mountOverview(WIDTHS.phone);

    const [italy, flatshare] = wrapper.findAll("main li").map((item) => item.text());
    expect(italy).toContain("+€86.40");
    expect(flatshare).toContain("-€12.50");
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

/** Finds the checkbox or the radio button of a filter by its label, in the open panel of the filters. */
function option(role: "checkbox" | "radio", label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((element) =>
    element.closest("div")?.parentElement?.textContent.includes(label),
  );
}

async function pick(role: "checkbox" | "radio", label: string): Promise<void> {
  const element = await vi.waitUntil(() => option(role, label));
  element.click();
}

/** Opens the panel of the filters from its button. */
async function openFilters(wrapper: VueWrapper): Promise<void> {
  const open = wrapper.findAll("main button").find((button) => button.text() === enUS.filters.open);
  await open?.trigger("click");
}

describe("filters", () => {
  test("narrow the table by currency and by the sign of my balance, and reset", async () => {
    useGroups([ITALY_ITEM, FLATSHARE_ITEM, NEW_YORK_ITEM]);
    const wrapper = await mountOverview();
    await openFilters(wrapper);

    await pick("checkbox", "USD");
    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🗽New York"]);
    });

    await pick("radio", enUS.home.filters.balances.owed);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.home.noMatch);
    });

    const reset = wrapper.findAll("main button").find((button) => button.text() === enUS.filters.reset);
    await reset?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toHaveLength(3);
    });
    expect(wrapper.text()).not.toContain(enUS.filters.reset);
  });

  test("count the active ones on their button, without the search", async () => {
    const { wrapper, router } = await mountAddress("/?q=flat&currency=EUR,USD&balance=owe");
    expect(wrapper.get('[data-test="active-filters"]').text()).toBe("2");
    expect(wrapper.find('main button[aria-label="Filters, 2 active"]').exists()).toBe(true);

    await router.push("/?q=flat");

    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="active-filters"]').exists()).toBe(false);
    });
  });
});

/** The header button that sorts by a column. */
function sortButton(wrapper: VueWrapper, column: string): ReturnType<VueWrapper["find"]> {
  return wrapper.find(`main thead button[aria-label="${enUS.sort.by.replace("{column}", column)}"]`);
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
});

describe("archived groups", () => {
  test("are collapsed at the bottom until opened", async () => {
    useGroups([OLD_TRIP_ITEM, ITALY_ITEM]);
    const wrapper = await mountOverview();

    expect(tableTitles(wrapper)).toEqual(["🍕Italy trip"]);
    const toggle = wrapper.findAll("main button").find((button) => button.text() === "Archived groups (1)");
    await toggle?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🍕Italy trip", "🍕Old trip"]);
    });
  });

  test("are opened when a filter finds some of them", async () => {
    useGroups([OLD_TRIP_ITEM, ITALY_ITEM]);
    setWindowWidth(WIDTHS.normal);
    const { wrapper } = await mountShellAt("/?q=old");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["🍕Old trip"]);
    });
  });

  test("name the group that could not be archived", async () => {
    server.use(http.put(`${API_URL}/groups/:groupId/archive`, () => new HttpResponse(null, { status: 500 })));
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview();

    await wrapper.get(`main button[aria-label="Archive Italy trip"]`).trigger("click");

    await vi.waitFor(() => {
      expect(toastTexts()).toContain("“Italy trip” could not be archived.");
    });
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

    pressToastAction(await untilToastOf("success"), enUS.home.undo);

    await vi.waitFor(() => {
      expect(requests).toEqual([`archive ${ITALY.id}`, `restore ${ITALY.id}`]);
    });
  });

  test("finish being archived without waiting for the list to be read again", async () => {
    const archived: string[] = [];
    let lists = 0;
    server.use(
      http.get(`${API_URL}/groups`, async () => {
        lists += 1;

        if (lists > 1) {
          await delay("infinite");
        }

        return HttpResponse.json({ items: [ITALY_ITEM], nextCursor: null });
      }),
      http.put(`${API_URL}/groups/:groupId/archive`, ({ params }) => {
        archived.push(String(params["groupId"]));

        return new HttpResponse(null, { status: 204 });
      }),
      ...shellHandlers(),
    );
    const wrapper = await mountOverview();
    const cache = useMutationCache(wrapper.vm.$pinia);

    await wrapper.get(`main button[aria-label="Archive Italy trip"]`).trigger("click");

    await vi.waitFor(() => {
      expect(archived).toEqual([ITALY.id]);
      expect(lists).toBe(2);
      expect(cache.getEntries().map(({ asyncStatus }) => asyncStatus.value)).toEqual(["idle"]);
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

    await pickInMenu(wrapper.get('main button[aria-label="Actions of Italy trip"]'), enUS.home.archive);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain("Archived groups (2)");
    });
    expect(wrapper.find("main tbody").exists()).toBe(false);

    const toggle = wrapper.findAll("main button").find((button) => button.text() === "Archived groups (2)");
    await toggle?.trigger("click");
    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toContain("🍕Old trip");
    });
    await pickInMenu(wrapper.get('main button[aria-label="Actions of Old trip"]'), enUS.home.restore);

    await vi.waitFor(() => {
      expect(requests).toEqual([`archive ${ITALY.id}`, `restore ${OLD_TRIP_ITEM.id}`]);
    });
  });
});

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

  test("opens the group on a tap", async () => {
    const { wrapper, router } = await mountAddress("/", WIDTHS.phone);
    const link = wrapper.get("main li a");

    await link.trigger("pointerdown", { pointerType: "touch" });
    await link.trigger("click", { button: 0 });

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toContain(ITALY.id);
    });
  });

  test("offers to archive the group", async () => {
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

    const items = await vi.waitUntil(() => (menuItems().length > 0 ? menuItems() : undefined));
    itemLabelled(items, enUS.home.archive).click();

    await vi.waitFor(() => {
      expect(requests).toEqual([ITALY.id]);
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
    const { wrapper, router } = await mountAddress("/");
    const replace = vi.spyOn(router, "replace");
    const push = vi.spyOn(router, "push");

    await openFilters(wrapper);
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
});

/** A button of the message shown when no group matches, by a part of its text. */
function noMatchButton(wrapper: VueWrapper, text: string): ReturnType<VueWrapper["findAll"]>[number] | undefined {
  return wrapper.findAll('main [data-test="no-match"] button').find((button) => button.text().includes(text));
}

describe("list that no group matches", () => {
  test("offers to reset the filters where it says so", async () => {
    const { wrapper, router } = await mountAddress("/?q=tokyo&balance=owe");

    await noMatchButton(wrapper, enUS.filters.reset)?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toHaveLength(3);
      expect(router.currentRoute.value.query).toEqual({});
    });
  });

  test("offers to drop the filters that hide groups, and only those", async () => {
    const { wrapper, router } = await mountAddress("/?q=tokyo&balance=owe");
    expect(noMatchButton(wrapper, "Without “tokyo”")).toBeDefined();
    expect(noMatchButton(wrapper, "Without I owe")).toBeUndefined();

    await router.push("/?q=flat&balance=owed");
    await vi.waitFor(() => {
      expect(noMatchButton(wrapper, "Without I am owed")?.text()).toContain("1 group");
    });
    await noMatchButton(wrapper, "Without I am owed")?.trigger("click");

    await vi.waitFor(() => {
      expect(tableTitles(wrapper)).toEqual(["FFlatshare"]);
    });
    expect(wrapper.get<HTMLInputElement>(`main input[aria-label="${enUS.home.search}"]`).element.value).toBe("flat");
  });
});

describe("chips of the filters in force", () => {
  test("remove their own filter only", async () => {
    const { wrapper, router } = await mountAddress("/?currency=EUR,USD&balance=owe");

    await wrapper.get('main button[aria-label="Remove the filter $ USD"]').trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ currency: "EUR", balance: "owe" });
    });
  });

  test("clear the filters of the panel without clearing the search", async () => {
    const { wrapper, router } = await mountAddress("/?q=flat&balance=owe");

    await wrapper
      .findAll('main [data-test="filter-chips"] button')
      .find((button) => button.text() === enUS.filters.clear)
      ?.trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({ q: "flat" });
    });
  });
});

describe("empty state", () => {
  test("offers to create or join a group", async () => {
    useGroups([]);
    const wrapper = await mountOverview();

    expect(wrapper.find('main a[href="/groups/new"]').exists()).toBe(true);
    expect(wrapper.find('main a[href="/join"]').exists()).toBe(true);
  });
});

/** The floating button of the actions on a phone, with the choices it opened. */
function fab(wrapper: VueWrapper): ReturnType<VueWrapper["get"]> {
  return wrapper.get('[data-test="group-actions-fab"]');
}

/** The addresses of the choices, in the order of the alphabet. */
function choices(wrapper: VueWrapper): string[] {
  return fab(wrapper)
    .findAll("a")
    .map((link) => link.attributes("href") ?? "")
    .toSorted((left, right) => left.localeCompare(right));
}

describe("actions on a phone", () => {
  test("open their two choices from one floating button, which a click outside or Escape closes", async () => {
    useGroups([ITALY_ITEM]);
    const wrapper = await mountOverview(WIDTHS.phone);
    const toggle = fab(wrapper).get("button");

    expect(choices(wrapper)).toEqual([]);

    await toggle.trigger("click");
    expect(choices(wrapper)).toEqual(["/groups/new", "/join"]);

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
