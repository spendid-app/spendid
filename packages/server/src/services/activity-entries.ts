import { z } from "@hono/zod-openapi";
import type { ActivityEntry, ActivityParticipant } from "../models/activity";
import type { LoggedChange } from "../repositories/change-log-reads";
import { createLogger } from "../utils/logger";
import type { ActorParticipantOf } from "./activity-actors";

const log = createLogger("sync");

/** Summary of a log row, the JSON object its service wrote. */
const summarySchema = z.record(z.string(), z.unknown());

/** Fields of a summary that name a participant: of a membership, and the payer and payee of a reimbursement. */
const PARTICIPANT_SUMMARY_FIELDS = ["participantId", "payerId", "payeeId"] as const;

/** Entry of the log with its summary read, and the participants it names. */
export type ReadEntry = {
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

/**
 * Reads the summary of a log row and finds the participants it names.
 *
 * @param actorParticipantOf - Finder of the participant of the actor of an entry of the same group.
 * @returns The entry, or none for a membership whose summary names no participant, which the activity leaves out.
 */
export function readEntry(entry: LoggedChange, actorParticipantOf: ActorParticipantOf): ReadEntry[] {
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

/**
 * Lists the participants that some entries of one group name, their actors included, each once.
 *
 * @param entries - Entries of the same group.
 */
export function namedParticipantIdsOf(entries: readonly ReadEntry[]): string[] {
  return [
    ...new Set(entries.flatMap((read) => [...(read.actorId === undefined ? [] : [read.actorId]), ...read.namedIds])),
  ];
}

/**
 * Writes an entry of the activity, naming its participants as they stand now.
 *
 * @param participants - Participants of the group of the entry, by identifier; one missing is left out.
 */
export function toActivityEntry(
  read: ReadEntry,
  participants: ReadonlyMap<string, ActivityParticipant>,
): ActivityEntry {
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
