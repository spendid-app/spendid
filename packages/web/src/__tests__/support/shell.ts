import ui from "@nuxt/ui/vue-plugin";
import { useQueryCache } from "@pinia/colada";
import type { Group, GroupListItem, GroupPage, User } from "@spendid/client";
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler } from "msw";
import { afterEach, expect, vi } from "vitest";
import { createMemoryHistory, type Router, type RouterHistory } from "vue-router";
import App from "../../App.vue";
import { createAppI18n } from "../../i18n";
import { dataLayer } from "../../plugins/data";
import { localDatabase } from "../../plugins/localDatabase";
import { createAppRouter } from "../../router";
import { loadPages } from "../../router/pages";
import type { LocalDatabase } from "../../sync/database";
import { API_URL } from "./api";
import { emptyLocalDatabase } from "./localDatabase";
import { changesPage, GROUP, snapshotPage } from "./sync";
import { clearToasts } from "./toasts";

/** Widths of the three layouts, those of the wireframes, and one between the phone and the filter column. */
export const WIDTHS = { large: 1920, normal: 1280, drawer: 900, phone: 390 } as const;

export const ITALY: Group = {
  id: "01900000-0000-7000-8000-000000000001",
  title: "Italy trip",
  description: null,
  icon: "🍕",
  currencyCode: "EUR",
  role: "owner",
  archived: false,
  participantId: "01900000-0000-7000-8000-000000000011",
  userId: GROUP.userId,
  invitationToken: "token",
  changeSeq: 0,
  rev: 1,
};

const FLATSHARE: Group = { ...ITALY, id: "01900000-0000-7000-8000-000000000002", title: "Flatshare", icon: null };

const ARCHIVED: Group = { ...ITALY, id: "01900000-0000-7000-8000-000000000003", title: "Old trip", archived: true };

/** A group of the list, with my balance in it, `null` where I am no participant, and no activity yet. */
export function listItem(group: Group, balanceMinor: string | null): GroupListItem {
  return {
    ...group,
    summary: {
      balanceMinor,
      totalSpentMinor: "0",
      activeParticipantCount: 4,
      activeParticipants: [],
      latestActivity: null,
    },
  };
}

const GROUP_PAGE: GroupPage = {
  items: [listItem(ITALY, "8640"), listItem(FLATSHARE, "-1250"), listItem(ARCHIVED, "0")],
  nextCursor: null,
};

export const PROFILE: User = {
  id: GROUP.userId,
  displayName: "Ana",
  email: "ana@example.org",
  locale: "en-US",
  avatarUrl: null,
};

/**
 * Answers the reads of the shell: the profile, the list of groups, and the snapshot and changes of each group.
 *
 * The member accounts of a group are listed as none, so that no account name shows.
 */
export function shellHandlers(): HttpHandler[] {
  return [
    http.get(`${API_URL}/users/me`, () => HttpResponse.json(PROFILE)),
    http.get(`${API_URL}/groups`, () => HttpResponse.json(GROUP_PAGE)),
    http.get(`${API_URL}/groups/:groupId/snapshot`, ({ params }) => {
      const item = GROUP_PAGE.items.find(({ id }) => id === params["groupId"]);

      if (item === undefined) {
        return HttpResponse.json({ code: "not_found", message: "" }, { status: 404 });
      }

      const { summary: _summary, ...group } = item;

      return HttpResponse.json(snapshotPage(group, 0));
    }),
    http.get(`${API_URL}/groups/:groupId/changes`, () => HttpResponse.json(changesPage(0))),
    http.get(`${API_URL}/groups/:groupId/members`, () => HttpResponse.json([])),
  ];
}

/** Gives the window a width, as `innerWidth` and `matchMedia` report it for the `min-width` queries of the layout. */
export function setWindowWidth(width: number): void {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => {
      const minWidth = /min-width:\s*(\d+)px/u.exec(query)?.[1];
      const listeners: EventTarget = new EventTarget();

      return Object.assign(listeners, {
        matches: minWidth !== undefined && width >= Number(minWidth),
        media: query,
        onchange: null,
        addListener: (): void => {},
        removeListener: (): void => {},
      });
    },
  });
}

/** Gives the browser a list of preferred languages, as `navigator.languages` reports it. */
export function setBrowserLanguages(languages: readonly string[]): void {
  Object.defineProperty(navigator, "languages", { configurable: true, get: () => languages });
}

/** Clears what a test left in the browser: toasts, storage, the theme class and the stubbed browser state. */
export function useCleanBrowser(): void {
  enableAutoUnmount(afterEach);
  afterEach(clearToasts);
  afterEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
    setBrowserLanguages(["en-US"]);
  });
}

/** Waits until the group is read and its header shown. */
export async function untilGroupShown(wrapper: VueWrapper): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.find("h1").exists()).toBe(true);
  });
}

/** The application mounted on its router. */
export interface MountedShell {
  wrapper: VueWrapper;
  router: Router;
}

/**
 * Mounts the whole application at a path, attached to the document so that focus moves as in a browser.
 *
 * @param path - The path to open.
 * @param history - A memory history by default, which does not record the previous entry as a browser does.
 * @param database - The local database of the application, an empty one by default.
 */
export async function mountShellAt(
  path: string,
  history: RouterHistory = createMemoryHistory(),
  database: LocalDatabase = emptyLocalDatabase(),
): Promise<MountedShell> {
  /* As in a browser a moment after the opening: a page that opens later waits for no file. */
  await loadPages();
  const router = createAppRouter(history);
  await router.push(path);
  const wrapper = mount(App, {
    attachTo: document.body,
    global: { plugins: [router, dataLayer(router), localDatabase(database), createAppI18n(), ui] },
  });
  await flushPromises();

  return { wrapper, router };
}

/** Waits until the application shows a path, its query included. */
export async function untilPathIs(wrapper: VueWrapper, path: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe(path);
  });
}

/** Waits until the page reads nothing more, so that every read it makes is counted and none outlives the test. */
export async function untilReadsEnd(wrapper: VueWrapper): Promise<void> {
  const queries = useQueryCache(wrapper.vm.$pinia);
  await vi.waitFor(() => {
    expect(queries.getEntries().map(({ asyncStatus }) => asyncStatus.value)).not.toContain("loading");
  });
}
