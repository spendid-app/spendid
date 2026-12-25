import { readonly, shallowRef, type Ref } from "vue";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { readUnsent } from "../../sync/unsent";
import { useSession } from "./session";

/** What signs the account out, once the user knows what it loses. */
interface SignOut {
  /** Signs out at once, or asks first when changes would be lost. */
  request: () => Promise<void>;
  /** Whether the user is asked to confirm. */
  asking: Readonly<Ref<boolean>>;
  /** How many changes signing out loses, as counted when the user asked for it. */
  lostCount: Readonly<Ref<number>>;
  confirm: () => Promise<void>;
  cancel: () => void;
}

/** Signs the account of the page out, and asks first when the server has not received all of its changes. */
export function useSignOut(): SignOut {
  const database = useLocalDatabase();
  const session = useSession();
  const asking = shallowRef(false);
  const lostCount = shallowRef(0);
  /** The account that the user asked to sign out: the page may go to another one before the answer. */
  let accountId: string | undefined;

  async function countLost(): Promise<number> {
    try {
      return (await readUnsent(database, accountId)).length;
    } catch {
      /* A browser that refuses to open the local copy must not keep the user signed in. */
      return 0;
    }
  }

  async function request(): Promise<void> {
    ({ accountId } = database);
    lostCount.value = await countLost();

    if (lostCount.value === 0) {
      await session.end(accountId);

      return;
    }

    asking.value = true;
  }

  function cancel(): void {
    asking.value = false;
  }

  async function confirm(): Promise<void> {
    asking.value = false;
    await session.end(accountId);
  }

  return { request, asking: readonly(asking), lostCount: readonly(lostCount), confirm, cancel };
}
