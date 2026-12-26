import { useMutation, useQueryCache } from "@pinia/colada";
import { createGroupMutation, type Group, type GroupCreate } from "@spendid/client";
import { v7 as uuidv7 } from "uuid";
import type { Ref } from "vue";
import { useRouter } from "vue-router";
import type { GroupCreationValues } from "../../domain/group/schemas";
import { invalidateGroupList } from "../../queries/groups";
import { ROUTE_NAMES } from "../../router/names";
import { pageLoaded } from "../../router/pages";

/** Creates a group from the values of its form. */
interface GroupCreation {
  /**
   * Creates the group with its participants, then opens it, unless the form was dismissed meanwhile.
   *
   * A failure reaches the error handler of every mutation, and the form stays. Sending the same values again creates no
   * second group, nor does it when the page of the group could not be loaded; other values make another creation.
   */
  create: (values: GroupCreationValues) => void;
  /** Tells that the form was closed: a creation under way goes on, without opening its group. */
  dismiss: () => void;
  /** Whether a creation is under way, to show the button as loading and ignore a second submission. */
  pending: Readonly<Ref<boolean>>;
}

/** A creation that has not succeeded yet, as far as this page knows, or whose group could not be opened. */
interface UnansweredCreation {
  readonly groupId: string;
  /** The values it was sent with, as JSON, which the values of a retry are compared with. */
  readonly sentValues: string;
}

function creationOf(groupId: string, { meId, ...group }: GroupCreationValues): GroupCreate {
  return { id: groupId, ...group, ...(meId === null ? { withoutParticipant: true } : { participantId: meId }) };
}

/**
 * Creates groups, each in one request that holds its participants.
 *
 * The answer to a creation may be lost after the server wrote the group. The server answers a creation sent again under
 * the same identifier with the group as it stands, so the identifier is kept for the same values only: changed ones
 * would be ignored. The local copy of the group is loaded once the group opens, as that of any other.
 */
export function useGroupCreation(): GroupCreation {
  const cache = useQueryCache();
  const router = useRouter();
  let unanswered: UnansweredCreation | undefined;
  let dismissed = false;

  /** The identifier of the group to create: that of the last failed creation when it had the same values. */
  function groupIdFor(values: GroupCreationValues): string {
    const sentValues = JSON.stringify(values);

    if (unanswered?.sentValues !== sentValues) {
      unanswered = { groupId: uuidv7(), sentValues };
    }

    return unanswered.groupId;
  }

  const { mutate, isLoading } = useMutation({
    ...createGroupMutation(),
    onSettled: async (): Promise<void> => {
      await invalidateGroupList(cache);
    },
    onSuccess: async ({ id }: Group): Promise<void> => {
      /* The group takes the place of its form, so that Back does not open an empty one. */
      const opened =
        dismissed || (await pageLoaded(router.replace({ name: ROUTE_NAMES.groupExpenses, params: { groupId: id } })));

      /* The form that stays may be sent again, for the same group. */
      if (opened) {
        unanswered = undefined;
      }
    },
  });

  function create(values: GroupCreationValues): void {
    if (isLoading.value) {
      return;
    }

    dismissed = false;
    mutate({ body: creationOf(groupIdFor(values), values) });
  }

  function dismiss(): void {
    dismissed = true;
  }

  return { create, dismiss, pending: isLoading };
}
