import { z } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { ActivityEntry, ActivityPage, ActivityParticipant, ActivityQuery } from "../models/activity";
import type { KnownValues } from "../models/client-version";
import type { GroupMembership } from "../models/memberships";
import { readLogBefore } from "../repositories/change-log-reads";
import type { LoggedChange } from "../repositories/change-log-reads";
import { readParticipantNames } from "../repositories/participant-reads";
import { createLogger } from "../utils/logger";
import { readActorParticipants } from "./activity-actors";
import type { ActorParticipantOf } from "./activity-actors";
import { EVERY_VALUE } from "./client-compatibility";
import { readMembership } from "./membership-access";

const log = createLogger("sync");

/** Summary of a log row, the JSON object its service wrote. */
const summarySchema = z.record(z.string(), z.unknown());

/** Fields of a summary that name a participant: of a membership, and the payer and payee of a reimbursement. */
const PARTICIPANT_SUMMARY_FIELDS = ["participantId", "payerId", "payeeId"] as const;

/** Entry of the log with its summary read, and the participants it names. */
type ReadEntry = {
  readonly entry: LoggedChange;
  /** Entity of the entry; the participant of the account for a membership. */
  readonly entityId: string;
  readonly summary: Record<string, unknown>;
  readonly actorId: string | undefined;
  readonly namedIds: readonly string[];
};

/** Lists the participants an entry names: those of its summary, then the participant of a participant entry. */
function namedParticipantIds(entry: LoggedChange, summary: Record<string, unknown>): string[] {
  const fromSummary = PARTICIPANT_SUMMARY_FIELDS.flatMap((field) => {
    const value = summary[field];

    return typeof value === "string" ? [value] : [];
  });

  return [...new Set([...fromSummary, ...(entry.entity === "participant" ? [entry.entityId] : [])])];
}

/**
 * Names the entity of an entry without an account.
 *
 * A membership is named by the participant of its account, which its summary names.
 *
 * @returns The identifier, or `undefined` for a membership whose summary names no participant.
 */
function entityIdOf(entry: LoggedChange, summary: Record<string, unknown>): string | undefined {
  if (entry.entity !== "membership") {
    return entry.entityId;
  }

  const participantId = summary["participantId"];

  return typeof participantId === "string" ? participantId : undefined;
}

function readEntry(entry: LoggedChange, actorParticipantOf: ActorParticipantOf): ReadEntry[] {
  const summary = summarySchema.parse(JSON.parse(entry.summary));
  const entityId = entityIdOf(entry, summary);

  if (entityId === undefined) {
    log.warning(`The membership entry ${entry.seq} of a group log names no participant: the activity leaves it out.`);

    return [];
  }

  return [
    {
      entry,
      entityId,
      summary,
      actorId: actorParticipantOf(entry),
      namedIds: namedParticipantIds(entry, summary),
    },
  ];
}

function toActivityEntry(read: ReadEntry, participants: ReadonlyMap<string, ActivityParticipant>): ActivityEntry {
  return {
    seq: read.entry.seq,
    entity: read.entry.entity,
    entityId: read.entityId,
    op: read.entry.op,
    actor: (read.actorId === undefined ? undefined : participants.get(read.actorId)) ?? null,
    participants: read.namedIds.flatMap((id) => participants.get(id) ?? []),
    summary: read.summary,
    at: new Date(read.entry.createdAt).toISOString(),
  };
}

/**
 * Reads one page of the activity of a group, backwards from an entry, newest first.
 *
 * The membership of the caller, the page and the participants it names are read in one read transaction, in a fixed
 * number of queries whatever the size of the page. Each entry carries its summary and names its actor and the
 * participants of its summary as they stand now, by name, so that a client shows it without the state of the group.
 * A deleted account reads as its anonymized participant, in the groups it had left too, unless another account was
 * linked to that participant since. No account identifier is served: a membership is named by its participant. The
 * activity reaches back to the creation of the group, whenever the reader joined. An entry of an entity kind that the
 * app does not know is left out; its number still moves `nextBefore` on.
 *
 * @param membership - Member who reads the activity, whose group is read.
 * @param query - Entry the page stops before, and the size of the page.
 * @param known - Values that the app that reads knows; every value by default.
 * @returns The page, and the `before` of the next one while older entries remain.
 * @throws {ApiError} `not_found` when the caller is no longer a member or the group no longer exists,
 *   `group_deleted` when the group was deleted.
 */
export async function readActivity(
  db: Kysely<Database>,
  membership: GroupMembership,
  query: ActivityQuery,
  known: KnownValues = EVERY_VALUE,
): Promise<ActivityPage> {
  const groupId = membership.group.id;

  return await readTransaction(db, async (trx) => {
    await readMembership(trx, membership.userId, groupId);

    const rows = await readLogBefore(trx, groupId, {
      beforeSeq: query.before,
      limit: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const visible = page.filter((entry) => known.entity(entry.entity));
    const actorParticipantOf = await readActorParticipants(trx, groupId, visible);
    const entries = visible.flatMap((entry) => readEntry(entry, actorParticipantOf));
    const participantIds = new Set(
      entries.flatMap((read) => [...(read.actorId === undefined ? [] : [read.actorId]), ...read.namedIds]),
    );
    const participants = new Map(
      (await readParticipantNames(trx, groupId, [...participantIds])).map((participant) => [
        participant.id,
        participant,
      ]),
    );
    const hasMore = rows.length > query.limit;

    log.debug("A page of the activity of a group is read.", {
      groupId,
      before: query.before,
      entries: entries.length,
      hasMore,
    });

    return {
      entries: entries.map((read) => toActivityEntry(read, participants)),
      nextBefore: hasMore ? (page.at(-1)?.seq ?? null) : null,
    };
  });
}
