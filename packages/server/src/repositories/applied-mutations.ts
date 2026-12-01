import type { Executor } from "../db/schema";
import { parseStoredMutationResult } from "../models/mutation-results";
import type { StoredMutation } from "../models/mutation-results";

/**
 * Reads the stored result of a mutation that a group already received, with the digest of that mutation.
 *
 * @param groupId - Group the mutation was sent to.
 * @param mutationId - Identifier the client gave the mutation.
 * @returns The stored result, or `undefined` when the group never stored one for this mutation.
 */
export async function findStoredMutation(
  executor: Executor,
  groupId: string,
  mutationId: string,
): Promise<StoredMutation | undefined> {
  const row = await executor
    .selectFrom("applied_mutations")
    .select(["result", "request_digest"])
    .where("group_id", "=", groupId)
    .where("mutation_id", "=", mutationId)
    .executeTakeFirst();

  return row === undefined
    ? undefined
    : {
        result: parseStoredMutationResult(row.result),
        requestDigest: row.request_digest,
      };
}

/**
 * Stores the result of a mutation, to answer it again when the client sends the mutation again.
 *
 * @param groupId - Group the mutation was sent to.
 * @param stored - Result to store, under its mutation identifier, with the digest of the mutation.
 * @param appliedAt - Time of the batch, in milliseconds since the epoch, from which the purge counts.
 * @throws An error when the group already stored a result for this mutation.
 */
export async function insertStoredMutation(
  executor: Executor,
  groupId: string,
  stored: StoredMutation,
  appliedAt: number,
): Promise<void> {
  await executor
    .insertInto("applied_mutations")
    .values({
      group_id: groupId,
      mutation_id: stored.result.mutationId,
      result: JSON.stringify(stored.result),
      request_digest: stored.requestDigest,
      applied_at: appliedAt,
    })
    .execute();
}
