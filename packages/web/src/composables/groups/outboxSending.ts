import { useQueryCache } from "@pinia/colada";
import { useEventListener } from "@vueuse/core";
import { watch } from "vue";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { invalidateGroupList } from "../../queries/groups";
import { useProfile } from "../../queries/profile";
import { readGroupsToSend } from "../../sync/unsent";
import { groupSyncKey, useGroupSyncQuery } from "./groupSynchronization";

/**
 * Sends the changes that wait in the outbox of every group, whatever the page shows.
 *
 * It does so once the application knows its account, when the network comes back and when the window shows again, as the
 * server may be back without the browser having seen the network change. The group on the screen is left out: its screen
 * synchronizes it at the same times.
 */
export function useOutboxSending(): void {
  const database = useLocalDatabase();
  const cache = useQueryCache();
  const syncQueryOf = useGroupSyncQuery();
  const { profile } = useProfile();

  /** Whether a screen synchronizes the group, even one that still waits for its local copy to be read. */
  function isOnScreen(groupId: string): boolean {
    return cache.getEntries({ key: groupSyncKey(groupId), exact: true }).some(({ deps }) => deps.size > 0);
  }

  async function readWaitingGroups(): Promise<string[]> {
    try {
      return (await readGroupsToSend(database, database.accountId)).filter((groupId) => !isOnScreen(groupId));
    } catch {
      /* A browser that refuses to open the local copy has nothing to send; the page of a group says so. */
      return [];
    }
  }

  async function sendAll(): Promise<void> {
    const groupIds = await readWaitingGroups();
    const sent = await Promise.allSettled(
      groupIds.map(async (groupId) => await cache.fetch(cache.ensure(syncQueryOf(groupId)))),
    );

    /* The balances and the last activity of the list change with what was sent. */
    if (sent.some(({ status }) => status === "fulfilled")) {
      await invalidateGroupList(cache);
    }
  }

  watch(
    () => profile.value?.id,
    async (accountId) => {
      if (accountId !== undefined) {
        await sendAll();
      }
    },
    { immediate: true },
  );
  useEventListener(window, "online", () => {
    void sendAll();
  });
  useEventListener(document, "visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void sendAll();
    }
  });
}
