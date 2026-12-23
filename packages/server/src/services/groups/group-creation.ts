import { isWithdrawnCurrencyCode } from "@spendid/core";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { Group, GroupCreate } from "../../models/groups";
import type { NewCategory } from "../../repositories/category-writes";
import { insertCategories } from "../../repositories/category-writes";
import { isCreatorOf } from "../../repositories/groups";
import { findMemberGroup } from "../../repositories/member-groups";
import { insertMembership } from "../../repositories/membership-writes";
import { insertParticipant } from "../../repositories/participant-writes";
import { readProfile } from "../../repositories/users";
import { ApiError, accountGoneError } from "../../utils/errors";
import { createLogger } from "../../utils/logger";
import { listIfPresent } from "../../utils/sequence";
import { defaultCategories } from "./default-categories";
import { runGroupWrite } from "./group-writes";
import { readMemberGroup } from "./groups";
import { appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";
import { membershipLogEntry } from "./membership-log";
import { insertNewGroup, upsertEntries } from "./new-group";

const log = createLogger("groups");

/** Account that creates a group: its participant, if any, is named after it, its categories in its language. */
type Creator = {
  readonly userId: string;
  readonly displayName: string;
  readonly locale: string;
  readonly withoutParticipant: boolean;
};

/** What a new group holds besides its settings: the participant of its creator and its categories. */
type GroupContent = {
  /** `null` for a creator who is none of the participants. */
  readonly participantId: string | null;
  readonly categories: readonly NewCategory[];
};

/** Group that a creation answers, and whether an earlier creation had already written it. */
type CreationOutcome = {
  readonly group: Group;
  readonly replayed: boolean;
};

async function writeGroupContent(
  trx: Transaction<Database>,
  groupId: string,
  creator: Creator,
  now: number,
): Promise<GroupContent> {
  const participantId = creator.withoutParticipant ? null : Bun.randomUUIDv7();
  const content: GroupContent = { participantId, categories: defaultCategories(creator.locale) };

  if (participantId !== null) {
    await insertParticipant(trx, { id: participantId, groupId, name: creator.displayName });
  }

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
  context: LogContext,
): Promise<void> {
  await appendLogEntries(trx, groupId, [
    logEntry("group", groupId, "upsert", context),
    ...upsertEntries("participant", listIfPresent(content.participantId), context),
    ...upsertEntries(
      "category",
      content.categories.map((category) => category.id),
      context,
    ),
    membershipLogEntry(creatorId, { op: "upsert", participantId: content.participantId, role: "owner" }, context),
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
 * The creator's participant is named after the account and linked to it, unless the creator asks for none; the
 * categories are named in its language.
 * Every row written gets its log row, under the group lock. The same creation sent again, after a lost response,
 * answers the group as it stands.
 *
 * @param userId - Signed-in account, which becomes the owner.
 * @param now - Time of the creation, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit of a new group, so that the other devices of its creator hear of it.
 * @returns The group as its creator sees it.
 * @throws {ApiError} `invalid_request` when another group already has the identifier, `unauthenticated` when the
 *   account no longer exists.
 */
export async function createGroup(
  db: Kysely<Database>,
  userId: string,
  input: GroupCreate,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
): Promise<Group> {
  const creator = await readProfile(db, userId);

  if (creator === undefined) {
    throw accountGoneError();
  }

  const { group, replayed } = await runGroupWrite(
    { db, onGroupLogAdvanced },
    {
      kind: "new",
      groupId: input.id,
      userId,
      now,
      work: async (scope): Promise<CreationOutcome> => {
        const { trx } = scope;
        const settings = {
          title: input.title,
          description: input.description,
          icon: input.icon,
          currency: input.currencyCode,
        };

        if (!(await insertNewGroup(scope, settings, userId, now))) {
          return { group: await replayCreation(trx, input.id, userId), replayed: true };
        }

        // Checked once the creation is known not to be a replay, which still answers its group after a withdrawal.
        if (isWithdrawnCurrencyCode(input.currencyCode)) {
          throw new ApiError("invalid_request", "A new group cannot use a withdrawn currency.");
        }

        const content = await writeGroupContent(
          trx,
          input.id,
          {
            userId,
            displayName: creator.displayName,
            locale: creator.locale,
            withoutParticipant: input.withoutParticipant === true,
          },
          now,
        );

        await logGroupCreation(trx, input.id, userId, content, scope.log);

        return { group: await readMemberGroup(trx, input.id, userId), replayed: false };
      },
    },
  );

  log.debug("A group was created.", { groupId: input.id, userId, replayed });

  return group;
}
