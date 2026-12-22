import { useQuery } from "@pinia/colada";
import { listMembersQuery, type MemberProfile } from "@spendid/client";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import type { LocalGroupView } from "../../sync/projection";
import { useProfilePhotoStore } from "../../stores/profilePhoto";

/** The member accounts of a group, by account, as far as the server last told. */
interface MemberProfiles {
  profiles: ComputedRef<ReadonlyMap<string, MemberProfile>>;
}

/**
 * Reads the display name and the photo of each member account of a group.
 *
 * Neither is in the local copy: a change of either writes nothing to the group log. They are read again each time the
 * participants show, when the window comes back, and when an account joins or leaves. Without the server, the last
 * ones read still show, or none, and the participants show without them.
 *
 * @param view - The group, whose memberships tell which accounts to read.
 */
export function useMemberProfiles(view: MaybeRefOrGetter<LocalGroupView>): MemberProfiles {
  const photo = useProfilePhotoStore();
  const { data } = useQuery(() => {
    const { group, memberships } = toValue(view);
    const options = listMembersQuery({ path: { groupId: group.id } });
    const members = memberships.map(({ userId }) => userId).toSorted();

    return {
      ...options,
      /* An account that joins or leaves the group reads them again. */
      key: [...options.key, members.join()],
      /* The profiles read before stay until the new ones come. */
      placeholderData: (previous: MemberProfile[] | undefined) => previous,
      /* Each time the participants show, so that a changed name shows too. */
      staleTime: 0,
      meta: { optionalOffline: true },
    };
  });

  return {
    profiles: computed(
      () =>
        new Map(
          (data.value ?? []).map(({ avatarUrl, ...profile }) => [
            profile.userId,
            { ...profile, avatarUrl: avatarUrl === null ? null : photo.addressOf(avatarUrl) },
          ]),
        ),
    ),
  };
}
