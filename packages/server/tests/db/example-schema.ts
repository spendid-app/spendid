import { sql } from "kysely";
import type { Generated, Kysely, Transaction } from "kysely";
import type { Migration } from "kysely/migration";

type GroupsTable = {
  id: string;
  /** Number of the last log entry of the group, incremented under the row lock. */
  change_seq: Generated<number>;
};

type ChangeLogTable = {
  group_id: string;
  /** Number of the entry, contiguous within the group. */
  seq: number;
  created_at: number;
};

type AppliedMutationsTable = {
  group_id: string;
  mutation_id: string;
  /** Number of the log entry the mutation wrote, returned again when it is replayed. */
  seq: number;
};

/** Schema created by the example migration, written by hand as Kysely expects it. */
export type ExampleSchema = {
  groups: GroupsTable;
  change_log: ChangeLogTable;
  applied_mutations: AppliedMutationsTable;
};

/** Result of one mutation of an example batch. */
export type ExampleMutationResult = {
  readonly mutationId: string;
  /** Number of the log entry written when the mutation was first applied. */
  readonly seq: number;
  /** Whether the mutation had already been applied, so this batch wrote nothing for it. */
  readonly replayed: boolean;
};

/**
 * Example migration, portable to PostgreSQL and SQLite.
 *
 * Identifiers are `text`, counters and timestamps `bigint`, and the primary keys make a duplicate log number or a
 * mutation applied twice fail instead of being written.
 */
export const exampleMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("groups")
      .addColumn("id", "text", (column) => column.primaryKey())
      .addColumn("change_seq", "bigint", (column) => column.notNull().defaultTo(0))
      .execute();
    await db.schema
      .createTable("change_log")
      .addColumn("group_id", "text", (column) => column.notNull().references("groups.id"))
      .addColumn("seq", "bigint", (column) => column.notNull())
      .addColumn("created_at", "bigint", (column) => column.notNull())
      .addPrimaryKeyConstraint("change_log_pkey", ["group_id", "seq"])
      .execute();
    await db.schema
      .createTable("applied_mutations")
      .addColumn("group_id", "text", (column) => column.notNull().references("groups.id"))
      .addColumn("mutation_id", "text", (column) => column.notNull())
      .addColumn("seq", "bigint", (column) => column.notNull())
      .addPrimaryKeyConstraint("applied_mutations_pkey", ["group_id", "mutation_id"])
      .execute();
  },
  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("applied_mutations").execute();
    await db.schema.dropTable("change_log").execute();
    await db.schema.dropTable("groups").execute();
  },
};

/**
 * Takes the write lock of a group without consuming a log number, before any read of the transaction.
 *
 * On PostgreSQL the row stays locked until the end of the transaction, so every later read of the transaction sees
 * the writes of the batches committed before it.
 */
async function lockGroup(trx: Transaction<ExampleSchema>, groupId: string): Promise<void> {
  await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq` })
    .where("id", "=", groupId)
    .execute();
}

async function writeLogEntry(trx: Transaction<ExampleSchema>, groupId: string): Promise<number> {
  const { change_seq: seq } = await trx
    .updateTable("groups")
    .set({ change_seq: sql<number>`change_seq + 1` })
    .where("id", "=", groupId)
    .returning("change_seq")
    .executeTakeFirstOrThrow();

  await trx
    .insertInto("change_log")
    .values({
      group_id: groupId,
      seq,
      created_at: Date.now(),
    })
    .execute();

  return seq;
}

/**
 * Writes one log entry of a group in a transaction of its own, the way a batch of one mutation does.
 *
 * The group lock is taken first, then the transaction reads, as a mutation checks its idempotency key before writing.
 * The number comes from `RETURNING`, never from that read.
 *
 * @param trx - Write transaction.
 * @param groupId - Group to write to.
 * @returns The number of the new entry.
 */
export async function appendLogEntry(trx: Transaction<ExampleSchema>, groupId: string): Promise<number> {
  await lockGroup(trx, groupId);
  await trx.selectFrom("change_log").select("seq").where("group_id", "=", groupId).execute();

  return writeLogEntry(trx, groupId);
}

async function applyMutation(
  trx: Transaction<ExampleSchema>,
  groupId: string,
  mutationId: string,
): Promise<ExampleMutationResult> {
  const stored = await trx
    .selectFrom("applied_mutations")
    .select("seq")
    .where("group_id", "=", groupId)
    .where("mutation_id", "=", mutationId)
    .executeTakeFirst();

  if (stored !== undefined) {
    return {
      mutationId,
      seq: stored.seq,
      replayed: true,
    };
  }

  const seq = await writeLogEntry(trx, groupId);

  await trx
    .insertInto("applied_mutations")
    .values({
      group_id: groupId,
      mutation_id: mutationId,
      seq,
    })
    .execute();

  return {
    mutationId,
    seq,
    replayed: false,
  };
}

async function applyInOrder(
  trx: Transaction<ExampleSchema>,
  groupId: string,
  mutationIds: readonly string[],
  results: readonly ExampleMutationResult[],
): Promise<ExampleMutationResult[]> {
  const [mutationId, ...rest] = mutationIds;

  if (mutationId === undefined) {
    return [...results];
  }

  const result = await applyMutation(trx, groupId, mutationId);

  return applyInOrder(trx, groupId, rest, [...results, result]);
}

/**
 * Applies a batch of mutations that each write one log entry, in the order of a real batch.
 *
 * The group lock comes first, then each mutation looks up its identifier, writes its entry and stores its result.
 * A mutation already applied is replayed and consumes no number.
 *
 * @param trx - Write transaction holding the whole batch.
 * @param groupId - Group to write to.
 * @param mutationIds - Identifiers of the mutations, in sending order.
 * @returns One result per mutation, in order.
 */
export async function applyBatch(
  trx: Transaction<ExampleSchema>,
  groupId: string,
  mutationIds: readonly string[],
): Promise<ExampleMutationResult[]> {
  await lockGroup(trx, groupId);

  return applyInOrder(trx, groupId, mutationIds, []);
}
