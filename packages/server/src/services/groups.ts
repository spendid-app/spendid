import type { Kysely, Transaction } from "kysely";
import type { Database, Executor } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { Group, GroupCreate, GroupListQuery, GroupPage } from "../models/groups";
import type { GroupMembership } from "../models/memberships";
import type { NewCategory } from "../repositories/categories";
import { insertCategories } from "../repositories/categories";
import { lockGroup } from "../repositories/change-log";
import {
  findMemberGroup,
  insertGroupIfAbsent,
  isCreatorOf,
  listMemberGroups,
  markGroupDeleted,
} from "../repositories/groups";
import { insertMembership } from "../repositories/memberships";
import { insertParticipant } from "../repositories/participants";
import { readProfile } from "../repositories/users";
import { ApiError } from "../utils/errors";
import { newJoinToken } from "../utils/tokens";
import { defaultCategories } from "./default-categories";
import { appendLogEntries, logEntry } from "./log-entries";
import { lockAsOwner } from "./memberships";
import type { LogContext } from "./log-entries";

/** Account that creates a group: its participant is named after it, its categories in its language. */
type Creator = {
  readonly userId: string;
  readonly displayName: string;
  readonly locale: string;
};

/** What a new group holds besides its settings: the participant of its creator and its categories. */
type GroupContent = {
  readonly participantId: string;
  readonly categories: readonly NewCategory[];
};

/**
 * Reads a group as one of its members sees it.
 *
 * @param groupId - Group to read.
 * @param userId - Member whose role, archive and participant are read.
 * @returns The group.
 * @throws {ApiError} `not_found` when the account is no longer a member of the group, or the group is deleted.
 */
export async function readMemberGroup(executor: Executor, groupId: string, userId: string): Promise<Group> {
  const group = await findMemberGroup(executor, groupId, userId);

  if (group === undefined) {
    throw new ApiError("not_found", "The group does not exist or is not shared with this account.");
  }

  return group;
}

async function writeGroupContent(
  trx: Transaction<Database>,
  groupId: string,
  creator: Creator,
  now: number,
): Promise<GroupContent> {
  const content: GroupContent = {
    participantId: Bun.randomUUIDv7(),
    categories: defaultCategories(creator.locale),
  };

  await insertParticipant(trx, {
    id: content.participantId,
    groupId,
    name: creator.displayName,
  });
  await insertCategories(trx, groupId, content.categories);
  await insertMembership(trx, {
    groupId,
    userId: creator.userId,
    participantId: content.participantId,
    role: "owner",
    joinedAt: now,
  });

  return content;
}

async function logGroupCreation(
  trx: Transaction<Database>,
  groupId: string,
  creatorId: string,
  content: GroupContent,
  now: number,
): Promise<void> {
  const context: LogContext = {
    actorUserId: creatorId,
    now,
  };

  await appendLogEntries(trx, groupId, [
    logEntry("group", groupId, "upsert", context),
    logEntry("participant", content.participantId, "upsert", context),
    ...content.categories.map((category) => logEntry("category", category.id, "upsert", context)),
    logEntry("membership", creatorId, "upsert", context, {
      participantId: content.participantId,
      role: "owner",
    }),
  ]);
}

/** Answers a creation sent again with the same identifier, as the first one did when the caller created that group. */
async function replayCreation(trx: Transaction<Database>, groupId: string, userId: string): Promise<Group> {
  const group = (await isCreatorOf(trx, groupId, userId)) ? await findMemberGroup(trx, groupId, userId) : undefined;

  if (group === undefined) {
    throw new ApiError("invalid_request", "The identifier of the group is already used.");
  }

  return group;
}

/**
 * Creates a group with the identifier the client generated, its creator as owner, and the default categories.
 *
 * The creator's participant is named after the account and linked to it; the categories are named in its language.
 * Every row written gets its log row, under the group lock. The same creation sent again, after a lost response,
 * answers the group as it stands.
 *
 * @param userId - Signed-in account, which becomes the owner.
 * @param input - Validated group to create.
 * @param now - Time of the creation, in milliseconds since the epoch.
 * @returns The group as its creator sees it.
 * @throws {ApiError} `invalid_request` when another group already has the identifier, `unauthenticated` when the
 *   account no longer exists.
 */
export async function createGroup(
  db: Kysely<Database>,
  userId: string,
  input: GroupCreate,
  now: number,
): Promise<Group> {
  const creator = await readProfile(db, userId);

  if (creator === undefined) {
    throw new ApiError("unauthenticated", "The account of this session no longer exists.");
  }

  return await writeTransaction(db, async (trx) => {
    const inserted = await insertGroupIfAbsent(trx, {
      id: input.id,
      title: input.title,
      description: input.description,
      icon: input.icon,
      currency: input.currencyCode,
      joinToken: newJoinToken(),
      createdBy: userId,
      createdAt: now,
    });

    if (!inserted) {
      return await replayCreation(trx, input.id, userId);
    }

    await lockGroup(trx, input.id);

    const content = await writeGroupContent(
      trx,
      input.id,
      {
        userId,
        displayName: creator.displayName,
        locale: creator.locale,
      },
      now,
    );

    await logGroupCreation(trx, input.id, userId, content, now);

    return await readMemberGroup(trx, input.id, userId);
  });
}

/**
 * Reads one page of the groups of the signed-in account, deleted groups left out.
 *
 * @param userId - Signed-in account.
 * @param query - Size of the page and cursor of the previous one.
 * @returns The page, with the cursor of the next one or `null` on the last page.
 */
export async function listGroups(db: Kysely<Database>, userId: string, query: GroupListQuery): Promise<GroupPage> {
  const groups = await listMemberGroups(db, userId, {
    after: query.cursor,
    limit: query.limit + 1,
  });
  const items = groups.slice(0, query.limit);
  const last = items.at(-1);

  return {
    items,
    nextCursor: groups.length > query.limit && last !== undefined ? last.id : null,
  };
}

/**
 * Deletes a group logically, for every member.
 *
 * Its data and its memberships stay, so that its former members get 410 `group_deleted` on it from then on, while an
 * account removed before the deletion keeps getting 404. The deletion writes a `group` log row.
 *
 * @param membership - Membership of the owner.
 * @param now - Time of the deletion, in milliseconds since the epoch.
 */
export async function deleteGroup(db: Kysely<Database>, membership: GroupMembership, now: number): Promise<void> {
  const { group, userId } = membership;

  await writeTransaction(db, async (trx) => {
    await lockAsOwner(trx, membership);
    await markGroupDeleted(trx, group.id, now);
    await appendLogEntries(trx, group.id, [
      logEntry("group", group.id, "delete", {
        actorUserId: userId,
        now,
      }),
    ]);
  });
}
