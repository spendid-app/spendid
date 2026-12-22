import { useQuery, type DataStateStatus } from "@pinia/colada";
import { getProfileQuery, type User } from "@spendid/client";
import { computed, type ComputedRef, type Ref } from "vue";
import { useProfilePhotoStore } from "../stores/profilePhoto";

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
  const photo = useProfilePhotoStore();

  const photoUrl = computed(() => {
    const url = data.value?.avatarUrl ?? undefined;

    return url === undefined || photo.revision === 0 ? url : `${url}?revision=${photo.revision}`;
  });

  return { profile: data, photoUrl, status, refetch };
}
