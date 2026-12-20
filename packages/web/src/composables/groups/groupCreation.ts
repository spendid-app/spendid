import { useMutation, useQueryCache } from "@pinia/colada";
import { createGroup } from "@spendid/client";
import { v7 as uuidv7 } from "uuid";
import type { Ref } from "vue";
import { useRouter } from "vue-router";
import type { GroupCreationValues } from "../../components/group/schemas";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { invalidateGroupList } from "../../queries/groups";
import { ROUTE_NAMES } from "../../router/names";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import type { LocalChange } from "../../sync/mutations";
import { synchronizeGroup } from "../../sync/synchronize";
import { writeCreations, writeGroupSettings, writeParticipantName } from "../../sync/write";

/** Creates a group from the values of its form. */
interface GroupCreation {
  /**
   * Creates the group, then opens it, unless the form was dismissed meanwhile.
   *
   * A failure reaches the error handler of every mutation, and the form stays. Sending again after it creates no second
   * group, even from a form opened anew: the group takes the values sent last.
   */
  create: (values: GroupCreationValues) => void;
  /** Tells that the form was closed: a creation under way goes on, without opening its group. */
  dismiss: () => void;
  /** Whether a creation is under way, to show the button as loading and ignore a second submission. */
  pending: Readonly<Ref<boolean>>;
}

/** One submission of the form. */
interface Attempt {
  readonly id: string;
  readonly values: GroupCreationValues;
  /** How many times the form had been dismissed when it was submitted. */
  readonly dismissals: number;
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
 * The group is created online, under an identifier kept until a creation succeeds. The server answers a creation sent
 * twice with the group as the first one made it, so settings changed in between go through the outbox. The local copy is then loaded, and the other participants are written there, through its outbox, as any
 * later change of the group: the synchronization of the group sends them once it opens. A participant that the copy or
 * the outbox already holds is not written again.
 */
export function useGroupCreation(): GroupCreation {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const cache = useQueryCache();
  const router = useRouter();
  let groupId = uuidv7();
  let dismissals = 0;

  const { mutate, isLoading } = useMutation({
    mutation: async ({ id, values }: Attempt): Promise<string> => {
      const { title, icon, description, currencyCode } = values;

      const { data: group } = await createGroup({
        body: { id, title, icon, description, currencyCode },
        throwOnError: true,
      });
      await synchronizeGroup({ database, groupId: id, report: notices.report });
      await writeGroupSettings(database, id, { type: "group.update", title, icon, description, currencyCode });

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
      groupId = uuidv7();

      return id;
    },
    onSettled: async (): Promise<void> => {
      await invalidateGroupList(cache);
    },
    onSuccess: async (created: string, attempt: Attempt): Promise<void> => {
      if (attempt.dismissals !== dismissals) {
        return;
      }

      /* The group takes the place of its form, so that Back does not open an empty one. */
      await router.replace({ name: ROUTE_NAMES.groupExpenses, params: { groupId: created } });
    },
  });

  function create(values: GroupCreationValues): void {
    if (!isLoading.value) {
      mutate({ id: groupId, values, dismissals });
    }
  }

  function dismiss(): void {
    dismissals += 1;
  }

  return { create, dismiss, pending: isLoading };
}
