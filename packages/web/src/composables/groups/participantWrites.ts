import { useMutation, useQueryCache } from "@pinia/colada";
import {
  linkParticipantMutation,
  regenerateInvitationMutation,
  removeMemberMutation,
  transferOwnershipMutation,
  unlinkMemberParticipantMutation,
  unlinkParticipantMutation,
  type Participant,
} from "@spendid/client";
import { v7 as uuidv7 } from "uuid";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { succeeded } from "../../lib/requests";
import { invalidateGroupList } from "../../queries/groups";
import { groupSyncKey } from "./groupSynchronization";
import { useGroupWrites } from "./localGroup";

/**
 * What changes the participants of a group, through its outbox: each change shows at once, even offline.
 *
 * Each one resolves whether the change was written; a failure is reported as any other.
 */
interface ParticipantWrites {
  add: (name: string) => Promise<boolean>;
  /** Renames a participant; an archived one given a name comes back active. */
  rename: (participant: Participant, name: string, reactivate?: boolean) => Promise<boolean>;
  setArchived: (participant: Participant, archived: boolean) => Promise<boolean>;
  remove: (participant: Participant) => Promise<boolean>;
}

/**
 * Changes the participants of a group through its outbox.
 *
 * The server checks each change again: a name taken in the meantime, or a participant an expense came to use, is
 * refused at the next synchronization, and the refusal shows among its notices.
 *
 * @param groupId - The group, whose copy is loaded.
 */
export function useParticipantWrites(groupId: MaybeRefOrGetter<string>): ParticipantWrites {
  const { attempt } = useGroupWrites(groupId);

  return {
    async add(name: string): Promise<boolean> {
      return await attempt({ type: "participant.upsert", entityId: uuidv7(), name });
    },
    async rename(participant: Participant, name: string, reactivate = false): Promise<boolean> {
      const archived = reactivate ? false : participant.archived;

      return await attempt({ type: "participant.upsert", entityId: participant.id, name, archived });
    },
    async setArchived(participant: Participant, archived: boolean): Promise<boolean> {
      return await attempt({ type: "participant.upsert", entityId: participant.id, name: participant.name, archived });
    },
    async remove(participant: Participant): Promise<boolean> {
      return await attempt({ type: "participant.delete", entityId: participant.id });
    },
  };
}

/** What only the owner of a group does, online: the server must take it before the group shows it. */
interface OwnerActions {
  /** Replaces the invitation link, the previous one no longer leading anywhere; resolves whether the server took it. */
  regenerateInvitation: () => Promise<boolean>;
  /** Removes an account from the group, its participant staying unlinked; resolves whether the server took it. */
  removeMember: (userId: string) => Promise<boolean>;
  /** Makes another member none of the participants, theirs staying in the group; resolves whether the server took it. */
  unlinkMember: (userId: string) => Promise<boolean>;
  /** Makes another member the owner, the user staying a member; resolves whether the server took it. */
  transferOwnership: (userId: string) => Promise<boolean>;
  /** Whether one of these requests is under way. */
  pending: ComputedRef<boolean>;
}

/** Synchronizes a group after a request that the server took: a failure is reported by its query, and only there. */
function useGroupSynchronization(groupId: MaybeRefOrGetter<string>): () => Promise<void> {
  const cache = useQueryCache();

  return async (): Promise<void> => {
    await cache.invalidateQueries({ key: groupSyncKey(toValue(groupId)), exact: true }, "all").catch(() => undefined);
  };
}

/** What changes which participant the user is, online, as two accounts may claim the same participant. */
interface OwnParticipantActions {
  /** Links the user to a participant without an account; resolves whether the server took it. */
  link: (participantId: string) => Promise<boolean>;
  /** Makes the user none of the participants, theirs staying in the group; resolves whether the server took it. */
  unlink: () => Promise<boolean>;
  /** Whether one of these requests is under way. */
  pending: ComputedRef<boolean>;
}

/**
 * Changes which participant of a group the user is, then synchronizes the group.
 *
 * The balance of the user in the list of groups changes with it. A failure, such as a participant taken meanwhile,
 * reaches the error handler of every mutation, which shows it.
 *
 * @param groupId - The group.
 */
export function useOwnParticipant(groupId: MaybeRefOrGetter<string>): OwnParticipantActions {
  const cache = useQueryCache();
  const synchronize = useGroupSynchronization(groupId);

  /**
   * Reads again what a link changes, without anyone waiting for it: the server may make a synchronization wait.
   *
   * After a refusal too: the copy may show as free a participant that someone else took.
   */
  function refresh(): void {
    void Promise.allSettled([synchronize(), invalidateGroupList(cache)]);
  }

  const linking = useMutation({ ...linkParticipantMutation(), onSettled: refresh });
  const unlinking = useMutation({ ...unlinkParticipantMutation(), onSettled: refresh });

  return {
    async link(participantId: string): Promise<boolean> {
      return await succeeded(linking.mutateAsync({ path: { groupId: toValue(groupId) }, body: { participantId } }));
    },
    async unlink(): Promise<boolean> {
      return await succeeded(unlinking.mutateAsync({ path: { groupId: toValue(groupId) } }));
    },
    pending: computed(() => linking.isLoading.value || unlinking.isLoading.value),
  };
}

/**
 * The actions of the owner of a group, which go to the server at once, then synchronize the group.
 *
 * A failure, such as a lost connection, reaches the error handler of every mutation, which shows it.
 *
 * @param groupId - The group.
 */
export function useOwnerActions(groupId: MaybeRefOrGetter<string>): OwnerActions {
  const cache = useQueryCache();
  const synchronize = useGroupSynchronization(groupId);

  const regeneration = useMutation({ ...regenerateInvitationMutation(), onSuccess: synchronize });
  const removal = useMutation({ ...removeMemberMutation(), onSuccess: synchronize });
  const unlinking = useMutation({
    ...unlinkMemberParticipantMutation(),
    onSuccess: (): void => {
      void synchronize();
    },
  });
  const transfer = useMutation({
    ...transferOwnershipMutation(),
    onSuccess: async (): Promise<void> => {
      await Promise.allSettled([synchronize(), invalidateGroupList(cache)]);
    },
  });

  return {
    async regenerateInvitation(): Promise<boolean> {
      return await succeeded(regeneration.mutateAsync({ path: { groupId: toValue(groupId) } }));
    },
    async removeMember(userId: string): Promise<boolean> {
      return await succeeded(removal.mutateAsync({ path: { groupId: toValue(groupId), userId } }));
    },
    async unlinkMember(userId: string): Promise<boolean> {
      return await succeeded(unlinking.mutateAsync({ path: { groupId: toValue(groupId), userId } }));
    },
    async transferOwnership(userId: string): Promise<boolean> {
      return await succeeded(transfer.mutateAsync({ path: { groupId: toValue(groupId) }, body: { userId } }));
    },
    pending: computed(() => [regeneration, removal, unlinking, transfer].some(({ isLoading }) => isLoading.value)),
  };
}
