import type { Kysely, Transaction } from "kysely";
import type { Database } from "../../src/db/schema";
import { writeTransaction } from "../../src/db/transaction";
import { lockGroup } from "../../src/repositories/change-log";
import type { LogContext } from "../../src/services/groups/log-entries";
import { nameKey } from "../../src/utils/names";

/** Time of the rows written by the fixtures and of the mutations of the tests, in milliseconds since the epoch. */
export const FIXTURE_NOW = 1_764_000_000_000;

/** Account behind the mutations of the tests. */
export const FIXTURE_ACTOR_ID = "0190a5c0-0000-7000-8000-00000000a001";

/** Actor and time of the mutations of the tests. */
export const FIXTURE_CONTEXT: LogContext = { actorUserId: FIXTURE_ACTOR_ID, now: FIXTURE_NOW };

/** Participant row to write, active unless told otherwise. */
export type ParticipantRow = {
  readonly id: string;
  readonly name: string;
  readonly archived?: boolean;
};

/** Expense row to write, with one payer who also owes the whole amount unless shares are given. */
export type ExpenseRow = {
  readonly id: string;
  readonly payerId: string;
  /** Participants who owe a share; the payer alone when left out. */
  readonly sharerIds?: readonly string[];
  readonly categoryId?: string | null;
  readonly deletedAt?: number | null;
};

const EXPENSE_AMOUNT = 3000;

/**
 * Writes a group without members, log or categories, straight into the database.
 *
 * @param db - Migrated test database.
 * @param groupId - Identifier of the group.
 * @param currency - ISO 4217 code of the currency of the group.
 */
export async function insertBareGroup(db: Kysely<Database>, groupId: string, currency = "EUR"): Promise<void> {
  await db
    .insertInto("groups")
    .values({ id: groupId, title: "Trip", currency, join_token: groupId, created_at: FIXTURE_NOW })
    .execute();
}

/**
 * Writes a participant straight into the database.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the participant.
 * @param participant - Participant to write.
 */
export async function insertParticipantRow(
  db: Kysely<Database>,
  groupId: string,
  participant: ParticipantRow,
): Promise<void> {
  await db
    .insertInto("participants")
    .values({
      id: participant.id,
      group_id: groupId,
      name: participant.name,
      name_key: nameKey(participant.name),
      archived: participant.archived ?? false,
    })
    .execute();
}

/**
 * Writes a participant under the next identifier of a sequence.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the participant.
 * @param participant - Participant to write, but its identifier.
 * @param nextId - Sequence of identifiers of the test file.
 * @returns The identifier of the participant.
 */
export async function insertNewParticipant(
  db: Kysely<Database>,
  groupId: string,
  participant: Omit<ParticipantRow, "id">,
  nextId: () => string,
): Promise<string> {
  const id = nextId();

  await insertParticipantRow(db, groupId, { ...participant, id });

  return id;
}

/**
 * Writes a category straight into the database.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the category.
 * @param id - Identifier of the category.
 * @param name - Name of the category.
 * @param position - Place of the category in the list of the group.
 */
export async function insertCategoryRow(
  db: Kysely<Database>,
  groupId: string,
  id: string,
  name: string,
  position = 0,
): Promise<void> {
  await db
    .insertInto("categories")
    .values({ id, group_id: groupId, name, name_key: nameKey(name), icon: "🛒", position })
    .execute();
}

/**
 * Writes an expense with its payer and its even shares straight into the database.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the expense.
 * @param expense - Expense to write.
 */
export async function insertExpenseRow(db: Kysely<Database>, groupId: string, expense: ExpenseRow): Promise<void> {
  const sharerIds = expense.sharerIds ?? [expense.payerId];
  const share = EXPENSE_AMOUNT / sharerIds.length;

  await db
    .insertInto("expenses")
    .values({
      id: expense.id,
      group_id: groupId,
      type: "expense",
      title: "Dinner",
      amount: EXPENSE_AMOUNT,
      spent_at: "2026-05-01",
      category_id: expense.categoryId ?? null,
      split_method: "even",
      created_at: FIXTURE_NOW,
      updated_at: FIXTURE_NOW,
      deleted_at: expense.deletedAt ?? null,
    })
    .execute();
  await db
    .insertInto("expense_payers")
    .values({ expense_id: expense.id, group_id: groupId, participant_id: expense.payerId, amount: EXPENSE_AMOUNT })
    .execute();
  await db
    .insertInto("expense_shares")
    .values(
      sharerIds.map((participantId) => ({
        expense_id: expense.id,
        group_id: groupId,
        participant_id: participantId,
        amount: share,
      })),
    )
    .execute();
}

/**
 * Writes an account and links it to a participant as a member of its group.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the participant.
 * @param participantId - Participant the account is linked to.
 * @param userId - Identifier of the account.
 */
export async function linkMember(
  db: Kysely<Database>,
  groupId: string,
  participantId: string,
  userId: string,
): Promise<void> {
  const nowIso = new Date(FIXTURE_NOW).toISOString();

  await db
    .insertInto("users")
    .values({
      id: userId,
      display_name: "Member",
      email: `${userId}@example.org`,
      email_verified: false,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .execute();
  await db
    .insertInto("memberships")
    .values({ group_id: groupId, participant_id: participantId, user_id: userId, joined_at: FIXTURE_NOW })
    .execute();
}

/**
 * Runs a mutation as the batch does: in a write transaction that first takes the group lock.
 *
 * @param db - Migrated test database.
 * @param groupId - Group of the mutation.
 * @param mutation - Mutation to apply in the transaction.
 * @returns What the mutation returns, once committed.
 */
export async function applyLocked<Result>(
  db: Kysely<Database>,
  groupId: string,
  mutation: (trx: Transaction<Database>) => Promise<Result>,
): Promise<Result> {
  return await writeTransaction(db, async (trx) => {
    await lockGroup(trx, groupId);

    return await mutation(trx);
  });
}
