import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { GroupImport } from "../models/group-import";
import type { Group } from "../models/groups";
import { insertCategories } from "../repositories/category-writes";
import { appendLogEntryBlock, lockGroup } from "../repositories/change-log";
import type { LogEntry } from "../repositories/change-log";
import { insertImportedExpenses, insertImportedParticipants } from "../repositories/group-import";
import { insertGroupIfAbsent } from "../repositories/groups";
import { insertMembership } from "../repositories/membership-writes";
import { createLogger } from "../utils/logger";
import { newJoinToken } from "../utils/tokens";
import { expenseLogEntry } from "./expense-log";
import { planImport } from "./group-import-plan";
import type { ImportLimits, ImportPlan } from "./group-import-plan";
import { readMemberGroup } from "./groups";
import { announceLogAdvance, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

const log = createLogger("groups");

/** What an import needs besides the database: the limits of the instance and the listener of the group logs. */
export type GroupImportDependencies = {
  readonly db: Kysely<Database>;
  readonly limits: ImportLimits;
  /** Told after the commit, so that the other devices of the account hear of the new group. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/** Who imports the group, and when. */
type Importer = {
  readonly userId: string;
  /** Milliseconds since the epoch. */
  readonly now: number;
};

/** Log rows of a new group: the group, each of its rows, then the membership of its owner, as a creation writes them. */
function importLogEntries(groupId: string, plan: ImportPlan, context: LogContext, userId: string): LogEntry[] {
  return [
    logEntry("group", groupId, "upsert", context),
    ...plan.participants.map((participant) => logEntry("participant", participant.id, "upsert", context)),
    ...plan.categories.map((category) => logEntry("category", category.id, "upsert", context)),
    ...plan.expenses.map((expense) => expenseLogEntry(expense, "upsert", context)),
    logEntry("membership", userId, "upsert", context, {
      participantId: plan.importerParticipantId,
      role: "owner",
    }),
  ];
}

async function writeImportedGroup(
  trx: Transaction<Database>,
  groupId: string,
  plan: ImportPlan,
  importer: Importer,
): Promise<number | undefined> {
  const { userId, now } = importer;
  const inserted = await insertGroupIfAbsent(trx, {
    id: groupId,
    title: plan.settings.title,
    description: plan.settings.description,
    icon: plan.settings.icon,
    currency: plan.settings.currency,
    joinToken: newJoinToken(),
    createdBy: userId,
    createdAt: now,
  });

  if (!inserted) {
    throw new Error(`The new identifier ${groupId} of an imported group is already taken.`);
  }

  await lockGroup(trx, groupId);
  await insertImportedParticipants(trx, groupId, plan.participants);
  await insertCategories(trx, groupId, plan.categories);
  await insertImportedExpenses(trx, groupId, plan.expenses, importer);
  await insertMembership(trx, {
    groupId,
    userId,
    participantId: plan.importerParticipantId,
    role: "owner",
    joinedAt: now,
  });

  return await appendLogEntryBlock(
    trx,
    groupId,
    importLogEntries(
      groupId,
      plan,
      {
        actorUserId: userId,
        now,
      },
      userId,
    ),
  );
}

/**
 * Imports a JSON group export as a new group, of which the account becomes the owner.
 *
 * The export is checked in full before anything is written, and every row gets a new identifier, the group
 * included, so importing the same file twice makes two independent groups. The shares of the expenses are computed
 * again by `core` from the inputs of their splits, so the balances follow from the expenses alone. The group, its
 * rows, the membership and one log row per row written commit together, under the group lock.
 *
 * @param dependencies - Database, limits of the instance and listener of the group logs.
 * @param userId - Signed-in account, which becomes the owner.
 * @param input - Validated import: the export and the participant of the account.
 * @param now - Time of the import, in milliseconds since the epoch.
 * @returns The new group as its owner sees it.
 * @throws {ApiError} `invalid_request`, `name_taken` or `limit_reached` for an export that cannot be imported.
 */
export async function importGroup(
  dependencies: GroupImportDependencies,
  userId: string,
  input: GroupImport,
  now: number,
): Promise<Group> {
  const plan = planImport(input, dependencies.limits);
  const groupId = Bun.randomUUIDv7();
  const [group, lastSeq] = await writeTransaction(
    dependencies.db,
    async (trx): Promise<[Group, number | undefined]> => {
      const seq = await writeImportedGroup(trx, groupId, plan, {
        userId,
        now,
      });

      return [await readMemberGroup(trx, groupId, userId), seq];
    },
  );

  log.debug("A group was imported.", {
    groupId,
    userId,
    participants: plan.participants.length,
    categories: plan.categories.length,
    expenses: plan.expenses.length,
  });
  announceLogAdvance(dependencies.onGroupLogAdvanced, groupId, lastSeq);

  return group;
}
