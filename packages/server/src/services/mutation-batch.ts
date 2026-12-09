import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { KnownValues } from "../models/client-version";
import type { GroupLogListener } from "../models/group-log";
import type { GroupMembership } from "../models/memberships";
import type { MutationResult } from "../models/mutation-results";
import type { MutationEnvelope } from "../models/mutations";
import { createLogger } from "../utils/logger";
import type { Clock } from "../utils/time";
import type { BatchContext, MutationLimits } from "./batch-context";
import { applyBatchMutation } from "./batch-mutation";
import { EVERY_VALUE, mutationResultsForClient } from "./client-compatibility";
import { runGroupWrite } from "./group-writes";

const log = createLogger("sync");

/** What applying a batch of mutations needs from the server. */
export type MutationBatchDependencies = {
  readonly db: Kysely<Database>;
  /** Clock of the timestamps written. */
  readonly now: Clock;
  readonly limits: MutationLimits;
  /** Told after the commit when the batch wrote to the log of the group. */
  readonly onGroupLogAdvanced: GroupLogListener;
};

/** Applies the mutations one after the other: each one reads what the ones before it wrote, in the same transaction. */
async function applyInOrder(batch: BatchContext, envelopes: readonly MutationEnvelope[]): Promise<MutationResult[]> {
  const results: MutationResult[] = [];

  for (const envelope of envelopes) {
    // oxlint-disable-next-line no-await-in-loop -- the savepoints of one transaction run one after the other
    results.push(await applyBatchMutation(batch, envelope));
  }

  return results;
}

function countByStatus(results: readonly MutationResult[]): Record<string, number> {
  return {
    applied: results.filter((result) => result.status === "applied").length,
    conflicts: results.filter((result) => result.status === "conflict").length,
    rejected: results.filter((result) => result.status === "rejected").length,
    replayed: results.filter((result) => result.replayed).length,
  };
}

/**
 * Applies a batch of mutations to a group, in one transaction and in the order of the batch.
 *
 * The batch is one write of the group by a member ({@link runGroupWrite}). Each mutation runs in its own savepoint, so
 * that a rejected one is undone alone and consumes no number.
 *
 * @param dependencies - Database, clock, limits and listener of the log.
 * @param membership - Membership of the caller, as the membership check read it.
 * @param envelopes - Mutations as the client sent them, whose identifiers and types the route checked.
 * @param known - Values that the app that sent the batch knows; every value by default.
 * @returns One result per mutation, in the order of the batch.
 * @throws {ApiError} `group_deleted` or `not_found` when the group was deleted, or the caller removed from it, before
 *   the lock.
 */
export async function applyMutationBatch(
  dependencies: MutationBatchDependencies,
  membership: GroupMembership,
  envelopes: readonly MutationEnvelope[],
  known: KnownValues = EVERY_VALUE,
): Promise<MutationResult[]> {
  const groupId = membership.group.id;
  const results = await runGroupWrite(dependencies, {
    kind: "member",
    membership,
    now: dependencies.now(),
    work: async (scope) =>
      await applyInOrder(
        {
          trx: scope.trx,
          membership,
          groupId,
          userId: membership.userId,
          limits: dependencies.limits,
          log: scope.log,
          refusedCreations: new Set(),
        },
        envelopes,
      ),
  });

  log.debug("The batch of mutations is committed.", {
    groupId,
    ...countByStatus(results),
  });

  return mutationResultsForClient(results, known);
}
