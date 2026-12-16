import type { Group, Participant } from "@spendid/client";
import { flushPromises } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { defineComponent, h } from "vue";
import SyncNotices from "../components/group/SyncNotices.vue";
import { useGroupSync, useGroupWrites, useLocalGroup } from "../composables/localGroup";
import enUS from "../locales/en-US.json";
import { useSyncNoticeStore } from "../stores/syncNotices";
import type { LocalDatabase } from "../sync/database";
import { synchronizeGroup } from "../sync/synchronize";
import { writeChange } from "../sync/write";
import { API_URL, errorResponse, mountAppAt, useMockedApi } from "./support/api";
import { emptyLocalDatabase } from "./support/localDatabase";
import { mountShellAt, setWindowWidth, shellHandlers, untilGroupShown, useCleanBrowser, WIDTHS } from "./support/shell";
import { applied, batchOf, changesPage, conflict, participantChange, rejected, snapshotPage } from "./support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP: Group = {
  id: "01900000-0000-7000-8000-0000000000a2",
  title: "Porto",
  description: null,
  icon: null,
  currencyCode: "EUR",
  role: "member",
  archived: false,
  participantId: "01900000-0000-7000-8000-0000000000b2",
  invitationToken: "token",
  changeSeq: 2,
  rev: 1,
};

const ANN: Participant = {
  id: "01900000-0000-7000-8000-0000000000c4",
  name: "Ann",
  archived: false,
  linked: false,
  rev: 1,
};

const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const GROUP_PATH = `/groups/${GROUP.id}/expenses`;

function serveSnapshot(): void {
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 2, { participants: [ANN] }))),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(2))),
  );
}

async function loadedDatabase(): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  serveSnapshot();
  await synchronizeGroup({ database, groupId: GROUP.id, report: () => undefined });

  return database;
}

/** A page that lists the participants of the group from its local copy, and renames Ann on demand. */
const GroupProbe = defineComponent(function GroupProbe() {
  const view = useLocalGroup(GROUP.id);
  useGroupSync(GROUP.id);
  const { write } = useGroupWrites(GROUP.id);

  async function renameAnn(): Promise<void> {
    await write({ type: "participant.upsert", entityId: ANN.id, name: "Anna" });
  }

  return () =>
    h("div", [
      h(SyncNotices, { groupId: GROUP.id }),
      h("p", { "data-test": "names" }, view.value?.participants.map(({ name }) => name).join(", ") ?? "none"),
      h("button", { "data-test": "rename", onClick: renameAnn }, "rename"),
    ]);
});

describe("useLocalGroup", () => {
  test("loads the group into the local copy and shows it from there", async () => {
    serveSnapshot();
    const { wrapper } = await mountAppAt(GroupProbe);

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="names"]').text()).toBe("Ann");
    });
  });

  test("shows a write at once, then sends it", async () => {
    const database = await loadedDatabase();
    const sent = Promise.withResolvers<void>();
    server.use(
      http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
        const [mutation] = await batchOf(request);
        await sent.promise;

        return HttpResponse.json({ results: [applied(mutation?.mutationId ?? "", 2, 3)] });
      }),
    );
    const { wrapper } = await mountAppAt(GroupProbe, database);
    await flushPromises();

    await wrapper.get('[data-test="rename"]').trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="names"]').text()).toBe("Anna");
    });
    sent.resolve();
    await vi.waitFor(async () => {
      expect(await database.outbox.toArray()).toMatchObject([{ state: "acked" }]);
    });
  });

  test("shows a refused write, and the version of the server", async () => {
    const database = await loadedDatabase();
    server.use(
      http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
        const [mutation] = await batchOf(request);

        return HttpResponse.json({ results: [rejected(mutation?.mutationId ?? "", "name_taken")] });
      }),
    );
    const { wrapper } = await mountAppAt(GroupProbe, database);
    await flushPromises();

    await wrapper.get('[data-test="rename"]').trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.get('[role="alert"]').text()).toContain(enUS.errors.codes.nameTaken);
    });
    expect(wrapper.get('[role="alert"]').text()).toContain("Your change to the participant “Ann” was refused.");
    expect(wrapper.get('[data-test="names"]').text()).toBe("Ann");
  });

  test.each([
    [["Anna", "Annie"], "Your later change to it was dropped too."],
    [["Anna", "Annie", "Anne"], "Your 2 later changes to it were dropped too."],
  ])("says how many later writes left with a conflict (%s)", async (names, message) => {
    const database = await loadedDatabase();
    await names.reduce(async (previous, name) => {
      await previous;
      await writeChange(database, GROUP.id, { type: "participant.upsert", entityId: ANN.id, name });
    }, Promise.resolve());
    server.use(
      http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
        const [mutation] = await batchOf(request);

        return HttpResponse.json({
          results: [conflict(mutation?.mutationId ?? "", { ...ANN, name: "Hannah", rev: 2 })],
        });
      }),
    );

    const { wrapper } = await mountAppAt(GroupProbe, database);

    await vi.waitFor(() => {
      expect(wrapper.get('[role="alert"]').text()).toContain(message);
    });
  });

  test("synchronizes the group again when the window gets the focus back", async () => {
    const database = await loadedDatabase();
    const { wrapper } = await mountAppAt(GroupProbe, database);
    await flushPromises();
    server.use(
      http.get(`${GROUP_URL}/changes`, () =>
        HttpResponse.json(changesPage(3, [participantChange(3, { ...ANN, name: "Annie", rev: 2 })])),
      ),
    );

    document.dispatchEvent(new Event("visibilitychange"));

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="names"]').text()).toBe("Annie");
    });
  });
});

describe("group screens", () => {
  test("show the group from its local copy, without requesting it", async () => {
    const database = await loadedDatabase();
    let groupReads = 0;
    const caughtUp = Promise.withResolvers<void>();
    server.use(
      ...shellHandlers(),
      http.get(GROUP_URL, () => {
        groupReads += 1;

        return HttpResponse.json(GROUP);
      }),
      // The catch-up waits until the end of the test: the screen shows the copy meanwhile.
      http.get(`${GROUP_URL}/changes`, async () => {
        await caughtUp.promise;

        return HttpResponse.json(changesPage(2));
      }),
    );

    const { wrapper } = await mountShellAt(GROUP_PATH, undefined, database);
    await untilGroupShown(wrapper);

    expect(wrapper.get("h1").text()).toBe("Porto");
    expect(groupReads).toBe(0);
    caughtUp.resolve();
  });

  test.each(["phone", "normal", "large"] as const)(
    "show the notices at the top of the expenses, under the header (%s)",
    async (layout) => {
      setWindowWidth(WIDTHS[layout]);
      const database = await loadedDatabase();
      server.use(...shellHandlers());
      const { wrapper } = await mountShellAt(GROUP_PATH, undefined, database);
      await untilGroupShown(wrapper);

      useSyncNoticeStore(wrapper.vm.$pinia).report({ kind: "unsent", groupId: GROUP.id, count: 1 });
      await flushPromises();

      const notices = wrapper.get('[data-test="sync-notices"]').element;
      expect(wrapper.get("h1").element.compareDocumentPosition(notices)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    },
  );

  test.each(["phone", "normal"] as const)("keep the notices out of the other sections (%s)", async (layout) => {
    setWindowWidth(WIDTHS[layout]);
    const database = await loadedDatabase();
    server.use(...shellHandlers());
    const { wrapper } = await mountShellAt(`/groups/${GROUP.id}/balance`, undefined, database);
    await untilGroupShown(wrapper);

    useSyncNoticeStore(wrapper.vm.$pinia).report({ kind: "unsent", groupId: GROUP.id, count: 1 });
    await flushPromises();

    expect(wrapper.find('[data-test="sync-notices"]').exists()).toBe(false);
  });

  test("show that the group is gone, and that changes were lost", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "participant.upsert", entityId: ANN.id, name: "Anna" });
    server.use(
      ...shellHandlers(),
      http.post(`${GROUP_URL}/mutations`, () => errorResponse(410, "group_deleted")),
    );

    const { wrapper } = await mountShellAt(GROUP_PATH, undefined, database);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.sync.gone);
    });
    expect(wrapper.text()).toContain("1 change to this group was never sent.");
  });
});
