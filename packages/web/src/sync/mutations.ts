import type { Mutation } from "@spendid/client";

/** `Omit` applied to each member of a union, so that the result stays a union tagged by `type`. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A change of the user, before the outbox gives it its identifier and the base it was made on.
 *
 * Only a possible duplicate that the user adds all the same has its `baseSeq` already: the log number of the answer
 * that the user decided on.
 */
export type LocalChange = DistributiveOmit<Mutation, "mutationId" | "baseRev">;

/** What the outbox adds to a change: its identifier, and what the client knew when it was made. */
interface QueuedFields {
  readonly mutationId: string;
  /** Revision of the entity the change was made on; none for a creation, or until an earlier mutation is answered. */
  readonly baseRev?: number;
  /** Last log number whose reimbursements the user knows of, sent with the creation of a reimbursement. */
  readonly baseSeq?: number;
}

/** A mutation as the outbox holds it: a change, its identifier and its base. */
export type QueuedMutation = LocalChange & QueuedFields;

/** Kinds of entity a mutation writes. */
export type MutationEntity = "group" | "participant" | "category" | "expense";

/** Entity a mutation writes: its kind, and its identifier (that of the group for `group.update`). */
export interface MutationTarget {
  readonly entity: MutationEntity;
  readonly entityId: string;
}

/**
 * Names the entity that a change writes.
 *
 * @param change - The change.
 * @param groupId - The group of the change, which `group.update` writes.
 */
export function targetOf(change: LocalChange, groupId: string): MutationTarget {
  switch (change.type) {
    case "group.update": {
      return { entity: "group", entityId: groupId };
    }

    case "participant.upsert":
    case "participant.delete": {
      return { entity: "participant", entityId: change.entityId };
    }

    case "category.upsert":
    case "category.delete": {
      return { entity: "category", entityId: change.entityId };
    }

    case "expense.upsert":
    case "expense.delete": {
      return { entity: "expense", entityId: change.entityId };
    }

    default: {
      return unknownChange(change);
    }
  }
}

function unknownChange(change: never): never {
  throw new Error(`The change ${JSON.stringify(change)} has an unknown type.`);
}

/** Key of the entity that a change of a group writes, unique within that group. */
export function entityKeyOf(change: LocalChange, groupId: string): string {
  const { entity, entityId } = targetOf(change, groupId);

  return `${entity}:${entityId}`;
}

/** Whether a change deletes its entity. */
export function isDeletion(change: LocalChange): boolean {
  return change.type === "participant.delete" || change.type === "category.delete" || change.type === "expense.delete";
}

/** Whether a mutation asks to create its entity: an upsert sent without a base revision. */
export function isCreationRequest(mutation: QueuedMutation): boolean {
  return !isDeletion(mutation) && mutation.type !== "group.update" && mutation.baseRev === undefined;
}

/**
 * The mutation to send to the server.
 *
 * @throws {Error} A deletion or a change of the group has no base revision: the outbox never sends one before the
 *   earlier mutation of its entity is answered.
 */
export function toSentMutation(mutation: QueuedMutation): Mutation {
  if (mutation.type === "participant.upsert" || mutation.type === "category.upsert") {
    return mutation;
  }

  if (mutation.type === "expense.upsert") {
    return mutation;
  }

  if (mutation.baseRev === undefined) {
    throw new Error(`The mutation ${mutation.mutationId} has no base revision to send.`);
  }

  return { ...mutation, baseRev: mutation.baseRev };
}
