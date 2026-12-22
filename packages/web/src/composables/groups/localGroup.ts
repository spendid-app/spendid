import { useQuery, useQueryCache, useQueryState, type UseQueryReturn } from "@pinia/colada";
import { liveQuery } from "dexie";
import { computed, shallowRef, toValue, watch, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { GROUP_SYNC_KEY, GROUP_SYNC_STALE_MS } from "../../config/sync";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import type { LocalChange } from "../../sync/mutations";
import { readGroupView, type LocalGroupView } from "../../sync/projection";
import { synchronizeGroup, type SyncOutcome } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";

/** Key of the query that synchronizes a group. */
export function groupSyncKey(groupId: string): [string, string] {
  return [GROUP_SYNC_KEY, groupId];
}

/**
 * Reads a group from its local copy, and follows every change of that copy.
 *
 * The screens read a group from here only, never from a request: what they show is the copy with the outbox replayed
 * on top, so a change of the user shows at once.
 *
 * @param groupId - The group.
 * @returns The group; `undefined` while the copy is read, `null` when the copy does not hold the group.
 */
export function useLocalGroup(groupId: MaybeRefOrGetter<string>): ComputedRef<LocalGroupView | null | undefined> {
  const database = useLocalDatabase();
  const errors = useApiErrorStore();
  const view = shallowRef<LocalGroupView | null | undefined>(undefined);

  watch(
    () => toValue(groupId),
    (id, _previous, onCleanup) => {
      view.value = undefined;
      const subscription = liveQuery(async () => await readGroupView(database, id)).subscribe({
        next: (next) => {
          view.value = next;
        },
        error: (error: unknown) => {
          errors.report(error);
        },
      });
      onCleanup(() => {
        subscription.unsubscribe();
      });
    },
    { immediate: true },
  );

  return computed(() => view.value);
}

/**
 * Synchronizes a group while a screen shows it: when it opens, when the window gets the focus again and after a write.
 *
 * A failure reaches the error handler of every query; the screens keep showing the local copy.
 *
 * @param groupId - The group.
 * @returns The query, whose data says whether the copy is current or the group is gone.
 */
export function useGroupSync(groupId: MaybeRefOrGetter<string>): UseQueryReturn<SyncOutcome> {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();

  return useQuery(() => {
    const id = toValue(groupId);

    return {
      key: groupSyncKey(id),
      query: async (): Promise<SyncOutcome> =>
        await synchronizeGroup({ database, groupId: id, report: notices.report }),
      staleTime: GROUP_SYNC_STALE_MS,
    };
  });
}

/** Whether the synchronization of a group is under way, for a screen that does not start it. */
export function useGroupSyncing(groupId: MaybeRefOrGetter<string>): ComputedRef<boolean> {
  const { asyncStatus } = useQueryState(() => groupSyncKey(toValue(groupId)));

  return computed(() => asyncStatus.value === "loading");
}

/** What writes into a group. */
interface GroupWrites {
  /**
   * Writes a change: the local copy shows it at once, then the synchronization of the group sends it.
   *
   * It resolves once the change is in the outbox, without waiting for the synchronization, which a slow network
   * holds up; that one reports its failures to the error handler of every query.
   *
   * @returns The identifier of its mutation.
   * @throws {SplitError | BalanceError | MoneyError} The expense breaks a rule of `core`; nothing is written.
   */
  write: (change: LocalChange) => Promise<string>;
}

/**
 * Writes into a group, through its outbox.
 *
 * @param groupId - The group, whose copy is loaded.
 */
export function useGroupWrites(groupId: MaybeRefOrGetter<string>): GroupWrites {
  const database = useLocalDatabase();
  const cache = useQueryCache();

  async function write(change: LocalChange): Promise<string> {
    const id = toValue(groupId);
    const mutationId = await writeChange(database, id, change);
    void cache.invalidateQueries({ key: groupSyncKey(id), exact: true }, "all").catch(() => undefined);

    return mutationId;
  }

  return { write };
}
