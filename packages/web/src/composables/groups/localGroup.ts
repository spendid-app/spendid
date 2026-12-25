import { useQuery, useQueryCache, useQueryState, type UseQueryReturn } from "@pinia/colada";
import { liveQuery, type Subscription } from "dexie";
import { computed, readonly, shallowRef, toValue, watch, type ComputedRef, type MaybeRefOrGetter, type Ref } from "vue";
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
 * Where the reading of the local copy of a group stands.
 *
 * `refused` when the browser does not open the copy, `failed` when it does but the group cannot be read from it.
 */
type CopyStatus = "reading" | "read" | "refused" | "failed";

/** A group as its local copy gives it. */
interface LocalGroupReading {
  /** The group; `undefined` while the copy is read or cannot be, `null` when the copy does not hold the group. */
  view: ComputedRef<LocalGroupView | null | undefined>;
  status: Readonly<Ref<CopyStatus>>;
  /** Opens the local database again and reads the group from it, after a failure. */
  readAgain: () => void;
}

/**
 * Reads a group from its local copy, and follows every change of that copy.
 *
 * The screens read a group from here only, never from a request: what they show is the copy with the outbox replayed
 * on top, so a change of the user shows at once. The copy that another account made in another tab does not show: the
 * page follows that account.
 *
 * A browser may refuse to open the local database: the screen then says so in place of the group.
 *
 * @param groupId - The group.
 */
export function useLocalGroup(groupId: MaybeRefOrGetter<string>): LocalGroupReading {
  const database = useLocalDatabase();
  const errors = useApiErrorStore();
  const view = shallowRef<LocalGroupView | null | undefined>(undefined);
  const status = shallowRef<CopyStatus>("reading");
  const attempts = shallowRef(0);

  function show(next: LocalGroupView | null): void {
    status.value = "read";

    if (next !== null) {
      /* Without a network, only the copy tells which account the page shows. */
      database.showFirst(next.group.userId);

      if (next.group.userId !== database.accountId) {
        errors.report(new AccountChangedError());

        return;
      }
    }

    view.value = next;
  }

  /** A group that shows already stays on the screen. */
  function reportFailure(error: unknown): void {
    errors.report(error);

    if (view.value === undefined || view.value === null) {
      status.value = "failed";
    }
  }

  watch(
    [(): string => toValue(groupId), attempts],
    async ([id], _previous, onCleanup) => {
      let isCurrent = true;
      let subscription: Subscription | undefined;
      onCleanup(() => {
        isCurrent = false;
        subscription?.unsubscribe();
      });
      view.value = undefined;
      status.value = "reading";

      const isOpen = await database.tryOpen();

      if (!isCurrent) {
        return;
      }

      if (!isOpen) {
        status.value = "refused";

        return;
      }

      subscription = liveQuery(async () => await readGroupView(database, id)).subscribe({
        next: show,
        error: reportFailure,
      });
    },
    { immediate: true },
  );

  return {
    view: computed(() => view.value),
    status: readonly(status),
    readAgain(): void {
      attempts.value += 1;
    },
  };
}

/**
 * Synchronizes a group while a screen shows it.
 *
 * It does so when the screen opens, when the window gets the focus again, when the network comes back and after a write.
 * The screens keep showing the local copy when it fails.
 *
 * @param groupId - The group.
 * @param isCopyRead - Whether the local copy was read, which nothing can be synchronized with until then.
 * @returns The query, whose data says whether the copy is current or the group is gone.
 */
export function useGroupSync(
  groupId: MaybeRefOrGetter<string>,
  isCopyRead: MaybeRefOrGetter<boolean>,
): UseQueryReturn<SyncOutcome> {
  const syncQueryOf = useGroupSyncQuery();

  return useQuery(() => ({ ...syncQueryOf(toValue(groupId)), enabled: toValue(isCopyRead) }));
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
