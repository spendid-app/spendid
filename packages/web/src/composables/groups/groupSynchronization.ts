import { useQueryCache, type DefineQueryOptions } from "@pinia/colada";
import { useI18n } from "vue-i18n";
import { isTemporary } from "../../api/errors";
import { GROUP_SYNC_KEY, GROUP_SYNC_STALE_MS } from "../../config/sync";
import { CHANGES_KEPT_TOAST_ID } from "../../config/toasts";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { invalidateGroupList } from "../../queries/groups";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { synchronizeGroup, type SyncOutcome } from "../../sync/synchronize";
import { readUnsent } from "../../sync/unsent";
import { useAccountConfirmation } from "../auth/accountConfirmation";
import { useToasts } from "../shell/toasts";

/**
 * Synchronizes a group for an account, and resolves whether its copy is current or the group is gone.
 *
 * The account is the one that the page showed when the user acted, `undefined` when it showed none yet.
 */
export type GroupSynchronizer = (groupId: string, accountId: string | undefined) => Promise<SyncOutcome>;

/**
 * Gives what synchronizes a group on the local database of the application.
 *
 * Every tab shares the session: another one may have signed in with another account since. Each request names the
 * account that asked, so the server refuses it then. The account of the session is read first only when the copy is not
 * known to be that of this account: the group has none yet, or none any more, or it is that of another account.
 */
export function useGroupSynchronizer(): GroupSynchronizer {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const { requireAccount } = useAccountConfirmation();

  return async function synchronize(groupId: string, accountId: string | undefined): Promise<SyncOutcome> {
    return await synchronizeGroup({
      database,
      groupId,
      accountId,
      report: notices.report,
      confirmAccount: async () => {
        const copy = await database.groups.get(groupId);

        if (copy === undefined || copy.group.userId !== accountId) {
          await requireAccount(accountId);
        }
      },
    });
  };
}

/** Key of the query that synchronizes a group. */
export function groupSyncKey(groupId: string): [string, string] {
  return [GROUP_SYNC_KEY, groupId];
}

/**
 * A synchronization could not send the changes of its group, which stay in the outbox for a later one.
 *
 * What synchronized the group told the user that they are kept: no other message does.
 */
export class ChangesKeptError extends Error {
  /** @param cause - Why the changes could not be sent. */
  constructor(cause: unknown) {
    super("The changes of the group could not be sent, and stay on this device.", { cause });
    this.name = "ChangesKeptError";
  }
}

/**
 * Gives the query that synchronizes a group, which the screen of the group shares with what sends every outbox.
 *
 * A failure reaches the error handler of every query, unless the server may take the changes of the group later: a toast
 * then says that they are kept. A group found gone is read again in the list of groups, which still holds it until then,
 * so that the sidebar and the overview drop it.
 */
export function useGroupSyncQuery(): (groupId: string) => DefineQueryOptions<SyncOutcome> {
  const database = useLocalDatabase();
  const synchronizeCopy = useGroupSynchronizer();
  const cache = useQueryCache();
  const { showToast } = useToasts();
  const { t } = useI18n();

  /** Says how many changes are kept after a failure, and resolves whether the group has some that may leave later. */
  async function tellKept(groupId: string, error: unknown): Promise<boolean> {
    if (!isTemporary(error)) {
      return false;
    }

    const unsent = await readUnsent(database, database.accountId);

    if (!unsent.some((entry) => entry.groupId === groupId)) {
      return false;
    }

    showToast({
      id: CHANGES_KEPT_TOAST_ID,
      type: "info",
      title: t("toasts.changesKept.title"),
      description: t("toasts.changesKept.description", unsent.length),
    });

    return true;
  }

  async function synchronize(groupId: string): Promise<SyncOutcome> {
    try {
      const outcome = await synchronizeCopy(groupId, database.accountId);

      if (outcome === "gone") {
        void invalidateGroupList(cache).catch(() => undefined);
      }

      return outcome;
    } catch (error) {
      throw (await tellKept(groupId, error)) ? new ChangesKeptError(error) : error;
    }
  }

  return (groupId) => ({
    key: groupSyncKey(groupId),
    query: async (): Promise<SyncOutcome> => await synchronize(groupId),
    staleTime: GROUP_SYNC_STALE_MS,
    /* A plain refresh joins the synchronization in flight, which may be failing for lack of a network. */
    refetchOnReconnect: "always",
    /* The server may be back without the browser having seen the network change. */
    refetchOnWindowFocus: "always",
  });
}
