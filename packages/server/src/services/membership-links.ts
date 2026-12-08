import { z } from "@hono/zod-openapi";
import type { Executor } from "../db/schema";
import { readGroupMembershipRows } from "../repositories/change-log-reads";
import type { MembershipLogRow } from "../repositories/change-log-reads";

/** Summary of a `membership` row: every one names the participant of its account. */
const membershipSummarySchema = z.object({ participantId: z.string() }).loose();

/**
 * Reads the participant that a `membership` row of a group log links its account to.
 *
 * @param row - Row of the log.
 * @returns The participant, or `undefined` when the summary of the row names none.
 */
export function linkedParticipantOf(row: MembershipLogRow): string | undefined {
  return membershipSummarySchema.safeParse(JSON.parse(row.summary)).data?.participantId;
}

/**
 * Lists the participants of a group that an account was the last to be linked to, as the group log tells it.
 *
 * Memberships only keep the current links, so the log is what remembers that an account held a participant before it
 * left or was removed. A participant that another account was linked to since is not listed, even once that account
 * left too.
 *
 * @param groupId - Group of the log.
 * @param userId - Account to look for.
 * @returns The participants, those deleted since included.
 */
export async function listParticipantsLastLinkedTo(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<string[]> {
  const rows = await readGroupMembershipRows(executor, groupId);
  const lastAccounts = new Map(rows.map((row) => [linkedParticipantOf(row), row.userId]));

  return [...lastAccounts].flatMap(([participantId, accountId]) =>
    participantId !== undefined && accountId === userId ? [participantId] : [],
  );
}
