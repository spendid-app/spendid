import { useMutation } from "@pinia/colada";
import { deleteAccount } from "@spendid/client";
import type { ComputedRef } from "vue";
import { succeeded } from "../../lib/requests";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { ACCOUNT_DELETION_QUERY } from "../../router/names";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { synchronizeGroup } from "../../sync/synchronize";
import { useSession } from "../auth/session";

/** What asks for the deletion of the account. */
interface AccountDeletion {
  /**
   * Asks for the deletion, which ends every session of the account, then opens the sign-in page, which says so.
   *
   * The changes not sent yet are sent first, since the local copy goes with the session. A failure, theirs included,
   * is reported as any other, and the session goes on.
   */
  request: () => Promise<void>;
  pending: ComputedRef<boolean>;
}

/** Asks for the deletion of the signed-in account, which the server carries out after a delay. */
export function useAccountDeletion(): AccountDeletion {
  const errors = useApiErrorStore();
  const session = useSession();
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();

  async function sendUnsentChanges(): Promise<void> {
    const keys = await database.outbox.orderBy("groupId").uniqueKeys();
    const groupIds = keys.filter((key) => typeof key === "string");

    await Promise.all(
      groupIds.map(async (groupId) => await synchronizeGroup({ database, groupId, report: notices.report })),
    );
  }

  const { mutateAsync, isLoading } = useMutation({
    mutation: async (): Promise<void> => {
      await sendUnsentChanges();
      await deleteAccount({ throwOnError: true });
    },
    onSuccess: async (): Promise<void> => {
      await session.leave({ [ACCOUNT_DELETION_QUERY]: null });
    },
  });

  return {
    async request(): Promise<void> {
      errors.dismiss();
      await succeeded(mutateAsync());
    },
    pending: isLoading,
  };
}
