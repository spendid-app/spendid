import type { ChangeEntity } from "@spendid/shared";
import type { Executor } from "../db/schema";
import type { ChangeData } from "../models/changes";
import type { GroupMembership } from "../models/memberships";
import { findCategories } from "../repositories/category-reads";
import { readExpenses } from "../repositories/expense-reads";
import { findLiveMedia } from "../repositories/media-reads";
import { findMemberGroup } from "../repositories/member-groups";
import { findMemberships } from "../repositories/membership-reads";
import { findParticipants } from "../repositories/participant-reads";
import { mapInSequence } from "../utils/sequence";
import { toExpense } from "./expense-views";

/** Current view of an entity named by the log of a group, which a client applies for each row about it. */
export type EntityView = {
  /** Current revision; `null` for an entity without one, or one deleted for good. */
  readonly rev: number | null;
  /** The entity as the clients read it; `null` for a tombstone, or an entity deleted for good. */
  readonly data: ChangeData;
};

/** Entity named by a row of the log of a group: its kind and its identifier, the account for a membership. */
export type EntityRef = {
  readonly entity: ChangeEntity;
  readonly entityId: string;
};

/** Views of the entities read together, looked up by entity. */
export type EntityViews = (ref: EntityRef) => EntityView;

/** Reads the current views of entities of one kind of the group of a member, by identifier. */
type ViewReader = (
  executor: Executor,
  membership: GroupMembership,
  entityIds: readonly string[],
) => Promise<ReadonlyMap<string, EntityView>>;

/** View of an entity that is gone without a tombstone: deleted for good, or purged. */
const DELETED_FOR_GOOD: EntityView = {
  rev: null,
  data: null,
};

/** Reads the group as the member reads it: its role, archive and participant are the member's own. */
async function readGroupViews(
  executor: Executor,
  membership: GroupMembership,
): Promise<ReadonlyMap<string, EntityView>> {
  const group = await findMemberGroup(executor, membership.group.id, membership.userId);

  return group === undefined
    ? new Map()
    : new Map([
        [
          group.id,
          {
            rev: group.rev,
            data: group,
          },
        ],
      ]);
}

async function readParticipantViews(
  executor: Executor,
  membership: GroupMembership,
  participantIds: readonly string[],
): Promise<ReadonlyMap<string, EntityView>> {
  const participants = await findParticipants(executor, membership.group.id, participantIds);

  return new Map(
    participants.map((participant) => [
      participant.id,
      {
        rev: participant.rev,
        data: participant,
      },
    ]),
  );
}

async function readCategoryViews(
  executor: Executor,
  membership: GroupMembership,
  categoryIds: readonly string[],
): Promise<ReadonlyMap<string, EntityView>> {
  const categories = await findCategories(executor, membership.group.id, categoryIds);

  return new Map(
    categories.map((category) => [
      category.id,
      {
        rev: category.rev,
        data: category,
      },
    ]),
  );
}

/** Reads expenses, whose tombstone keeps its revision until the purge removes it. */
async function readExpenseViews(
  executor: Executor,
  membership: GroupMembership,
  expenseIds: readonly string[],
): Promise<ReadonlyMap<string, EntityView>> {
  const expenses = await readExpenses(executor, membership.group.id, expenseIds);

  return new Map(
    Array.from(expenses, ([expenseId, expense]) => [
      expenseId,
      {
        rev: expense.rev,
        data: expense.deletedAt === null ? toExpense(expenseId, expense) : null,
      },
    ]),
  );
}

/** Reads the memberships of accounts, which have no revision: a member who left or was removed has none. */
async function readMembershipViews(
  executor: Executor,
  membership: GroupMembership,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, EntityView>> {
  const memberships = await findMemberships(executor, membership.group.id, userIds);

  return new Map(
    memberships.map((member) => [
      member.userId,
      {
        rev: null,
        data: member,
      },
    ]),
  );
}

/** Reads photos, which have no revision; one of a deleted expense reads as gone, as its routes answer. */
async function readMediaViews(
  executor: Executor,
  membership: GroupMembership,
  mediaIds: readonly string[],
): Promise<ReadonlyMap<string, EntityView>> {
  const media = await findLiveMedia(executor, membership.group.id, mediaIds);

  return new Map(
    media.map((photo) => [
      photo.id,
      {
        rev: null,
        data: photo,
      },
    ]),
  );
}

const VIEW_READERS: Readonly<Record<ChangeEntity, ViewReader>> = {
  group: readGroupViews,
  participant: readParticipantViews,
  category: readCategoryViews,
  expense: readExpenseViews,
  membership: readMembershipViews,
  media: readMediaViews,
};

function viewKey(ref: EntityRef): string {
  return `${ref.entity}:${ref.entityId}`;
}

/**
 * Reads the current view of entities of the group of a member, a fixed number of queries per kind of entity.
 *
 * Each entity reads as the clients read it now, whatever the row of the log that names it did: an expense deleted
 * since reads as its tombstone, an entity deleted for good or purged as `null` without a revision.
 *
 * @param executor - Database or read transaction, so that every view comes from the same snapshot.
 * @param membership - Member who reads them: the group, as the member sees it, carries its role and participant.
 * @param refs - Entities to read, in any order, each any number of times.
 * @returns The lookup of the view of each entity read.
 */
export async function readViews(
  executor: Executor,
  membership: GroupMembership,
  refs: readonly EntityRef[],
): Promise<EntityViews> {
  const refsByEntity = Array.from(Map.groupBy(refs, (ref) => ref.entity));
  const viewsByEntity = await mapInSequence(refsByEntity, async ([entity, entityRefs]) => {
    const entityIds = [...new Set(entityRefs.map((ref) => ref.entityId))];
    const views = await VIEW_READERS[entity](executor, membership, entityIds);

    return Array.from(views, ([entityId, view]): [string, EntityView] => [
      viewKey({
        entity,
        entityId,
      }),
      view,
    ]);
  });
  const views = new Map(viewsByEntity.flat());

  return (ref) => views.get(viewKey(ref)) ?? DELETED_FOR_GOOD;
}

/**
 * Reads the current view of one entity of the group of a member, as `readViews` reads it.
 *
 * @param executor - Database or read transaction.
 * @param membership - Member who reads it: the group, as the member sees it, carries its role and participant.
 * @param ref - Entity to read.
 * @returns Its view; `null` without a revision for an entity deleted for good or purged.
 */
export async function readView(executor: Executor, membership: GroupMembership, ref: EntityRef): Promise<EntityView> {
  const viewOf = await readViews(executor, membership, [ref]);

  return viewOf(ref);
}
