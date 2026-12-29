import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupLogListener } from "../../models/group-log";
import type { GroupImport } from "../../models/group-import";
import type { ImportLimits } from "../../models/group-import-size";
import type { Group } from "../../models/groups";
import { insertCategories } from "../../repositories/category-writes";
import { appendLogEntryBlock } from "../../repositories/change-log";
import type { LogEntry } from "../../repositories/change-log";
import { insertImportedExpenses } from "../../repositories/group-import";
import { insertMembership } from "../../repositories/membership-writes";
import { insertParticipants } from "../../repositories/participant-writes";
import { createLogger } from "../../utils/logger";
import { expenseLogEntry } from "../expenses/expense-log";
import { planImport } from "./group-import-plan";
import type { ImportPlan } from "./group-import-plan";
import { runGroupWrite } from "./group-writes";
import type { GroupWriteScope } from "./group-writes";
import { readMemberGroup } from "./groups";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";
import { membershipLogEntry } from "./membership-log";
import { insertNewGroup, upsertEntries } from "./new-group";
import type { EpochMs } from "../../utils/time";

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
  readonly now: EpochMs;
};

/** Log rows of a new group: the group, each of its rows, then the membership of its owner, as a creation writes them. */
function importLogEntries(groupId: string, plan: ImportPlan, context: LogContext, userId: string): LogEntry[] {
  return [
    logEntry("group", groupId, "upsert", context),
    ...upsertEntries(
      "participant",
      plan.participants.map((participant) => participant.id),
      context,
    ),
    ...upsertEntries(
      "category",
      plan.categories.map((category) => category.id),
      context,
    ),
    ...plan.expenses.map((expense) => expenseLogEntry(expense, "upsert", context)),
    membershipLogEntry(userId, { op: "upsert", participantId: plan.importerParticipantId, role: "owner" }, context),
  ];
}

async function writeImportedGroup(
  scope: GroupWriteScope<undefined>,
  plan: ImportPlan,
  importer: Importer,
): Promise<void> {
  const { trx, groupId } = scope;
  const { userId, now } = importer;

  if (!(await insertNewGroup(scope, plan.settings, userId, now))) {
    throw new Error(`The new identifier ${groupId} of an imported group is already taken.`);
  }

  await insertParticipants(trx, groupId, plan.participants);
  await insertCategories(trx, groupId, plan.categories);
  await insertImportedExpenses(trx, groupId, plan.expenses, importer);
  await insertMembership(trx, {
    groupId,
    userId,
    participantId: plan.importerParticipantId,
    role: "owner",
    joinedAt: now,
  });

  await appendLogEntryBlock(trx, groupId, importLogEntries(groupId, plan, scope.log, userId));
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
  const group = await runGroupWrite(dependencies, {
    kind: "new",
    groupId,
    userId,
    now,
    work: async (scope) => {
      await writeImportedGroup(scope, plan, { userId, now });

      return await readMemberGroup(scope.trx, groupId, userId);
    },
  });

  log.debug("A group was imported.", {
    groupId,
    userId,
    participants: plan.participants.length,
    categories: plan.categories.length,
    expenses: plan.expenses.length,
  });

  return group;
}
