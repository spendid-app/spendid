import { useLocalDatabase } from "../../plugins/localDatabase";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { synchronizeGroup, type SyncOutcome } from "../../sync/synchronize";
import { useAccountConfirmation } from "../auth/accountConfirmation";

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
