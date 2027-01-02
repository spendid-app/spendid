import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { COPY_VERSION } from "../../config/sync";
import type { LocalDatabase } from "../../sync/database";
import { writeChange } from "../../sync/write";
import { API_URL, useMockedApi } from "../support/api";
import { comeBackToWindow, goOffline } from "../support/browser";
import { ITALY, mountShellAt, untilGroupShown, useCleanBrowser } from "../support/shell";
import { applied, batchOf } from "../support/sync";
import { TRIP, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const GROUP_IDS = [ITALY.id, TRIP.id];

/** The local copies of two groups of the account. */
async function twoGroups(): Promise<LocalDatabase> {
  const database = await tripDatabase(server);
  await database.groups.put({
    id: ITALY.id,
    group: { ...ITALY, userId: TRIP.userId },
    lastSeq: 0,
    lastEntryId: null,
    copyVersion: COPY_VERSION,
  });

  return database;
}

async function renameGroups(database: LocalDatabase): Promise<void> {
  await Promise.all(
    GROUP_IDS.map(async (groupId) => await writeChange(database, groupId, { type: "group.update", title: "Renamed" })),
  );
}

/** Takes every change, and records the group of each batch and the reads of the list of groups, in order. */
function serveChanges(): string[] {
  const requests: string[] = [];
  server.use(
    http.post(`${API_URL}/groups/:groupId/mutations`, async ({ params, request }) => {
      requests.push(String(params["groupId"]));

      return HttpResponse.json({
        results: (await batchOf(request)).map(({ mutationId }) => applied(mutationId, 2, 1)),
      });
    }),
    http.get(`${API_URL}/groups`, () => {
      requests.push("list");
    }),
  );

  return requests;
}

function batchesOf(requests: readonly string[]): string[] {
  return requests.filter((request) => request !== "list").toSorted();
}

describe("the changes that wait in several groups", () => {
  test("leave when the application opens on another screen, and the list of groups is read after them", async () => {
    const database = await twoGroups();
    await renameGroups(database);
    const requests = serveChanges();

    await mountShellAt("/account", undefined, database);

    await vi.waitFor(() => {
      expect(batchesOf(requests)).toEqual(GROUP_IDS);
      expect(requests.at(-1)).toBe("list");
    });
  });

  test("leave when the network comes back, without opening the groups", async () => {
    const database = await twoGroups();
    await mountShellAt("/", undefined, database);
    const requests = serveChanges();
    const comeBackOnline = await goOffline();
    await renameGroups(database);

    await comeBackOnline();

    await vi.waitFor(() => {
      expect(batchesOf(requests)).toEqual(GROUP_IDS);
    });
  });

  test("leave when the window shows again, once each beside the group on the screen", async () => {
    const database = await twoGroups();
    const { wrapper } = await mountShellAt(`/groups/${TRIP.id}/expenses`, undefined, database);
    await untilGroupShown(wrapper);
    const requests = serveChanges();
    await renameGroups(database);

    comeBackToWindow();

    await vi.waitFor(async () => {
      expect(await database.outbox.filter(({ state }) => state !== "acked").count()).toBe(0);
    });
    expect(batchesOf(requests)).toEqual(GROUP_IDS);
  });
});
