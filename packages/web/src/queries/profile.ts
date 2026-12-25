import { useQuery, type DataStateStatus, type QueryCache } from "@pinia/colada";
import { getProfile, getProfileQuery, getProfileQueryKey, type User } from "@spendid/client";
import { computed, type ComputedRef, type Ref } from "vue";

/** The profile of the signed-in account and the state of its read. */
interface ProfileState {
  profile: Ref<User | undefined>;
  /** Address of the photo, `undefined` without one: the initials then stand for it. */
  photoUrl: ComputedRef<string | undefined>;
  status: Ref<DataStateStatus>;
  refetch: () => Promise<unknown>;
}

/** Reads the profile of the signed-in account, which the account menu and the account settings share. */
export function useProfile(): ProfileState {
  const { data, status, refetch } = useQuery(() => getProfileQuery());
  const photoUrl = computed(() => data.value?.avatarUrl ?? undefined);

  return { profile: data, photoUrl, status, refetch };
}

/** Asks the server which account the session of the browser belongs to now, whatever the page last read. */
export async function readAccount(): Promise<User> {
  const { data } = await getProfile({ throwOnError: true });

  return data;
}

/** Shows an account in place of another one that the page read before; the profile of the same one stays as it is. */
export function showAccount(cache: QueryCache, account: User): void {
  if (cache.getQueryData<User>(getProfileQueryKey())?.id !== account.id) {
    cache.setQueryData(getProfileQueryKey(), account);
  }
}
