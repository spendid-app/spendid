import { watch } from "vue";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { useProfile } from "../../queries/profile";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useKnownAccountStore } from "../../stores/knownAccount";
import { useSession } from "./session";

/**
 * Keeps the page on the account of the session, which another tab may change by signing in.
 *
 * What starts the check is an action given up because the account changed, or a profile that is not that of the page.
 * That profile may come from the cache: the session itself then tells the account, and what to forget.
 */
export function useAccountFollowing(): void {
  const { profile } = useProfile();
  const database = useLocalDatabase();
  const errors = useApiErrorStore();
  const knownAccount = useKnownAccountStore();
  const session = useSession();

  watch(() => errors.accountChanges, session.follow);
  watch(
    () => profile.value?.id,
    async (accountId) => {
      if (accountId === undefined) {
        return;
      }

      knownAccount.remember();

      if (accountId !== database.accountId) {
        database.showFirst(accountId);
        await session.follow();
      }
    },
    { immediate: true },
  );
}
