import type { User } from "@spendid/client";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { readAccount } from "../../queries/profile";
import { AccountChangedError } from "../../api/accountChange";
import { withSessionLock } from "../../api/sessionLock";

/** What checks which account the session of the browser, which every tab shares, belongs to. */
interface AccountConfirmation {
  /** Reads the account of the session, and forgets what any other one left in the browser. */
  readSessionAccount: () => Promise<User>;
  /**
   * Checks that the session still belongs to an account, after forgetting what any other one left.
   *
   * The caller holds the lock of the session, so that the answer holds until it releases it.
   *
   * @param accountId - The account that the page showed when the user acted, `undefined` when it showed none yet.
   * @throws {AccountChangedError} The session belongs to another account.
   */
  requireAccount: (accountId: string | undefined) => Promise<void>;
}

/** Gives the one way the application learns the account of the session and forgets the data of the others. */
export function useAccountConfirmation(): AccountConfirmation {
  const database = useLocalDatabase();

  /** Holding the lock of the session: an account read before it is given may no longer be that of the session. */
  async function confirmAccount(): Promise<User> {
    const account = await readAccount();
    await database.forgetOtherAccounts(account.id);
    database.showFirst(account.id);

    return account;
  }

  async function requireAccount(accountId: string | undefined): Promise<void> {
    const { id } = await confirmAccount();

    if (accountId !== undefined && id !== accountId) {
      throw new AccountChangedError();
    }
  }

  return {
    readSessionAccount: async () => await withSessionLock("shared", confirmAccount),
    requireAccount,
  };
}
