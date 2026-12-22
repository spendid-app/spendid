import { useMutation, useQueryCache } from "@pinia/colada";
import {
  regenerateInvitationMutation,
  removeMemberMutation,
  transferOwnershipMutation,
  type Participant,
} from "@spendid/client";
import { v7 as uuidv7 } from "uuid";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { succeeded } from "../../lib/requests";
import { invalidateGroupList } from "../../queries/groups";
import { groupSyncKey, useGroupWrites } from "./localGroup";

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
  /** Makes another member the owner, the user staying a member; resolves whether the server took it. */
  transferOwnership: (userId: string) => Promise<boolean>;
  /** Whether one of these requests is under way. */
  pending: ComputedRef<boolean>;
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

  /* The server took the request: a synchronization that fails after it is reported by its query, and only there. */
  async function synchronize(): Promise<void> {
    await cache.invalidateQueries({ key: groupSyncKey(toValue(groupId)), exact: true }, "all").catch(() => undefined);
  }

  const regeneration = useMutation({ ...regenerateInvitationMutation(), onSuccess: synchronize });
  const removal = useMutation({ ...removeMemberMutation(), onSuccess: synchronize });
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
    async transferOwnership(userId: string): Promise<boolean> {
      return await succeeded(transfer.mutateAsync({ path: { groupId: toValue(groupId) }, body: { userId } }));
    },
    pending: computed(() => regeneration.isLoading.value || removal.isLoading.value || transfer.isLoading.value),
  };
}
