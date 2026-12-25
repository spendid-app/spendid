import { useQuery, useQueryCache, useQueryState, type UseQueryReturn } from "@pinia/colada";
import { liveQuery } from "dexie";
import { computed, shallowRef, toValue, watch, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { GROUP_SYNC_KEY, GROUP_SYNC_STALE_MS } from "../../config/sync";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { invalidateGroupList } from "../../queries/groups";
import { useApiErrorStore } from "../../stores/apiErrors";
import { AccountChangedError } from "../../sync/accountChange";
import type { LocalChange } from "../../sync/mutations";
import { readGroupView, type LocalGroupView } from "../../sync/projection";
import type { SyncOutcome } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";
import { useGroupSynchronizer } from "./groupSynchronization";

/** Key of the query that synchronizes a group. */
export function groupSyncKey(groupId: string): [string, string] {
  return [GROUP_SYNC_KEY, groupId];
}

/**
 * Reads a group from its local copy, and follows every change of that copy.
 *
 * The screens read a group from here only, never from a request: what they show is the copy with the outbox replayed
 * on top, so a change of the user shows at once. The copy that another account made in another tab does not show: the
 * page follows that account.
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
          if (next !== null) {
            /* Without a network, only the copy tells which account the page shows. */
            database.showFirst(next.group.userId);

            if (next.group.userId !== database.accountId) {
              errors.report(new AccountChangedError());

              return;
            }
          }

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
 * Synchronizes a group while a screen shows it.
 *
 * It does so when the screen opens, when the window gets the focus again, when the network comes back and after a write.
 *
 * A failure reaches the error handler of every query; the screens keep showing the local copy. A group found gone is
 * read again in the list of groups, which still holds it until then, so that the sidebar and the overview drop it.
 *
 * @param groupId - The group.
 * @returns The query, whose data says whether the copy is current or the group is gone.
 */
export function useGroupSync(groupId: MaybeRefOrGetter<string>): UseQueryReturn<SyncOutcome> {
  const database = useLocalDatabase();
  const synchronizeCopy = useGroupSynchronizer();
  const cache = useQueryCache();

  async function synchronize(id: string): Promise<SyncOutcome> {
    const outcome = await synchronizeCopy(id, database.accountId);

    if (outcome === "gone") {
      void invalidateGroupList(cache).catch(() => undefined);
    }

    return outcome;
  }

  return useQuery(() => {
    const id = toValue(groupId);

    return {
      key: groupSyncKey(id),
      query: async (): Promise<SyncOutcome> => await synchronize(id),
      staleTime: GROUP_SYNC_STALE_MS,
      /* A plain refresh joins the synchronization in flight, which may be failing for lack of a network. */
      refetchOnReconnect: "always",
      /* The server may be back without the browser having seen the network change. */
      refetchOnWindowFocus: "always",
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
   * @throws {AccountChangedError} The copy belongs to another account than the one the page shows; nothing is written.
   */
  write: (change: LocalChange) => Promise<string>;
  /** Writes a change as `write` does, but reports a failure as any other; resolves whether it was written. */
  attempt: (change: LocalChange) => Promise<boolean>;
}

/**
 * Writes into a group, through its outbox.
 *
 * @param groupId - The group, whose copy is loaded.
 */
export function useGroupWrites(groupId: MaybeRefOrGetter<string>): GroupWrites {
  const database = useLocalDatabase();
  const cache = useQueryCache();
  const errors = useApiErrorStore();

  /** Sends a change; the list of groups, which shows the settings of each, is read again once they changed. */
  async function synchronizeAfter(change: LocalChange, id: string): Promise<void> {
    await cache.invalidateQueries({ key: groupSyncKey(id), exact: true }, "all");

    if (change.type === "group.update") {
      await invalidateGroupList(cache);
    }
  }

  async function write(change: LocalChange): Promise<string> {
    const id = toValue(groupId);
    const mutationId = await writeChange(database, id, change);
    void synchronizeAfter(change, id).catch(() => undefined);

    return mutationId;
  }

  async function attempt(change: LocalChange): Promise<boolean> {
    try {
      await write(change);

      return true;
    } catch (error) {
      errors.report(error);

      return false;
    }
  }

  return { write, attempt };
}
