import { useLocalDatabase } from "../../plugins/localDatabase";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { synchronizeGroup, type SyncOutcome } from "../../sync/synchronize";
import { useAccountConfirmation } from "../auth/accountConfirmation";

/** Synchronizes a group, and resolves whether its copy is current or the group is gone. */
export type GroupSynchronizer = (groupId: string) => Promise<SyncOutcome>;

/**
 * Gives what synchronizes a group on the local database of the application, for the account that the page shows.
 *
 * Every tab shares the session: another one may have signed in with another account since this page last asked. Each
 * synchronization therefore reads the account first, and fails without sending anything when it is another one.
 */
export function useGroupSynchronizer(): GroupSynchronizer {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const { requireAccount } = useAccountConfirmation();

  return async function synchronize(groupId: string): Promise<SyncOutcome> {
    const { accountId } = database;

    return await synchronizeGroup({
      database,
      groupId,
      report: notices.report,
      confirmAccount: async () => {
        await requireAccount(accountId);
      },
    });
  };
}
