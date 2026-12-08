import { z } from "@hono/zod-openapi";
import type { Executor } from "../db/schema";
import { readMembershipRows } from "../repositories/change-log-reads";
import type { LoggedChange, MembershipLogRow } from "../repositories/change-log-reads";

/** Participant an account was linked to, from one `membership` row of the log on. */
type ParticipantLink = {
  readonly seq: number;
  readonly participantId: string;
  /** Whether the account is a member from the row on: `false` from the row of its leaving or removal. */
  readonly member: boolean;
};

/** Finds the participant of the account behind an entry of the log, `undefined` for a job. */
export type ActorParticipantOf = (entry: LoggedChange) => string | undefined;

/** Summary of a `membership` row: every one names the participant of its account. */
const membershipSummarySchema = z.object({ participantId: z.string() }).loose();

function toLink(row: MembershipLogRow): ParticipantLink | undefined {
  const summary = membershipSummarySchema.safeParse(JSON.parse(row.summary));

  return summary.success
    ? {
        seq: row.seq,
        participantId: summary.data.participantId,
        member: row.op === "upsert",
      }
    : undefined;
}

/**
 * Picks the participant an account was linked to at the time of an entry.
 *
 * The last link written up to the entry counts while the account was a member then, the row of its leaving included.
 * An account that was not a member yet, or no longer, writes only the rows that a join writes before its membership:
 * the creation of a group, or of the participant it joins with. Such an entry takes the next link of the account.
 *
 * @param links - Links of the account, in the order of their numbers.
 * @param seq - Number of the entry.
 */
function linkAt(links: readonly ParticipantLink[], seq: number): string | undefined {
  const current = links.findLast((link) => link.seq <= seq);

  if (current !== undefined && (current.member || current.seq === seq)) {
    return current.participantId;
  }

  return (links.find((link) => link.seq > seq) ?? current)?.participantId;
}

/**
 * Reads, in one query, the participant linked to each account behind entries of a group log.
 *
 * It reads the `membership` rows of the log rather than the memberships, so that an account that left the group, or
 * was deleted and anonymized since, still reads as the participant it was linked to.
 *
 * @param groupId - Group of the log.
 * @param entries - Entries whose actors are read.
 * @returns The finder of the participant of the actor of each of these entries.
 */
export async function readActorParticipants(
  executor: Executor,
  groupId: string,
  entries: readonly LoggedChange[],
): Promise<ActorParticipantOf> {
  const actorIds = [...new Set(entries.flatMap((entry) => (entry.actorUserId === null ? [] : [entry.actorUserId])))];
  const rows = await readMembershipRows(executor, groupId, actorIds);
  const linksByAccount = new Map(
    Array.from(
      Map.groupBy(rows, (row) => row.userId),
      ([userId, accountRows]) => [userId, accountRows.flatMap((row) => toLink(row) ?? [])],
    ),
  );

  return function actorParticipantOf(entry: LoggedChange): string | undefined {
    if (entry.actorUserId === null) {
      return undefined;
    }

    return linkAt(linksByAccount.get(entry.actorUserId) ?? [], entry.seq);
  };
}
