import { useQueryCache } from "@pinia/colada";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { readAccount, showAccount } from "../../queries/profile";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { synchronizeGroup, type SyncOutcome } from "../../sync/synchronize";

/** Synchronizes a group, and resolves whether its copy is current or the group is gone. */
export type GroupSynchronizer = (groupId: string) => Promise<SyncOutcome>;

/**
 * Gives what synchronizes a group on the local database of the application, for the account of the session.
 *
 * Every tab shares the session: another one may have signed in with another account since this page last asked. Each
 * synchronization therefore reads the account first, and forgets the groups of any other one before it sends anything.
 */
export function useGroupSynchronizer(): GroupSynchronizer {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const cache = useQueryCache();

  async function confirmAccount(): Promise<void> {
    const account = await readAccount();
    await database.forgetOtherAccounts(account.id);
    showAccount(cache, account);
  }

  return async function synchronize(groupId: string): Promise<SyncOutcome> {
    return await synchronizeGroup({ database, groupId, report: notices.report, confirmAccount });
  };
}
