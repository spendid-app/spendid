import type { DOMWrapper, VueWrapper } from "@vue/test-utils";
import { flushPromises } from "@vue/test-utils";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import {
  GROUP_PANEL_STORAGE_KEY,
  GROUP_PANEL_WIDTH_REM,
  SIDEBAR_STORAGE_KEY,
  SIDEBAR_WIDTH_REM,
} from "../../config/layout";
import { createWebHistory, type Router } from "vue-router";
import { DIALOG_QUERY } from "../../router/names";
import { API_URL, useMockedApi } from "../support/api";
import {
  ITALY,
  PROFILE,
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

describe("navigation at each width", () => {
  test("shows the full sidebar with the groups and my balance on a large window", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("false");
    expect(navigationNames(wrapper)).toEqual([enUS.nav.label]);
    expect(wrapper.text()).toContain("Italy trip");
    expect(wrapper.text()).toContain("+€86.40");
    expect(wrapper.text()).toContain("-€12.50");
    expect(wrapper.text()).not.toContain("Old trip");
  });

  test("shows the icon rail on a normal window", async () => {
    const wrapper = await mountAtWidth(WIDTHS.normal, "/");

    expect(sidebar(wrapper)?.getAttribute("data-collapsed")).toBe("true");
    await vi.waitFor(() => {
      expect(wrapper.find(`a[href="${ITALY_EXPENSES}"]`).exists()).toBe(true);
    });
  });

  test("lists the same groups in the sidebar and in the icon rail", async () => {
    const inSidebar = await groupLinksAt(WIDTHS.large);
    const inRail = await groupLinksAt(WIDTHS.normal);

    expect(inSidebar).toEqual([ITALY_EXPENSES, "/groups/01900000-0000-7000-8000-000000000002/expenses", "/groups/new"]);
    expect(inRail).toEqual(inSidebar);
  });

  test("shows a top bar and no sidebar on a phone, outside a group", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, "/");

    expect(sidebar(wrapper)).toBeNull();
    expect(wrapper.find("header").text()).toContain(enUS.app.name);
    expect(navigationNames(wrapper)).toEqual([]);
  });

  test("shows the expenses and the balance as tabs on a phone, and the other sections in a menu", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, ITALY_EXPENSES);
    const tabs = wrapper.get(`nav[aria-label="${enUS.group.sections}"]`);

    expect(sidebar(wrapper)).toBeNull();
    expect(tabs.findAll("a").map((tab) => tab.text())).toEqual([
      enUS.group.sectionNames.expenses,
      enUS.group.sectionNames.balance,
    ]);
    expect(wrapper.get(`a[aria-label="${enUS.group.back}"]`).attributes("href")).toBe("/");

    const more = wrapper.get(`button[aria-label="${enUS.group.more}"]`);
    more.element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    await more.trigger("click");

    await vi.waitFor(() => {
      expect([...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)).toEqual([
        enUS.group.sectionNames.stats,
        enUS.group.sectionNames.activity,
        enUS.group.sectionNames.participants,
        enUS.group.sectionNames.settings,
      ]);
    });
  });

  test("shows a section of the menu without tabs on a phone, with a way back to the expenses", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, `/groups/${ITALY.id}/participants`);

    expect(wrapper.find(`nav[aria-label="${enUS.group.sections}"]`).exists()).toBe(false);
    expect(wrapper.get(`a[aria-label="${enUS.group.backToExpenses}"]`).attributes("href")).toBe(ITALY_EXPENSES);
  });

  test("shows the group header and its tabs on a wider window", async () => {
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

describe("invitation dialog", () => {
  test.each([
    ["normal", WIDTHS.normal],
    ["phone", WIDTHS.phone],
  ])("opens as a dialog that holds the focus on a %s window", async (_layout, width) => {
    setWindowWidth(width);
    server.use(...shellHandlers());
    await mountShellAt(`${ITALY_EXPENSES}?${DIALOG_QUERY}=invite`);

    await vi.waitFor(() => {
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(enUS.invitation.title);
    await vi.waitFor(() => {
      expect(dialog?.contains(document.activeElement)).toBe(true);
    });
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
  test("shows the loading state while the group is read", async () => {
    setWindowWidth(WIDTHS.large);
    const answered = Promise.withResolvers<void>();
    server.use(
      http.get(`${API_URL}/groups/:groupId/snapshot`, async () => {
        await answered.promise;

        return HttpResponse.json(snapshotPage(ITALY, 0));
      }),
      ...shellHandlers(),
    );
    const { wrapper } = await mountShellAt(ITALY_EXPENSES);

    expect(wrapper.get('[role="status"]').text()).toContain(enUS.states.loading);

    // The synchronization of the group ends, so that the next test can synchronize it.
    answered.resolve();
    await untilGroupShown(wrapper);
  });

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
    expect(wrapper.get("h1").text()).toBe(enUS.sync.gone);

    const toOverview = wrapper.get('main a[href="/"]');
    expect(toOverview.text()).toBe(enUS.states.toOverview);
    await toOverview.trigger("click");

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

    expect(wrapper.get("h1").text()).toBe(enUS.states.errorTitle);
    expect(wrapper.get("main").text()).toContain(enUS.states.retry);
    const toOverview = wrapper.get('main a[href="/"]');
    expect(toOverview.text()).toBe(enUS.states.toOverview);
    await toOverview.trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe("/");
      expect(wrapper.text()).toContain(ITALY.title);
    });
    expect(wrapper.text()).not.toContain(enUS.states.errorTitle);
  });

  test("shows the empty state of a section that has no screen yet", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, `/groups/${ITALY.id}/activity`);

    expect(wrapper.text()).toContain(enUS.states.notAvailable);
  });
});

/** The modal or panel dialog on screen, which is drawn outside of the mounted application. */
function openDialog(): Element | null {
  return document.querySelector('[role="dialog"]');
}

describe("account settings", () => {
  test.each([WIDTHS.normal, WIDTHS.large])("opens over the current page at %i pixels", async (width) => {
    setWindowWidth(width);
    server.use(...shellHandlers());
    const { wrapper, router } = await mountShellAt(ITALY_EXPENSES);
    await untilGroupShown(wrapper);

    await router.push("/account");
    await flushPromises();

    expect(openDialog()?.textContent).toContain(enUS.account.title);
    expect(wrapper.get("h1").text()).toBe("Italy trip");
  });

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

  test("opens over the overview from a link", async () => {
    setWindowWidth(WIDTHS.large);
    server.use(...shellHandlers());
    const { wrapper } = await mountShellAt("/account");

    expect(openDialog()?.textContent).toContain(enUS.account.title);
    expect(wrapper.find("main").text()).not.toContain(enUS.account.title);
  });

  test("is a page of its own on a phone", async () => {
    const wrapper = await mountAtWidth(WIDTHS.phone, "/account");

    expect(openDialog()).toBeNull();
    expect(wrapper.get("h1").text()).toBe(enUS.account.title);
  });
});

describe("account menu", () => {
  test("names the account and its e-mail address in the full sidebar", async () => {
    const wrapper = await mountAtWidth(WIDTHS.large, "/");

    await vi.waitFor(() => {
      const button = wrapper.get("[data-account-menu]");

      expect(button.text()).toContain(PROFILE.displayName);
      expect(button.text()).toContain(PROFILE.email);
      // Its text names it: another name would hide what it shows from someone who speaks to the page.
      expect(button.attributes("aria-label")).toBeUndefined();
      expect(button.get('[aria-hidden="true"]').text()).toBe("A");
    });
  });

  test("has a name in the icon rail, where it shows the avatar alone", async () => {
    const wrapper = await mountAtWidth(WIDTHS.normal, "/");

    expect(wrapper.get("[data-account-menu]").attributes("aria-label")).toBe(enUS.nav.account);
  });

  test.each([WIDTHS.large, WIDTHS.normal])("opens with a right click at %i pixels", async (width) => {
    const wrapper = await mountAtWidth(width, "/");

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
  test("shows the balance beside the expenses, with its own tabs in place of those of the header", async () => {
    const { wrapper } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);
    const tabs = groupPanel(wrapper).findAll("nav a");

    expect(wrapper.findAll(`nav[aria-label="${enUS.group.sections}"]`)).toHaveLength(1);
    expect(tabs.map((tab) => tab.text())).toEqual([
      enUS.group.sectionNames.balance,
      enUS.group.sectionNames.stats,
      enUS.group.sectionNames.activity,
      enUS.group.sectionNames.participants,
      enUS.group.sectionNames.settings,
    ]);
    expect(currentTab(wrapper)).toBe(enUS.group.sectionNames.balance);
  });

  test.each(["balance", "stats", "activity", "participants", "settings"] as const)(
    "shows the route of the %s in the panel, beside the expenses",
    async (section) => {
      const { wrapper } = await mountGroupAt(WIDTHS.large, `/groups/${ITALY.id}/${section}`);

      expect(currentTab(wrapper)).toBe(enUS.group.sectionNames[section]);
      expect(wrapper.text()).toContain(enUS.expenses.emptyTitle);
    },
  );

  test("opens the participants tab from the header, and moves the focus to it", async () => {
    const { wrapper, router } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);

    const button = wrapper.findAll("header button").find((candidate) => candidate.text().endsWith("participants"));
    // Its label names it, without the initials beside it.
    expect(button?.attributes("aria-label")).toBeUndefined();
    await button?.trigger("click");
    await flushPromises();

    expect(router.currentRoute.value.path).toBe(`/groups/${ITALY.id}/participants`);
    expect(currentTab(wrapper)).toBe(enUS.group.sectionNames.participants);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(enUS.group.sectionNames.participants);
    expect(openDialog()).toBeNull();
  });

  test("leaves the panel as it is under the invitation", async () => {
    const { wrapper } = await mountGroupAt(WIDTHS.large, `/groups/${ITALY.id}/participants`);
    await wrapper.get(`button[aria-label="${enUS.panel.collapse}"]`).trigger("click");

    await wrapper.get('[data-test="invite"]').trigger("click");
    await flushPromises();

    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("true");
  });

  test("keeps the panel collapsed, and expands it for a linked section without forgetting the choice", async () => {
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

  test("expands on the tab picked in the rail, and stays expanded", async () => {
    localStorage.setItem(GROUP_PANEL_STORAGE_KEY, JSON.stringify({ collapsed: true, widthRem: null }));
    const { wrapper, router } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);

    await groupPanel(wrapper).get(`a[aria-label="${enUS.group.sectionNames.activity}"]`).trigger("click");
    await flushPromises();
    await router.push(ITALY_EXPENSES);
    await flushPromises();

    expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("false");
  });

  test.each(["ctrlKey", "metaKey", "shiftKey"])(
    "leaves a click on a tab with %s to the browser, and keeps the panel collapsed",
    async (modifier) => {
      const choice = JSON.stringify({ collapsed: true, widthRem: null });
      localStorage.setItem(GROUP_PANEL_STORAGE_KEY, choice);
      const { wrapper, router } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);
      const tab = groupPanel(wrapper).get(`a[aria-label="${enUS.group.sectionNames.activity}"]`);

      /* The test browser cannot follow the link as a real one would in another tab. */
      window.addEventListener("click", (event) => event.preventDefault(), { once: true });
      await tab.trigger("click", { [modifier]: true });
      await flushPromises();

      expect(router.currentRoute.value.path).toBe(ITALY_EXPENSES);
      expect(groupPanel(wrapper).attributes("data-panel-collapsed")).toBe("true");
      expect(localStorage.getItem(GROUP_PANEL_STORAGE_KEY)).toBe(choice);
    },
  );

  test("resizes the panel with the arrow keys, towards the expenses to widen it, and keeps the width", async () => {
    const first = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);
    const splitter = `[role="separator"][aria-label="${enUS.panel.resize}"]`;
    await first.wrapper.get(splitter).trigger("keydown", { key: "ArrowLeft" });
    first.wrapper.unmount();

    const { wrapper } = await mountGroupAt(WIDTHS.large, ITALY_EXPENSES);

    expect(wrapper.get(splitter).attributes("aria-valuenow")).toBe(String(GROUP_PANEL_WIDTH_REM.default + 1));
  });

  test("keeps its tabs while an expense shows in a modal, and goes back to the tab that was open", async () => {
    const { wrapper, router } = await mountGroupAt(WIDTHS.large, `/groups/${ITALY.id}/stats`);
    await router.push(`/groups/${ITALY.id}/expenses/1`);
    await flushPromises();

    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe(enUS.expense.title);
    expect(currentTab(wrapper)).toBe(enUS.group.sectionNames.stats);

    document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Close"]')?.click();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`/groups/${ITALY.id}/stats`);
    });
  });

  test.each([WIDTHS.normal, WIDTHS.phone])("shows an expense in a modal at %i pixels", async (width) => {
    await mountGroupAt(width, `/groups/${ITALY.id}/expenses/1`);

    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe(enUS.expense.title);
  });
});
