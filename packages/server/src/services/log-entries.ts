import type { Transaction } from "kysely";
import type { Database } from "../db/schema";
import { appendLogEntry } from "../repositories/change-log";
import type { LogEntry } from "../repositories/change-log";

/** Who makes a write of a group log, and when. */
export type LogContext = {
  /** Account behind the write, `null` for a job. */
  readonly actorUserId: string | null;
  /** Milliseconds since the epoch. */
  readonly now: number;
};

type LogSummaryValue = string | null | readonly string[];

/**
 * What the activity feed keeps of one log row: identifiers and the names of changed fields.
 *
 * The log is kept in full, so a summary never holds a participant or account name: the activity names participants as
 * they stand now, and deleting an account leaves nothing of it in the log.
 */
export type LogSummary = Readonly<Record<string, LogSummaryValue>>;

/**
 * Builds a row of a group log.
 *
 * @param entity - Kind of the entity the row is about.
 * @param entityId - Entity the row is about; the account for a membership.
 * @param op - Whether the entity was written or deleted.
 * @param context - Actor and time of the write.
 * @param summary - Content for the activity feed, empty by default.
 * @returns The row, for the log helper to number and write.
 */
export function logEntry(
  entity: LogEntry["entity"],
  entityId: string,
  op: LogEntry["op"],
  context: LogContext,
  summary: LogSummary = {},
): LogEntry {
  return {
    entity,
    entityId,
    op,
    actorUserId: context.actorUserId,
    summary: JSON.stringify(summary),
    createdAt: context.now,
  };
}

/**
 * Writes rows of a group log one after the other, so that their numbers follow their order.
 *
 * @param trx - Write transaction of the caller, which already holds the group lock.
 * @param groupId - Group whose log gets the rows.
 * @param entries - Rows to write, in order.
 * @returns The number of the last row written, `undefined` when there was none.
 */
export async function appendLogEntries(
  trx: Transaction<Database>,
  groupId: string,
  entries: readonly LogEntry[],
): Promise<number | undefined> {
  return await entries.reduce<Promise<number | undefined>>(async function appendAfter(
    previous,
    entry,
  ): Promise<number | undefined> {
    await previous;

    return (await appendLogEntry(trx, groupId, entry)).seq;
  }, Promise.resolve(undefined));
}

/** Listener of the group logs for a caller that has nobody to tell. */
export function ignoreLogAdvance(): void {
  // Clients learn of a write at their next synchronization all the same.
}
