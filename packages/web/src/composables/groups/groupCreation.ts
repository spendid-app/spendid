import { useMutation, useQueryCache } from "@pinia/colada";
import { createGroup, linkParticipant, unlinkParticipant } from "@spendid/client";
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
import { writeCreations, writeGroupSettings, writeParticipantDeletion, writeParticipantName } from "../../sync/write";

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

type ParticipantRow = GroupCreationValues["participants"][number];

/** What tells the server that the creator is none of the participants. */
const WITHOUT_PARTICIPANT = { withoutParticipant: true } as const;

/** The creation of every participant of the form but one, which the server created with the group. */
function participantCreations(values: GroupCreationValues, exceptId: string | null): LocalChange[] {
  return values.participants
    .filter(({ id }) => id !== exceptId)
    .map(({ id, name }): LocalChange => ({ type: "participant.upsert", entityId: id, name }));
}

/**
 * Creates groups: the server creates the group and the participant of its creator, the outbox the other participants.
 *
 * The server names the participant of the creator after their account. It then takes the name of the participant that
 * the form marks as the creator, through the outbox too. When the form marks none, the server creates no participant,
 * and the outbox all of them.
 *
 * The group is created online, under an identifier kept until a creation succeeds. The server answers a creation sent
 * twice with the group as it stands, so settings changed in between go through the outbox. The local copy is then
 * loaded, and the other participants are written there, through its outbox, as any later change of the group: the
 * synchronization of the group sends them once it opens. A participant that the copy or the outbox already holds is not
 * written again. A creator who became one of the participants in between, or none of them, is linked or unlinked
 * online: a retry can thus find them linked to a participant of the form, which is neither renamed nor deleted.
 */
export function useGroupCreation(): GroupCreation {
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const cache = useQueryCache();
  const router = useRouter();
  let groupId = uuidv7();
  /** The last participant the creator was linked to that is not one of the form: the one the server created. */
  let creatorParticipantId: string | null = null;
  let dismissals = 0;

  /** Gives the participant the server created the name the form marks as the creator, or deletes it when unused. */
  async function writeCreatorParticipant(id: string, me: ParticipantRow | undefined): Promise<void> {
    if (creatorParticipantId === null) {
      return;
    }

    await (me === undefined
      ? writeParticipantDeletion(database, id, creatorParticipantId)
      : writeParticipantName(database, id, {
          type: "participant.upsert",
          entityId: creatorParticipantId,
          name: me.name,
        }));
  }

  const { mutate, isLoading } = useMutation({
    mutation: async ({ id, values }: Attempt): Promise<string> => {
      const { title, icon, description, currencyCode } = values;

      const { data: group } = await createGroup({
        body: { id, title, icon, description, currencyCode, ...(values.meId === null ? WITHOUT_PARTICIPANT : {}) },
        throwOnError: true,
      });
      const isLinkedToRow = values.participants.some((participant) => participant.id === group.participantId);

      if (!isLinkedToRow && group.participantId !== null) {
        creatorParticipantId = group.participantId;
      }

      if (values.meId === null && group.participantId !== null) {
        await unlinkParticipant({ path: { groupId: id }, throwOnError: true });
      }

      await synchronizeGroup({ database, groupId: id, report: notices.report });
      await writeGroupSettings(database, id, { type: "group.update", title, icon, description, currencyCode });

      /* Before the other participants, one of whom may take the name that this one leaves. */
      const renamedForId = group.participantId === null || isLinkedToRow ? null : values.meId;
      await writeCreatorParticipant(
        id,
        values.participants.find((participant) => participant.id === renamedForId),
      );
      await writeCreations(database, id, participantCreations(values, renamedForId));

      if (values.meId !== null && renamedForId === null && values.meId !== group.participantId) {
        /* The server only links the creator to a participant that it holds. */
        await synchronizeGroup({ database, groupId: id, report: notices.report });
        await linkParticipant({ path: { groupId: id }, body: { participantId: values.meId }, throwOnError: true });
      }

      groupId = uuidv7();
      creatorParticipantId = null;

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
