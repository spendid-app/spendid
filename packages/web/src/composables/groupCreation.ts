import { useMutation, useQueryCache } from "@pinia/colada";
import { createGroup } from "@spendid/client";
import type { Ref } from "vue";
import { useRouter } from "vue-router";
import type { GroupCreationValues } from "../components/group/schemas";
import { useLocalDatabase } from "../plugins/localDatabase";
import { invalidateGroupList } from "../queries/groups";
import { ROUTE_NAMES } from "../router/names";
import { useSyncNoticeStore } from "../stores/syncNotices";
import type { LocalChange } from "../sync/mutations";
import { synchronizeGroup } from "../sync/synchronize";
import { writeCreations, writeParticipantName } from "../sync/write";

/** Creates a group from the values of its form. */
interface GroupCreation {
  /**
   * Creates the group, then opens it. A failure reaches the error handler of every mutation, and the form stays.
   *
   * Sending the same values again, after a failure, creates neither a second group nor a second participant.
   */
  create: (values: GroupCreationValues) => void;
  /** Whether a creation is under way, to show the button as loading and ignore a second submission. */
  pending: Readonly<Ref<boolean>>;
}

function participantCreations(values: GroupCreationValues): LocalChange[] {
  return values.participants
    .filter(({ id }) => id !== values.meId)
    .map(({ id, name }): LocalChange => ({ type: "participant.upsert", entityId: id, name }));
}

/**
 * Creates groups: the server creates the group and the participant of its creator, the outbox the other participants.
 *
 * The server names the participant of the creator after their account. It then takes the name of the participant that
 * the form marks as the creator, through the outbox too.
 *
 * The group is created online, under the identifier of the form, which the server answers again when a creation is
 * sent twice. Its local copy is then loaded, and the other participants are written there, through its outbox, as any
 * later change of the group: the synchronization of the group sends them once it opens. A participant that the copy or
 * the outbox already holds is not written again.
 */
export function useGroupCreation(): GroupCreation {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const cache = useQueryCache();
  const router = useRouter();

  const { mutate, isLoading } = useMutation({
    mutation: async (values: GroupCreationValues): Promise<string> => {
      const { id, title, icon, description, currencyCode } = values;

      const { data: group } = await createGroup({
        body: { id, title, icon, description, currencyCode },
        throwOnError: true,
      });
      await synchronizeGroup({ database, groupId: id, report: notices.report });

      /* Before the other participants, one of whom may take the name that this one leaves. */
      const me = values.participants.find((participant) => participant.id === values.meId);

      if (me !== undefined) {
        await writeParticipantName(database, id, {
          type: "participant.upsert",
          entityId: group.participantId,
          name: me.name,
        });
      }

      await writeCreations(database, id, participantCreations(values));

      return id;
    },
    onSettled: async (): Promise<void> => {
      await invalidateGroupList(cache);
    },
    onSuccess: async (groupId: string): Promise<void> => {
      const location = { name: ROUTE_NAMES.groupExpenses, params: { groupId } };

      /* The group takes the place of its form, so that Back does not open an empty one. */
      await (router.currentRoute.value.name === ROUTE_NAMES.createOrJoin
        ? router.replace(location)
        : router.push(location));
    },
  });

  function create(values: GroupCreationValues): void {
    if (!isLoading.value) {
      mutate(values);
    }
  }

  return { create, pending: isLoading };
}
