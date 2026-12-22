import { useMutation } from "@pinia/colada";
import { deleteAccountMutation } from "@spendid/client";
import type { ComputedRef } from "vue";
import { succeeded } from "../../lib/requests";
import { ACCOUNT_DELETION_QUERY } from "../../router/names";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useSession } from "../auth/session";

/** What asks for the deletion of the account. */
interface AccountDeletion {
  /**
   * Asks for the deletion, which ends every session of the account, then opens the sign-in page, which says so.
   *
   * A failure is reported as any other, and the session goes on.
   */
  request: () => Promise<void>;
  pending: ComputedRef<boolean>;
}

/** Asks for the deletion of the signed-in account, which the server carries out after a delay. */
export function useAccountDeletion(): AccountDeletion {
  const errors = useApiErrorStore();
  const session = useSession();
  const { mutateAsync, isLoading } = useMutation({
    ...deleteAccountMutation(),
    onSuccess: async (): Promise<void> => {
      await session.leave({ [ACCOUNT_DELETION_QUERY]: null });
    },
  });

  return {
    async request(): Promise<void> {
      errors.dismiss();
      await succeeded(mutateAsync({}));
    },
    pending: isLoading,
  };
}
