import type { CurrentVersion, MutationOutcome } from "../models/mutation-results";
import type { ConflictMutationCode } from "../utils/errors";
import type { BatchContext } from "./batch-context";
import { assertCreationNotRefused } from "./batch-dependencies";
import { readView } from "./entity-views";
import type { EntityView } from "./entity-views";

/** What a conflict answers: its code, and the version of the entity that the server holds. */
type ConflictDetails = {
  /** `possible_duplicate`, or `null` for a mutation made on a revision the entity no longer has. */
  readonly code: ConflictMutationCode | null;
  /** Revision of the entity on the server, `null` when it does not exist. */
  readonly rev: number | null;
  /** The entity as the clients read it, `null` for a tombstone or an entity that does not exist. */
  readonly current: CurrentVersion | null;
};

/** Base revision of a mutation of an entity, `null` or left out for a creation. */
type EntityMutation = {
  readonly entityId: string;
  readonly baseRev?: number | null | undefined;
};

/** Kind of entity that a mutation changes with a base revision, besides the group. */
export type VersionedEntity = "participant" | "category" | "expense";

/** Whether an upsert creates its entity or changes it. */
export type UpsertTarget = "creation" | "change";

/**
 * Mutation made on a version of its entity that the server no longer holds, which the client must decide on.
 *
 * Thrown inside the savepoint of the mutation before any write; the batch answers it with a `conflict` result that it
 * does not store, so that the client can send the same mutation again with a new base revision.
 */
export class MutationConflict extends Error {
  readonly code: ConflictMutationCode | null;
  readonly rev: number | null;
  readonly current: CurrentVersion | null;

  /**
   * @param message - Full sentence for the logs; it must not reveal names or amounts.
   * @param details - Code of the conflict and version of the entity on the server.
   */
  constructor(message: string, details: ConflictDetails) {
    super(message);
    this.name = "MutationConflict";
    this.code = details.code;
    this.rev = details.rev;
    this.current = details.current;
  }
}

function staleBaseConflict(baseRev: number | null | undefined, rev: number, current: CurrentVersion): MutationConflict {
  return new MutationConflict(`The mutation was made on revision ${baseRev ?? "none"} of an entity now at ${rev}.`, {
    code: null,
    rev,
    current,
  });
}

function tombstoneConflict(rev: number): MutationConflict {
  return new MutationConflict("The mutation changes an entity that was deleted.", {
    code: null,
    rev,
    current: null,
  });
}

/** Reads the entity of a mutation: no revision when it does not exist, no data for a tombstone. */
async function readVersion(
  batch: BatchContext,
  entity: VersionedEntity,
  entityId: string,
): Promise<EntityView<CurrentVersion>> {
  return await readView(batch.trx, batch.membership, {
    entity,
    entityId,
  });
}

/**
 * Checks that a `group.update` was made on the current revision of the group.
 *
 * @param batch - Batch of the mutation, whose transaction holds the group lock.
 * @param baseRev - Revision of the group that the client edited.
 * @throws {MutationConflict} The group is at another revision; the conflict holds the group as the caller sees it.
 */
export async function assertGroupBase(batch: BatchContext, baseRev: number): Promise<void> {
  const { data: group } = await readView(batch.trx, batch.membership, {
    entity: "group",
    entityId: batch.groupId,
  });

  if (group === null) {
    throw new Error(`The group ${batch.groupId} does not exist or the caller of the batch is no longer a member.`);
  }

  if (group.rev !== baseRev) {
    throw staleBaseConflict(baseRev, group.rev, group);
  }
}

/**
 * Checks that an upsert creates an entity that does not exist yet, or changes the current revision of one.
 *
 * Creation never conflicts, since the client chose the identifier. An upsert without a base revision on an entity
 * that exists is never applied as a change: it conflicts, as one made on an older revision does. An upsert with a base
 * revision on an entity that no longer exists conflicts too, with no version to show, and one on a tombstone with the
 * revision of the tombstone.
 *
 * @param batch - Batch of the mutation, whose transaction holds the group lock.
 * @param entity - Kind of the entity.
 * @param mutation - Entity of the upsert and its base revision.
 * @returns Whether the upsert creates the entity or changes it.
 * @throws {MutationConflict} The upsert was not made on the version the server holds.
 * @throws {MutationRejection} `invalid_reference` for an entity whose creation the batch rejected.
 */
export async function assertUpsertBase(
  batch: BatchContext,
  entity: VersionedEntity,
  mutation: EntityMutation,
): Promise<UpsertTarget> {
  const version = await readVersion(batch, entity, mutation.entityId);
  const baseRev = mutation.baseRev ?? null;

  if (version.rev === null) {
    assertCreationNotRefused(batch, mutation.entityId);

    if (baseRev !== null) {
      throw new MutationConflict("The mutation changes an entity that no longer exists.", {
        code: null,
        rev: null,
        current: null,
      });
    }

    return "creation";
  }

  if (version.data === null) {
    throw tombstoneConflict(version.rev);
  }

  if (baseRev !== version.rev) {
    throw staleBaseConflict(baseRev, version.rev, version.data);
  }

  return "change";
}

/**
 * Checks that a deletion was made on the current revision of its entity, unless the entity is already gone.
 *
 * Deleting an entity that no longer exists, or whose tombstone the server keeps, is applied without effect whatever
 * the base revision.
 *
 * @param batch - Batch of the mutation, whose transaction holds the group lock.
 * @param entity - Kind of the entity.
 * @param mutation - Entity of the deletion and its base revision.
 * @throws {MutationConflict} The entity is live at another revision.
 * @throws {MutationRejection} `invalid_reference` for an entity whose creation the batch rejected.
 */
export async function assertDeleteBase(
  batch: BatchContext,
  entity: VersionedEntity,
  mutation: EntityMutation,
): Promise<void> {
  const version = await readVersion(batch, entity, mutation.entityId);

  if (version.rev === null) {
    assertCreationNotRefused(batch, mutation.entityId);

    return;
  }

  if (version.data === null) {
    return;
  }

  if (mutation.baseRev !== version.rev) {
    throw staleBaseConflict(mutation.baseRev, version.rev, version.data);
  }
}

/**
 * Builds the outcome of a conflicting mutation.
 *
 * @param conflict - Code of the conflict and version of the entity on the server.
 * @returns The `conflict` outcome.
 */
export function conflictOutcome(conflict: MutationConflict): MutationOutcome {
  return {
    status: "conflict",
    code: conflict.code,
    detail: null,
    rev: conflict.rev,
    seq: null,
    current: conflict.current,
  };
}
