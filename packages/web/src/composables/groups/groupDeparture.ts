import { useMutation, useQueryCache } from "@pinia/colada";
import { deleteGroup, leaveGroup } from "@spendid/client";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useRouter } from "vue-router";
import { succeeded } from "../../lib/requests";
import { invalidateGroupList } from "../../queries/groups";
import { ROUTE_NAMES } from "../../router/names";
import { isGroupGone } from "../../sync/remote";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { useAccountConfirmation } from "../auth/accountConfirmation";
import { useGroupSynchronizer } from "./groupSynchronization";
import { groupSyncKey } from "./localGroup";

/** What makes a group disappear for the user, online: each one resolves whether the server took it. */
interface GroupDeparture {
  /** Leaves the group, whose participant stays. The changes not sent yet are sent first, or the user stays. */
  leave: () => Promise<boolean>;
  /** Deletes the group for every member. */
  remove: () => Promise<boolean>;
  /** Whether one of these requests is under way. */
  pending: ComputedRef<boolean>;
}

/** Waits for a request that makes the group disappear; it also succeeds when the group was gone already. */
async function succeedIfGone(request: Promise<unknown>): Promise<void> {
  try {
    await request;
  } catch (error) {
    if (!isGroupGone(error)) {
      throw error;
    }
  }
}

/**
 * Leaves or deletes a group, then opens the overview.
 *
 * A group that is gone already, such as one deleted on another device, counts as left or deleted: it is forgotten the
 * same way, so that the list of groups drops it.
 *
 * The next synchronization finds the group gone and removes its local copy. It starts once the overview shows, so
 * that the page of the group does not first say that the group is gone.
 *
 * @param groupId - The group.
 */
export function useGroupDeparture(groupId: MaybeRefOrGetter<string>): GroupDeparture {
  const database = useLocalDatabase();
  const synchronize = useGroupSynchronizer();
  const { requestAs } = useAccountConfirmation();
  const cache = useQueryCache();
  const router = useRouter();

  async function forget(_answer: unknown, id: string): Promise<void> {
    /* The user may have opened another page while the server answered. */
    if (router.currentRoute.value.params["groupId"] === id) {
      await router.replace({ name: ROUTE_NAMES.home });
    }

    await Promise.allSettled([
      invalidateGroupList(cache),
      cache.invalidateQueries({ key: groupSyncKey(id), exact: true }, "all"),
    ]);
  }

  const departure = useMutation({
    mutation: async (id: string): Promise<void> => {
      const { accountId } = database;
      const outcome = await synchronize(id);

      if (outcome === "current") {
        await succeedIfGone(
          requestAs(accountId, async () => await leaveGroup({ path: { groupId: id }, throwOnError: true })),
        );
      }
    },
    onSuccess: forget,
  });
  const deletion = useMutation({
    mutation: async (id: string): Promise<void> => {
      await succeedIfGone(deleteGroup({ path: { groupId: id }, throwOnError: true }));
    },
    onSuccess: forget,
  });

  return {
    async leave(): Promise<boolean> {
      return await succeeded(departure.mutateAsync(toValue(groupId)));
    },
    async remove(): Promise<boolean> {
      return await succeeded(deletion.mutateAsync(toValue(groupId)));
    },
    pending: computed(() => departure.isLoading.value || deletion.isLoading.value),
  };
}
