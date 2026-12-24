import type { DOMWrapper, VueWrapper } from "@vue/test-utils";
import { flushPromises } from "@vue/test-utils";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import { GROUP_PANEL_STORAGE_KEY, SIDEBAR_WIDTH_REM } from "../../config/layout";
import { createWebHistory, type Router } from "vue-router";
import { DIALOG_QUERY, GROUP_SECTIONS } from "../../router/names";
import { API_URL, useMockedApi } from "../support/api";
import {
  ITALY,
  WIDTHS,
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
} from "../support/shell";
import { snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const ITALY_EXPENSES = `/groups/${ITALY.id}/expenses`;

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

/** The links of the sidebar that open a group or the page to create one, at a width. */
async function groupLinksAt(width: number): Promise<string[]> {
  const wrapper = await mountAtWidth(width, "/");
  await vi.waitFor(() => {
    expect(wrapper.find(`nav a[href$="/expenses"]`).exists()).toBe(true);
  });
  const links = wrapper.findAll(`[data-collapsed] a[href^="/groups/"]`).map((link) => link.attributes("href") ?? "");
  wrapper.unmount();

  return links;
}

/** The addresses of some links, or of the items of a menu. */
function hrefsOf(links: Iterable<Element>): string[] {
  return [...links].map((link) => link.getAttribute("href") ?? "");
}

describe("navigation at each width", () => {
  test("shows the full sidebar with the groups and my balance on a large window", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("false");
    expect(wrapper.text()).toContain("+€86.40");
    expect(wrapper.text()).toContain("-€12.50");
    expect(wrapper.text()).not.toContain("Old trip");
  });

  test("lists the same groups in the sidebar and in the icon rail", async () => {
    const inSidebar = await groupLinksAt(WIDTHS.large);
    const inRail = await groupLinksAt(WIDTHS.normal);

    expect(inSidebar).toEqual([ITALY_EXPENSES, "/groups/01900000-0000-7000-8000-000000000002/expenses", "/groups/new"]);
    expect(inRail).toEqual(inSidebar);
  });

  test("gives a way to every section and back on a phone, from the tabs and the menu", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, ITALY_EXPENSES);

    expect(sidebar(wrapper)).toBeNull();
    expect(wrapper.get(`a[aria-label="${enUS.group.back}"]`).attributes("href")).toBe("/");
    const tabs = hrefsOf(wrapper.get(`nav[aria-label="${enUS.group.sections}"]`).element.querySelectorAll("a"));

    const more = wrapper.get(`button[aria-label="${enUS.group.more}"]`);
    more.element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    await more.trigger("click");
    const items = await vi.waitUntil(() => {
      const found = document.querySelectorAll('[role="menuitem"]');

      return found.length > 0 ? found : undefined;
    });

    const reached = [...tabs, ...hrefsOf(items)];
    expect(reached).toHaveLength(GROUP_SECTIONS.length);
    expect(reached).toEqual(expect.arrayContaining(GROUP_SECTIONS.map((section) => `/groups/${ITALY.id}/${section}`)));
  });

  test("leads back to the expenses from a section of the menu on a phone", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, `/groups/${ITALY.id}/participants`);

    expect(wrapper.get(`a[aria-label="${enUS.group.backToExpenses}"]`).attributes("href")).toBe(ITALY_EXPENSES);
  });
});

describe("sidebar", () => {
  test("resizes the sidebar with the arrow keys and keeps the width", async () => {
    const first = await mountAtWidth(WIDTHS.large, "/");
    await separator(first).trigger("keydown", { key: "ArrowRight" });
    await separator(first).trigger("keydown", { key: "ArrowRight" });
    first.unmount();

    const again = await mountAtWidth(WIDTHS.large, "/");

    expect(separator(again).attributes("aria-valuenow")).toBe(String(SIDEBAR_WIDTH_REM.default + 2));
  });
});

async function mountInBrowserAt(path: string): Promise<MountedGroup> {
  setWindowWidth(WIDTHS.normal);
  server.use(...shellHandlers());

  return mountShellAt(path, createWebHistory());
}

describe("history of the invitation dialog", () => {
  const CLOSE_BUTTON = '[role="dialog"] button[aria-label="Close"]';

  async function closeDialog(router: Router): Promise<void> {
    await vi.waitFor(() => {
      expect(document.querySelector(CLOSE_BUTTON)).not.toBeNull();
    });
    document.querySelector<HTMLButtonElement>(CLOSE_BUTTON)?.click();
    await vi.waitFor(() => {
      expect(router.currentRoute.value.query).toEqual({});
    });
  }

  test("goes back to the page under it, so Back does not open it again", async () => {
    const { wrapper, router } = await mountInBrowserAt("/");
    await router.push(ITALY_EXPENSES);
    await untilGroupShown(wrapper);
    await wrapper.get('[data-test="invite"]').trigger("click");
    await flushPromises();

    await closeDialog(router);
    router.back();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe("/");
    });
  });

  test("takes the place of its own entry when it was opened by its link", async () => {
    const { router } = await mountInBrowserAt(`${ITALY_EXPENSES}?${DIALOG_QUERY}=invite`);

    await closeDialog(router);

    expect(router.currentRoute.value.fullPath).toBe(ITALY_EXPENSES);
    expect(JSON.stringify(router.options.history.state["back"])).not.toContain(DIALOG_QUERY);
  });
});

describe("shared states", () => {
  test("shows the error state when the group cannot be read, and tries again on demand", async () => {
    setWindowWidth(WIDTHS.large);
    let calls = 0;
    server.use(
      http.get(`${API_URL}/groups/:groupId/snapshot`, () => {
        calls += 1;

        return calls === 1 ? HttpResponse.error() : HttpResponse.json(snapshotPage(ITALY, 0));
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

  test("leads back to the overview from a group that is not available, on a phone", async () => {
    setWindowWidth(WIDTHS.phone);
    server.use(...shellHandlers());
    const { wrapper, router } = await mountShellAt("/groups/00000000-0000-0000-0000-000000000000/expenses");
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.sync.gone);
    });

    await wrapper.get('main a[href="/"]').trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe("/");
      expect(wrapper.text()).toContain(ITALY.title);
    });
  });

  test("leads back to the overview from a group that cannot be read, on a phone", async () => {
    setWindowWidth(WIDTHS.phone);
    server.use(
      http.get(`${API_URL}/groups/:groupId/snapshot`, () => HttpResponse.error()),
      ...shellHandlers(),
    );
    const { wrapper, router } = await mountShellAt(ITALY_EXPENSES);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.states.errorTitle);
    });

    await wrapper.get('main a[href="/"]').trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe("/");
      expect(wrapper.text()).toContain(ITALY.title);
    });
  });
});

/** The modal or panel dialog on screen, which is drawn outside of the mounted application. */
function openDialog(): Element | null {
  return document.querySelector('[role="dialog"]');
}

describe("account settings", () => {
  test("returns to the page under it when closed", async () => {
    setWindowWidth(WIDTHS.large);
    server.use(...shellHandlers());
    const { wrapper, router } = await mountShellAt(ITALY_EXPENSES);
    await untilGroupShown(wrapper);
    await router.push("/account");
    await flushPromises();

    openDialog()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(ITALY_EXPENSES);
      expect(openDialog()).toBeNull();
      expect(document.activeElement?.hasAttribute("data-account-menu")).toBe(true);
    });
  });
});

describe("account menu", () => {
  test("opens with a right click", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    await wrapper.get("[data-account-menu]").trigger("contextmenu");

    await vi.waitFor(() => {
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });
  });

  test("gives the focus back to its button after a click outside of it", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");
    const button = wrapper.get("[data-account-menu]");
    await button.trigger("keydown", { key: "Enter" });
    await vi.waitFor(() => {
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });

    await delay();
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));

    await vi.waitFor(() => {
      expect(document.querySelector('[role="menu"]')).toBeNull();
      expect(document.activeElement).toBe(button.element);
    });
  });
});

/** The group panel of a large window. */
function groupPanel(wrapper: VueWrapper): Omit<DOMWrapper<Element>, "exists"> {
  return wrapper.get(`aside[aria-label="${enUS.panel.label}"]`);
}

/** The tab of the group panel that is current. */
function currentTab(wrapper: VueWrapper): string | undefined {
  return groupPanel(wrapper).get('a[aria-current="page"]').attributes("aria-label");
}

interface MountedGroup {
  wrapper: VueWrapper;
  router: Router;
}

async function mountGroupAt(width: number, path: string): Promise<MountedGroup> {
  setWindowWidth(width);
  server.use(...shellHandlers());
  const mounted = await mountShellAt(path);
  await untilGroupShown(mounted.wrapper);

  return mounted;
}

describe("group panel of a large window", () => {
  test("opens the participants tab from the header, and moves the focus to it", async () => {
    const { wrapper, router } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);

    const button = wrapper.findAll("header button").find((candidate) => candidate.text().endsWith("participants"));
    await button?.trigger("click");
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(`/groups/${ITALY.id}/participants`);
    expect(currentTab(wrapper)).toBe(enUS.group.sectionNames.participants);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(enUS.group.sectionNames.participants);
    expect(openDialog()).toBeNull();
  });

  test("keeps the panel collapsed, expands it for a linked section, and for good on the tab picked in the rail", async () => {
    const first = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);
    await first.wrapper.get(`button[aria-label="${enUS.panel.collapse}"]`).trigger("click");
    first.wrapper.unmount();

    const { wrapper, router } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);
    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("true");

    await router.push(`/groups/${ITALY.id}/stats`);
    await flushPromises();
    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("false");

    await router.push(ITALY_EXPENSES);
    await flushPromises();
    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("true");

    await groupPanel(wrapper).get(`a[aria-label="${enUS.group.sectionNames.activity}"]`).trigger("click");
    await flushPromises();
    await router.push(ITALY_EXPENSES);
    await flushPromises();
    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("false");
  });

  test("hands the focus from the button that collapses the panel to the one that expands it", async () => {
    const { wrapper } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);

    await wrapper.get(`button[aria-label="${enUS.panel.collapse}"]`).trigger("click");
    await flushPromises();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(enUS.panel.expand);

    await groupPanel(wrapper).get(`button[aria-label="${enUS.panel.expand}"]`).trigger("click");
    await flushPromises();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(enUS.panel.collapse);
  });

  test("leaves a click on a tab with a modifier key to the browser, and keeps the panel collapsed", async () => {
    const choice = JSON.stringify({ collapsed: true, widthRem: null });
    localStorage.setItem(GROUP_PANEL_STORAGE_KEY, choice);
    const { wrapper, router } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);
    const tab = groupPanel(wrapper).get(`a[aria-label="${enUS.group.sectionNames.activity}"]`);

    /* The test browser cannot follow the link as a real one would in another tab. */
    window.addEventListener("click", (event) => event.preventDefault(), { once: true });
    await tab.trigger("click", { ctrlKey: true });
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(ITALY_EXPENSES);
    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("true");
    expect(localStorage.getItem(GROUP_PANEL_STORAGE_KEY)).toBe(choice);
  });

  test("keeps its tabs while an expense shows in a modal, and goes back to the tab that was open", async () => {
    const { wrapper, router } = await mountGroupAt(WIDTHS.large, `/groups/${ITALY.id}/stats`);
    await router.push(`/groups/${ITALY.id}/expenses/1`);
    await flushPromises();

    expect(openDialog()).not.toBeNull();
    expect(currentTab(wrapper)).toBe(enUS.group.sectionNames.stats);

    document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Close"]')?.click();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`/groups/${ITALY.id}/stats`);
    });
  });
});
