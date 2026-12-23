import { useQuery } from "@pinia/colada";
import { listMembersQuery, type MemberProfile } from "@spendid/client";
import { computed, toValue, watch, type ComputedRef, type MaybeRefOrGetter } from "vue";
import type { LocalGroupView } from "../../sync/projection";

/** The member accounts of a group, by account, as far as the server last told. */
interface MemberProfiles {
  /** Each successful read gives new objects, even when nothing changed. */
  profiles: ComputedRef<ReadonlyMap<string, MemberProfile>>;
}

/**
 * Reads the display name and the photo of each member account of a group.
 *
 * Neither is in the local copy: a change of either writes nothing to the group log. They are read again each time the
 * participants show, when the window comes back, and when an account joins or leaves. Without the server, the last
 * ones read still show, or none, and the participants show without them.
 *
 * @param view - The group, whose memberships tell when to read the accounts again.
 * @param enabled - Whether the accounts show, and so are read.
 */
export function useMemberProfiles(
  view: MaybeRefOrGetter<LocalGroupView>,
  enabled: MaybeRefOrGetter<boolean> = true,
): MemberProfiles {
  const groupId = computed(() => toValue(view).group.id);
  const members = computed(() =>
    toValue(view)
      .memberships.map(({ userId }) => userId)
      .toSorted()
      .join(),
  );
  const { data, refetch } = useQuery(() => ({
    ...listMembersQuery({ path: { groupId: groupId.value } }),
    enabled: toValue(enabled),
    /* Each time the participants show, so that a changed name shows too. */
    staleTime: 0,
    /* The synchronization deals with a group that is gone, or that the account was removed from. */
    meta: { optionalOffline: true, explainedCodes: ["not_found", "group_deleted"] as const },
  }));

  /* The members are not in the key of the query: a read that fails would then lose the profiles read before. */
  watch([groupId, members], async ([id], [previousId]) => {
    /* The query reads another group by itself. */
    if (id === previousId && toValue(enabled)) {
      await refetch();
    }
  });

  return {
    profiles: computed(() => new Map((data.value ?? []).map((profile) => [profile.userId, profile]))),
  };
}
