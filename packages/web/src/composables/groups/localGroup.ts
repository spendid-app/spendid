import { useQuery, useQueryCache, useQueryState, type UseQueryReturn } from "@pinia/colada";
import { liveQuery } from "dexie";
import { computed, shallowRef, toValue, watch, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { invalidateGroupList } from "../../queries/groups";
import { useApiErrorStore } from "../../stores/apiErrors";
import { AccountChangedError } from "../../sync/accountChange";
import type { LocalChange } from "../../sync/mutations";
import { readGroupView, type LocalGroupView } from "../../sync/projection";
import type { SyncOutcome } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";
import { groupSyncKey, useGroupSyncQuery } from "./groupSynchronization";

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
 * The screens keep showing the local copy when it fails.
 *
 * @param groupId - The group.
 * @returns The query, whose data says whether the copy is current or the group is gone.
 */
export function useGroupSync(groupId: MaybeRefOrGetter<string>): UseQueryReturn<SyncOutcome> {
  const syncQueryOf = useGroupSyncQuery();

  return useQuery(() => syncQueryOf(toValue(groupId)));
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
   * holds up; that one tells its failures itself.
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

  /** Sends a change; the list of groups, which shows the settings of each, is read again once the server has them. */
  async function synchronizeAfter(change: LocalChange, id: string): Promise<void> {
    const query = { key: groupSyncKey(id), exact: true } as const;
    await cache.invalidateQueries(query, "all");
    const isSent = cache.getEntries({ ...query, status: "success" }).length > 0;

    if (change.type === "group.update" && isSent) {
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
