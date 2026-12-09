import { z } from "@hono/zod-openapi";
import type { Transaction } from "kysely";
import type { Database } from "../db/schema";
import { appendLogEntryBlock } from "../repositories/change-log";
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

/** Summary of a log row, the JSON object its service wrote. */
const logSummarySchema = z.record(z.string(), z.unknown());

/**
 * Reads the summary of a log row back.
 *
 * @param summary - JSON text of the row, as {@link logEntry} wrote it.
 * @returns The summary object.
 */
export function parseLogSummary(summary: string): Record<string, unknown> {
  return logSummarySchema.parse(JSON.parse(summary));
}

/**
 * Writes rows of a group log under consecutive numbers that follow their order.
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
  return await appendLogEntryBlock(trx, groupId, entries);
}

/**
 * Names the fields of an entity that a write changes.
 *
 * @param checks - Each field with whether its new value differs from the stored one.
 * @returns The names of the changed fields, in the order of the checks.
 */
export function changedKeys<Key extends string>(checks: readonly (readonly [Key, boolean])[]): Key[] {
  return checks.filter(([, changed]) => changed).map(([key]) => key);
}

/** Listener of the group logs for a caller that has nobody to tell. */
export function ignoreLogAdvance(): void {
  // Clients learn of a write at their next synchronization all the same.
}
