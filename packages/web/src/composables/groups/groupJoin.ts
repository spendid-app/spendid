import { useMutation, useQuery, useQueryCache } from "@pinia/colada";
import {
  joinGroupMutation,
  previewInvitationQuery,
  previewInvitationQueryKey,
  type InvitationJoin,
  type InvitationPreview,
} from "@spendid/client";
import { computed, toValue, watch, type ComputedRef, type MaybeRefOrGetter, type Ref } from "vue";
import { useRouter } from "vue-router";
import { ApiError } from "../../api/errors";
import { invalidateGroupList, useGroupList } from "../../queries/groups";
import { groupSectionLocation } from "../../router/names";
import { useApiErrorStore } from "../../stores/apiErrors";
import { groupSyncKey } from "./localGroup";

/** What the page of an invitation shows. */
type JoinStatus = "loading" | "invalid" | "failed" | "ready";

/** An invitation, and how the user joins its group. */
interface GroupJoin {
  status: ComputedRef<JoinStatus>;
  /** The group and its free participants, once read. */
  preview: Ref<InvitationPreview | undefined>;
  /** Reads the invitation again, after a failure. */
  retry: () => Promise<unknown>;
  /** Joins the group, then opens it; a failure is reported, and the invitation read again. */
  join: (choice: InvitationJoin) => void;
  /** Whether a request to join is under way, until the invitation is read again when it failed. */
  pending: Readonly<Ref<boolean>>;
}

/** Whether the server knows no such link: it was mistyped, or revoked by a new one. */
function isInvalidLink(error: unknown): boolean {
  return error instanceof ApiError && error.failure.kind === "rejected" && error.failure.code === "not_found";
}

/**
 * Reads an invitation and joins its group.
 *
 * A member of the group goes straight to it: the list of groups tells, as each group carries its invitation token.
 *
 * @param token - The token of the invitation link.
 */
export function useGroupJoin(token: MaybeRefOrGetter<string>): GroupJoin {
  const router = useRouter();
  const cache = useQueryCache();
  const errors = useApiErrorStore();
  const { groups, status: groupsStatus } = useGroupList();
  const { data, error, refetch } = useQuery(() => ({
    ...previewInvitationQuery({ path: { token: toValue(token) } }),
    meta: { explainedCodes: ["not_found"] as const },
  }));

  const joinedGroup = computed(() => groups.value?.find(({ invitationToken }) => invitationToken === toValue(token)));

  const status = computed<JoinStatus>(() => {
    if (joinedGroup.value !== undefined || groupsStatus.value === "pending") {
      return "loading";
    }

    if (isInvalidLink(error.value)) {
      return "invalid";
    }

    if (data.value !== undefined) {
      return "ready";
    }

    return error.value === null ? "loading" : "failed";
  });

  /** Opens a group in place of its invitation, so that Back does not return to it. */
  async function open(groupId: string): Promise<void> {
    await router.replace(groupSectionLocation(groupId, "expenses"));
  }

  watch(
    () => joinedGroup.value?.id,
    async (groupId) => {
      if (groupId !== undefined) {
        await open(groupId);
      }
    },
    { immediate: true },
  );

  const { mutate, isLoading } = useMutation({
    ...joinGroupMutation(),
    onSuccess: async ({ id }): Promise<void> => {
      /* An account that comes back to a group it left would find it gone, as its last synchronization said. */
      for (const entry of cache.getEntries({ key: groupSyncKey(id), exact: true })) {
        cache.remove(entry);
      }

      await open(id);
    },
    onSettled: async (_group, _error, { path }): Promise<void> => {
      await Promise.allSettled([
        invalidateGroupList(cache),
        cache.invalidateQueries({ key: previewInvitationQueryKey({ path }), exact: true }),
      ]);
    },
  });

  function join(choice: InvitationJoin): void {
    if (!isLoading.value) {
      errors.dismiss();
      mutate({ path: { token: toValue(token) }, body: choice });
    }
  }

  return { status, preview: data, retry: refetch, join, pending: isLoading };
}
