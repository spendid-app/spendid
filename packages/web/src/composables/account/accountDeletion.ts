import { useMutation } from "@pinia/colada";
import { deleteAccount } from "@spendid/client";
import type { ComputedRef } from "vue";
import { succeeded } from "../../lib/requests";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { ACCOUNT_DELETION_QUERY } from "../../router/names";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useAccountConfirmation } from "../auth/accountConfirmation";
import { useSession } from "../auth/session";
import { useGroupSynchronizer } from "../groups/groupSynchronization";

/** What asks for the deletion of the account. */
interface AccountDeletion {
  /**
   * Asks for the deletion, which ends every session of the account, then opens the sign-in page, which says so.
   *
   * The changes not sent yet are sent first, since the local copy goes with the session. A failure, theirs included,
   * is reported as any other, and the session goes on. Nothing is asked for when the session belongs to another account
   * than the one the page shows.
   */
  request: () => Promise<void>;
  pending: ComputedRef<boolean>;
}

/** Asks for the deletion of the signed-in account, which the server carries out after a delay. */
export function useAccountDeletion(): AccountDeletion {
  const errors = useApiErrorStore();
  const session = useSession();
  const database = useLocalDatabase();
  const synchronize = useGroupSynchronizer();
  const { requestAs } = useAccountConfirmation();

  async function sendUnsentChanges(): Promise<void> {
    const keys = await database.outbox.orderBy("groupId").uniqueKeys();
    const groupIds = keys.filter((key) => typeof key === "string");

    await Promise.all(groupIds.map(async (groupId) => await synchronize(groupId)));
  }

  const { mutateAsync, isLoading } = useMutation({
    mutation: async (): Promise<void> => {
      const { accountId } = database;
      await sendUnsentChanges();
      await requestAs(accountId, async () => await deleteAccount({ throwOnError: true }));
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
