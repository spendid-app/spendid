import { readonly, shallowRef, type Ref } from "vue";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { useApiErrorStore } from "../../stores/apiErrors";
import { readUnsent } from "../../sync/unsent";
import { useSession } from "./session";

/** What signs the account out, once the user knows what it loses. */
interface SignOut {
  /** Signs out at once, or asks first when changes would be lost; reports a failure to count them, and stays. */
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
  const errors = useApiErrorStore();
  const session = useSession();
  const asking = shallowRef(false);
  const lostCount = shallowRef(0);
  /** The account that the user asked to sign out: the page may go to another one before the answer. */
  let accountId: string | undefined;

  /** A browser that refuses to open the local copy holds no change, and must not keep the user signed in. */
  async function countLost(): Promise<number> {
    return (await database.tryOpen()) ? (await readUnsent(database, accountId)).length : 0;
  }

  async function request(): Promise<void> {
    ({ accountId } = database);

    try {
      lostCount.value = await countLost();
    } catch (error) {
      errors.report(error);

      return;
    }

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
