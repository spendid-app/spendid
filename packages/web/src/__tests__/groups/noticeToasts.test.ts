import type { VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { MAX_TOASTS } from "../../config/toasts";
import enUS from "../../locales/en-US.json";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import type { RefusalNotice, SyncNotice } from "../../sync/notices";
import { writeChange } from "../../sync/write";
import { errorResponse, useMockedApi } from "../support/api";
import { useToasts } from "../../composables/shell/toasts";
import { comeBackToWindow } from "../support/browser";
import {
  ITALY,
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { batchOf, conflict } from "../support/sync";
import {
  closeToast,
  pressToastAction,
  toastDurations,
  toastElements,
  toastText,
  untilToastOf,
} from "../support/toasts";
import { TRIP, TRIP_URL, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

/** A refused change of an expense, in the group of Italy unless told otherwise. */
function refusal(name: string, overrides: Partial<RefusalNotice> = {}): RefusalNotice {
  return {
    kind: "conflict",
    groupId: ITALY.id,
    groupTitle: ITALY.title,
    entity: "expense",
    name,
    code: null,
    dropped: 0,
    detail: { kind: "notApplied" },
    ...overrides,
  };
}

function loss(count: number): SyncNotice {
  return { kind: "unsent", groupId: TRIP.id, groupTitle: "Lisbon", count, entities: [] };
}

async function mountOverview(path: string = "/"): Promise<MountedShell> {
  server.use(...shellHandlers());

  return await mountShellAt(path);
}

function report(wrapper: VueWrapper, ...notices: SyncNotice[]): void {
  const store = useSyncNoticeStore(wrapper.vm.$pinia);

  for (const notice of notices) {
    store.report(notice);
  }
}

/** Title and description of each toast on the screen. */
function shownTexts(): (string | undefined)[][] {
  return toastElements().map((toast) => [toastText(toast, "title"), toastText(toast, "description")]);
}

async function untilTitlesAre(expected: string[]): Promise<void> {
  await vi.waitFor(() => {
    expect(toastElements().map((toast) => toastText(toast, "title"))).toEqual(expected);
  });
}

async function untilTextsAre(expected: string[][]): Promise<void> {
  await vi.waitFor(() => {
    expect(shownTexts()).toEqual(expected);
  });
}

describe("a change refused away from its group", () => {
  test("is told with the title of the group, whose screen then explains it", async () => {
    const database = await tripDatabase(server);
    await writeChange(database, TRIP.id, { type: "group.update", title: "Mine" });
    server.use(
      http.post(`${TRIP_URL}/mutations`, async ({ request }) =>
        HttpResponse.json({
          results: (await batchOf(request)).map(({ mutationId }) =>
            conflict(mutationId, { ...TRIP, title: "Theirs", rev: 2, changeSeq: 2 }),
          ),
        }),
      ),
    );
    const { wrapper, router } = await mountShellAt("/", undefined, database);

    const toast = await untilToastOf("warning");
    expect(shownTexts()).toEqual([
      ["Change not applied in “Theirs”", "Someone else changed the group at the same time: their version is shown."],
    ]);
    pressToastAction(toast, enUS.toasts.changesRefused.open);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`/groups/${TRIP.id}/expenses`);
      expect(wrapper.get('[data-test="sync-notices"]').text()).toContain("You entered “Mine”. It is now “Theirs”.");
      expect(toastElements()).toHaveLength(0);
    });
  });

  test("shares one toast with the others of the group, which stays until it is closed", async () => {
    const { wrapper } = await mountOverview();
    report(wrapper, refusal("Taxi"));
    await untilToastOf("warning");

    report(wrapper, refusal("Dinner"), refusal("Hotel"));

    await untilTextsAre([["3 changes not applied in “Italy trip”", "Open the group to see what happened to them."]]);
    expect(toastDurations()).toEqual([0]);
  });

  test("has a toast of its own beside that of another group", async () => {
    const { wrapper } = await mountOverview();

    report(wrapper, refusal("Taxi"), refusal("Dinner", { groupId: TRIP.id, groupTitle: "Lisbon" }));

    await untilTitlesAre(["Change not applied in “Italy trip”", "Change not applied in “Lisbon”"]);
  });

  test("is not told again once the user closed its toast, nor counted with the next ones", async () => {
    const { wrapper } = await mountOverview();
    report(wrapper, refusal("Taxi"));
    closeToast(await untilToastOf("warning"));
    await untilTextsAre([]);

    report(wrapper, refusal("Dinner"));

    await untilTextsAre([
      [
        "Change not applied in “Italy trip”",
        "Someone else changed the expense “Dinner” at the same time: their version is shown.",
      ],
    ]);
  });

  test("has no toast while the screen of its group shows it, nor once that screen is left", async () => {
    setWindowWidth(WIDTHS.normal);
    const { wrapper, router } = await mountOverview(`/groups/${ITALY.id}/expenses`);
    await untilGroupShown(wrapper);
    report(wrapper, refusal("Taxi"));
    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="sync-notices"]').text()).toContain("Taxi");
    });

    await router.push("/");
    report(wrapper, loss(1));

    await untilTitlesAre(["Change lost"]);
  });

  test("is told over a section of its group that shows no notice", async () => {
    setWindowWidth(WIDTHS.normal);
    const { wrapper } = await mountOverview(`/groups/${ITALY.id}/stats`);
    await untilGroupShown(wrapper);

    report(wrapper, refusal("Taxi"));

    await untilToastOf("warning");
  });

  test("stays told by its toast when such a section opens, whose copy is read first", async () => {
    setWindowWidth(WIDTHS.normal);
    const { wrapper, router } = await mountShellAt("/", undefined, await tripDatabase(server));
    report(wrapper, refusal("Taxi", { groupId: TRIP.id, groupTitle: TRIP.title }));
    await untilToastOf("warning");

    await router.push(`/groups/${TRIP.id}/stats`);
    await vi.waitFor(() => {
      expect(wrapper.get("h1").text()).toBe(TRIP.title);
    });

    expect(toastElements().map(({ dataset }) => dataset["state"])).toEqual(["open"]);
  });

  test("waits for room when more groups have one than the screen holds toasts", async () => {
    const { wrapper } = await mountOverview();
    const groups = ["Lisbon", "Porto", "Faro", "Braga", "Evora", "Sintra"];
    const titles = groups.map((group) => `Change not applied in “${group}”`);

    report(wrapper, ...groups.map((groupTitle) => refusal("Taxi", { groupId: groupTitle, groupTitle })));
    await untilTitlesAre(titles.slice(0, MAX_TOASTS));
    closeToast(toastElements()[0]);

    await untilTitlesAre(titles.slice(1));
  });

  test("is told again once there is room, after newer toasts took the place of its own", async () => {
    const { wrapper } = await mountOverview();
    const { showToast } = wrapper.vm.$.appContext.app.runWithContext(() => useToasts());
    const newer = ["First", "Second", "Third", "Fourth", "Fifth"];
    report(wrapper, refusal("Taxi"));
    await untilToastOf("warning");
    newer.forEach((title) => {
      showToast({ type: "info", title });
    });
    await untilTitlesAre(newer);

    closeToast(toastElements()[0]);

    await untilTitlesAre([...newer.slice(1), "Change not applied in “Italy trip”"]);
  });

  test("leaves the pages outside the application, and is told again when the user comes back", async () => {
    const { wrapper, router } = await mountOverview();
    report(wrapper, refusal("Taxi"));
    await untilToastOf("warning");

    await router.push("/no-such-page");
    await untilTextsAre([]);
    await router.push("/");

    await untilToastOf("warning");
  });
});

describe("changes lost with a group", () => {
  test("are told with the title that the group had, away from it", async () => {
    const database = await tripDatabase(server);
    await mountShellAt("/", undefined, database);
    await writeChange(database, TRIP.id, { type: "group.update", description: "In May" });
    server.use(http.post(`${TRIP_URL}/mutations`, () => errorResponse(410, "group_deleted")));

    comeBackToWindow();

    await untilTextsAre([
      ["Change lost", `1 change to “${TRIP.title}” was never sent: this group is no longer available.`],
    ]);
    expect(toastDurations()).toEqual([0]);
  });

  test("are counted", async () => {
    const { wrapper } = await mountOverview();

    report(wrapper, loss(2));

    await untilTextsAre([
      ["Changes lost", "2 changes to “Lisbon” were never sent: this group is no longer available."],
    ]);
  });
});
