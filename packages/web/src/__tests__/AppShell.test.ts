import type { DOMWrapper, VueWrapper } from "@vue/test-utils";
import { flushPromises } from "@vue/test-utils";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../locales/en-US.json";
import { SIDEBAR_STORAGE_KEY, SIDEBAR_WIDTH_REM } from "../config/layout";
import { PANEL_QUERY } from "../router/names";
import { API_URL, useMockedApi } from "./support/api";
import {
  ITALY,
  WIDTHS,
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
} from "./support/shell";

const server = useMockedApi();
useCleanBrowser();

const ITALY_EXPENSES = `/groups/${ITALY.id}/expenses`;

function navigationNames(wrapper: VueWrapper): string[] {
  return wrapper.findAll("nav").map((nav) => nav.attributes("aria-label") ?? "");
}

/** The sidebar of the shell, or null when the layout has none. */
function sidebar(wrapper: VueWrapper): Element | null {
  const found = wrapper.find("[data-collapsed]");

  return found.exists() ? found.element : null;
}

/** The separator that resizes the sidebar. */
function separator(wrapper: VueWrapper): Omit<DOMWrapper<Element>, "exists"> {
  return wrapper.get(`[role="separator"][aria-label="${enUS.nav.resize}"]`);
}

async function mountAtWidth(width: number, path: string): Promise<VueWrapper> {
  setWindowWidth(width);
  server.use(...shellHandlers());
  const { wrapper } = await mountShellAt(path);

  if (path.startsWith("/groups/")) {
    await untilGroupShown(wrapper);
  }

  return wrapper;
}

describe("navigation at each width", () => {
  test("shows the full sidebar with the groups and my balance on a large window", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("false");
    expect(navigationNames(wrapper)).toEqual([enUS.nav.label]);
    expect(wrapper.text()).toContain(enUS.nav.groups);
    expect(wrapper.text()).toContain("Italy trip");
    expect(wrapper.text()).toContain("+€86.40");
    expect(wrapper.text()).toContain("-€12.50");
    expect(wrapper.text()).not.toContain("Old trip");
  });

  test("shows the icon rail, without labels, on a normal window", async () => {
    const wrapper = await mountAtWidth(WIDTHS.normal, "/");

    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("true");
    expect(wrapper.text()).not.toContain(enUS.nav.groups);
    expect(wrapper.find(`a[href="${ITALY_EXPENSES}"]`).exists()).toBe(true);
  });

  test("shows a top bar and no sidebar on a phone, outside a group", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, "/");

    expect(sidebar(wrapper)).toBeNull();
    expect(wrapper.find("header").text()).toContain(enUS.app.name);
    expect(navigationNames(wrapper)).toEqual([]);
  });

  test("shows the group sections in a bottom bar on a phone, inside a group", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, ITALY_EXPENSES);
    const bar = wrapper.get(`nav[aria-label="${enUS.group.sections}"]`);

    expect(sidebar(wrapper)).toBeNull();
    expect(bar.findAll("a, button").map((control) => control.text())).toEqual([
      enUS.group.sectionNames.expenses,
      enUS.group.sectionNames.balance,
      enUS.group.sectionNames.stats,
      enUS.group.more,
    ]);
    expect(wrapper.get(`a[aria-label="${enUS.group.back}"]`).attributes("href")).toBe("/");
  });

  test("shows the group header and its five tabs on a wider window", async () => {
    const wrapper = await mountAtWidth(WIDTHS.normal, ITALY_EXPENSES);
    const tabs = wrapper.get(`nav[aria-label="${enUS.group.sections}"]`);

    expect(wrapper.get("h1").text()).toBe("Italy trip");
    expect(tabs.findAll("a").map((tab) => tab.text())).toEqual(Object.values(enUS.group.sectionNames));
    expect(tabs.get('[aria-current="page"]').text()).toBe(enUS.group.sectionNames.expenses);
  });

  test("names the section in the title on a phone, outside the expenses", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, `/groups/${ITALY.id}/stats`);

    expect(wrapper.get("h1").text()).toBe(enUS.group.sectionNames.stats);
  });
});

describe("sidebar", () => {
  test("keeps the sidebar collapsed with the keyboard at every width", async () => {
    const first = await mountAtWidth(WIDTHS.large, "/");
    await separator(first).trigger("keydown", { key: "Enter" });
    expect(sidebar(first)?.getAttribute("data-collapsed")).toBe("true");
    first.unmount();

    const again = await mountAtWidth(WIDTHS.large, "/");

    expect(sidebar(again)?.getAttribute("data-collapsed")).toBe("true");
  });

  test("keeps the sidebar expanded on a normal window once the user expands it", async () => {
    const first = await mountAtWidth(WIDTHS.normal, "/");
    await first.get(`button[aria-label="${enUS.nav.expand}"]`).trigger("click");
    first.unmount();

    const again = await mountAtWidth(WIDTHS.normal, "/");

    expect(sidebar(again)?.getAttribute("data-collapsed")).toBe("false");
    expect(again.get(`button[aria-label="${enUS.nav.collapse}"]`).attributes("aria-expanded")).toBe("true");
  });

  test("resizes the sidebar with the arrow keys and keeps the width", async () => {
    const first = await mountAtWidth(WIDTHS.large, "/");
    await separator(first).trigger("keydown", { key: "ArrowRight" });
    await separator(first).trigger("keydown", { key: "ArrowRight" });
    first.unmount();

    const again = await mountAtWidth(WIDTHS.large, "/");

    expect(separator(again).attributes("aria-valuenow")).toBe(String(SIDEBAR_WIDTH_REM.default + 2));
    expect(sidebar(again)?.getAttribute("style")).toContain(`width: ${SIDEBAR_WIDTH_REM.default + 2}rem`);
  });

  test("goes to the narrowest and widest sizes with Home and End, and collapses below the narrowest", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    await separator(wrapper).trigger("keydown", { key: "End" });
    expect(separator(wrapper).attributes("aria-valuenow")).toBe(String(SIDEBAR_WIDTH_REM.max));
    await separator(wrapper).trigger("keydown", { key: "Home" });
    expect(separator(wrapper).attributes("aria-valuenow")).toBe(String(SIDEBAR_WIDTH_REM.min));
    await separator(wrapper).trigger("keydown", { key: "ArrowLeft" });
    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("true");
    await separator(wrapper).trigger("keydown", { key: "ArrowRight" });
    expect(separator(wrapper).attributes("aria-valuenow")).toBe(String(SIDEBAR_WIDTH_REM.min));
  });

  test("ignores a stored choice it cannot read", async () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify({ collapsed: "yes", widthRem: "wide" }));
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("false");
    expect(separator(wrapper).attributes("aria-valuenow")).toBe(String(SIDEBAR_WIDTH_REM.default));
  });
});

describe("right panel", () => {
  test("sits beside the content on a large window, takes the focus, and gives it back on Escape", async () => {
    setWindowWidth(WIDTHS.large);
    server.use(...shellHandlers());
    const { wrapper, router } = await mountShellAt(ITALY_EXPENSES);
    await untilGroupShown(wrapper);
    const invite = wrapper.get<HTMLButtonElement>(`button[aria-haspopup="dialog"]:not([aria-label])`);
    invite.element.focus();

    await invite.trigger("click");
    await flushPromises();

    const panel = wrapper.get("section[aria-labelledby]");
    expect(router.currentRoute.value.query[PANEL_QUERY]).toBe("participants");
    expect(document.activeElement?.textContent).toBe(enUS.group.participantsTitle);
    expect(wrapper.text()).toContain(enUS.group.sectionNames.expenses);

    await panel.trigger("keydown", { key: "Escape" });
    await flushPromises();

    expect(router.currentRoute.value.query[PANEL_QUERY]).toBeUndefined();
    expect(wrapper.find("section[aria-labelledby]").exists()).toBe(false);
    expect(document.activeElement).toBe(invite.element);
  });

  test.each([
    ["normal", WIDTHS.normal],
    ["phone", WIDTHS.phone],
  ])("opens as a dialog that holds the focus on a %s window", async (_layout, width) => {
    setWindowWidth(width);
    server.use(...shellHandlers());
    await mountShellAt(`${ITALY_EXPENSES}?${PANEL_QUERY}=participants`);

    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(enUS.group.participantsTitle);
    await vi.waitFor(() => {
      expect(dialog?.contains(document.activeElement)).toBe(true);
    });
  });
});

describe("shared states", () => {
  test("shows the loading state while the group is read", async () => {
    setWindowWidth(WIDTHS.large);
    server.use(
      http.get(`${API_URL}/groups/:groupId`, async () => {
        await delay("infinite");

        return HttpResponse.json(ITALY);
      }),
      ...shellHandlers(),
    );
    const { wrapper } = await mountShellAt(ITALY_EXPENSES);

    expect(wrapper.get('[role="status"]').text()).toContain(enUS.states.loading);
  });

  test("shows the error state when the group cannot be read, and tries again on demand", async () => {
    setWindowWidth(WIDTHS.large);
    let calls = 0;
    server.use(
      http.get(`${API_URL}/groups/:groupId`, () => {
        calls += 1;

        return calls === 1 ? HttpResponse.error() : HttpResponse.json(ITALY);
      }),
      ...shellHandlers(),
    );
    const { wrapper } = await mountShellAt(ITALY_EXPENSES);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.states.errorTitle);
    });

    const retry = wrapper.findAll("button").find((button) => button.text() === enUS.states.retry);
    await retry?.trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.find("h1").text()).toBe("Italy trip");
    });
  });

  test("shows the empty state of a section that has no screen yet", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, `/groups/${ITALY.id}/activity`);

    expect(wrapper.text()).toContain(enUS.states.notAvailable);
  });
});
