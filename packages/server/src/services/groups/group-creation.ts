import { isWithdrawnCurrencyCode } from "@spendid/core";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { Group, GroupCreate, GroupCreateParticipant } from "../../models/groups";
import type { NewCategory } from "../../repositories/category-writes";
import { insertCategories } from "../../repositories/category-writes";
import { isCreatorOf } from "../../repositories/groups";
import { findMemberGroup } from "../../repositories/member-groups";
import { insertMembership } from "../../repositories/membership-writes";
import { insertParticipants } from "../../repositories/participant-writes";
import { readProfile } from "../../repositories/users";
import { ApiError, accountGoneError } from "../../utils/errors";
import { createLogger } from "../../utils/logger";
import { nameKey } from "../../utils/names";
import { hasDuplicates } from "../../utils/sequence";
import { defaultCategories } from "./default-categories";
import { runGroupWrite } from "./group-writes";
import { readMemberGroup } from "./groups";
import { appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";
import { membershipLogEntry } from "./membership-log";
import { insertNewGroup, upsertEntries } from "./new-group";
import type { ParticipantLimits } from "./participants";

const log = createLogger("groups");

/** What a creation needs besides the database: the limits of the instance and the listener of the group logs. */
export type GroupCreationDependencies = {
  readonly db: Kysely<Database>;
  readonly limits: ParticipantLimits;
  /** Told after the commit of a new group, so that the other devices of its creator hear of it. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/** What a new group holds besides its settings: its participants, which one its creator is, and its categories. */
type GroupContent = {
  readonly participants: readonly GroupCreateParticipant[];
  /** `null` for a creator who is none of the participants. */
  readonly creatorParticipantId: string | null;
  readonly categories: readonly NewCategory[];
};

/** Group that a creation answers, and whether an earlier creation had already written it. */
type CreationOutcome = {
  readonly group: Group;
  readonly replayed: boolean;
};

/** Refuses more participants than a group may have, and two that have the same name. */
function assertValidParticipants(participants: readonly GroupCreateParticipant[], limits: ParticipantLimits): void {
  if (participants.length > limits.participantsPerGroup) {
    throw new ApiError("limit_reached", "The group has more participants than a group of this instance may have.");
  }

  if (hasDuplicates(participants.map(({ name }) => nameKey(name)))) {
    throw new ApiError("name_taken", "Two participants of the group have the same name.");
  }
}

async function writeGroupContent(
  trx: Transaction<Database>,
  groupId: string,
  creatorId: string,
  content: GroupContent,
  now: number,
): Promise<void> {
  await insertParticipants(trx, groupId, content.participants);
  await insertCategories(trx, groupId, content.categories);
  await insertMembership(trx, {
    groupId,
    userId: creatorId,
    participantId: content.creatorParticipantId,
    role: "owner",
    joinedAt: now,
  });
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
    ...upsertEntries(
      "participant",
      content.participants.map((participant) => participant.id),
      context,
    ),
    ...upsertEntries(
      "category",
      content.categories.map((category) => category.id),
      context,
    ),
    membershipLogEntry(
      creatorId,
      { op: "upsert", participantId: content.creatorParticipantId, role: "owner" },
      context,
    ),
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
 * Creates a group with its participants, its creator as owner, and the default categories.
 *
 * The creator is linked to the participant they say they are, if any; the categories are named in the language of
 * their account. Everything is written in one transaction, under the group lock, with one log row per row written. The
 * same creation sent again, after a lost response, answers the group as it stands, whatever else the request holds.
 *
 * @param dependencies - Database, limits of the instance and listener of the group logs.
 * @param userId - Signed-in account, which becomes the owner.
 * @param input - Validated creation, whose participants have distinct identifiers.
 * @param now - Time of the creation, in milliseconds since the epoch.
 * @returns The group as its creator sees it.
 * @throws {ApiError} `invalid_request` when another group already has the identifier or the currency is withdrawn,
 *   `limit_reached` for too many participants, `name_taken` for two of them with the same name, `unauthenticated` when
 *   the account no longer exists.
 */
export async function createGroup(
  dependencies: GroupCreationDependencies,
  userId: string,
  input: GroupCreate,
  now: number,
): Promise<Group> {
  const creator = await readProfile(dependencies.db, userId);

  if (creator === undefined) {
    throw accountGoneError();
  }

  const { group, replayed } = await runGroupWrite(dependencies, {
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

      // Checked once the creation is known not to be a replay, which still answers its group after a withdrawal of the
      // currency or a lower limit.
      if (isWithdrawnCurrencyCode(input.currencyCode)) {
        throw new ApiError("invalid_request", "A new group cannot use a withdrawn currency.");
      }

      assertValidParticipants(input.participants, dependencies.limits);

      const content: GroupContent = {
        participants: input.participants,
        creatorParticipantId: input.participantId ?? null,
        categories: defaultCategories(creator.locale),
      };

      await writeGroupContent(trx, input.id, userId, content, now);
      await logGroupCreation(trx, input.id, userId, content, scope.log);

      return { group: await readMemberGroup(trx, input.id, userId), replayed: false };
    },
  });

  log.debug("A group was created.", { groupId: input.id, userId, replayed });

  return group;
}
