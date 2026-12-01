import type { Executor } from "../db/schema";
import { parseStoredMutationResult } from "../models/mutation-results";
import type { StoredMutationResult } from "../models/mutation-results";

/**
 * Reads the stored result of a mutation that a group already received.
 *
 * @param groupId - Group the mutation was sent to.
 * @param mutationId - Identifier the client gave the mutation.
 * @returns The result, or `undefined` when the group never stored one for this mutation.
 */
export async function findStoredResult(
  executor: Executor,
  groupId: string,
  mutationId: string,
): Promise<StoredMutationResult | undefined> {
  const row = await executor
    .selectFrom("applied_mutations")
    .select("result")
    .where("group_id", "=", groupId)
    .where("mutation_id", "=", mutationId)
    .executeTakeFirst();

  return row === undefined ? undefined : parseStoredMutationResult(row.result);
}

/**
 * Stores the result of a mutation, to answer it again when the client sends the mutation again.
 *
 * @param groupId - Group the mutation was sent to.
 * @param result - Result to store, under its mutation identifier.
 * @param appliedAt - Time of the batch, in milliseconds since the epoch, from which the purge counts.
 * @throws An error when the group already stored a result for this mutation.
 */
export async function insertStoredResult(
  executor: Executor,
  groupId: string,
  result: StoredMutationResult,
  appliedAt: number,
): Promise<void> {
  await executor
    .insertInto("applied_mutations")
    .values({
      group_id: groupId,
      mutation_id: result.mutationId,
      result: JSON.stringify(result),
      applied_at: appliedAt,
    })
    .execute();
}
