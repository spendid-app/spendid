import type { ServerLimits } from "@spendid/shared";
import type { Transaction } from "kysely";
import type { Database, Executor } from "../db/schema";
import type { AppliedDelete, AppliedUpsert } from "../models/mutations";
import type { Participant, ParticipantUpsert } from "../models/participants";
import { appendLogEntry } from "../repositories/change-log";
import {
  countParticipants,
  isParticipantInUse,
  isParticipantNameTaken,
  listParticipants,
  readParticipant,
} from "../repositories/participant-reads";
import type { StoredParticipant } from "../repositories/participant-reads";
import { deleteParticipant, insertParticipant, updateParticipant } from "../repositories/participant-writes";
import type { ParticipantChange } from "../repositories/participant-writes";
import { MutationRejection } from "../utils/errors";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

/** Limits that creating a participant respects. */
export type ParticipantLimits = Pick<ServerLimits, "participantsPerGroup">;

type ChangedField = keyof ParticipantChange;

function nameTakenRejection(): MutationRejection {
  return new MutationRejection("name_taken", "An active participant of the group already has this name.");
}

function changedFields(current: StoredParticipant, next: ParticipantChange): ChangedField[] {
  const fields: readonly (readonly [ChangedField, boolean])[] = [
    ["name", next.name !== current.name],
    ["archived", next.archived !== current.archived],
  ];

  return fields.filter(([, changed]) => changed).map(([field]) => field);
}

async function createParticipant(
  trx: Transaction<Database>,
  groupId: string,
  upsert: ParticipantUpsert,
  limits: ParticipantLimits,
  context: LogContext,
): Promise<AppliedUpsert> {
  if ((await countParticipants(trx, groupId)) >= limits.participantsPerGroup) {
    throw new MutationRejection("limit_reached", "The group already has the maximum number of participants.");
  }

  const archived = upsert.archived ?? false;

  if (!archived && (await isParticipantNameTaken(trx, groupId, upsert.name))) {
    throw nameTakenRejection();
  }

  await insertParticipant(trx, {
    id: upsert.entityId,
    groupId,
    name: upsert.name,
    archived,
  });

  const { seq } = await appendLogEntry(trx, groupId, logEntry("participant", upsert.entityId, "upsert", context));

  return {
    rev: 1,
    seq,
  };
}

async function changeParticipant(
  trx: Transaction<Database>,
  groupId: string,
  current: StoredParticipant,
  upsert: ParticipantUpsert,
  context: LogContext,
): Promise<AppliedUpsert> {
  const next: ParticipantChange = {
    name: upsert.name,
    archived: upsert.archived ?? current.archived,
  };

  if (current.anonymized && !next.archived) {
    throw new MutationRejection("invalid_reference", "An anonymized participant cannot be reactivated.");
  }

  if (!next.archived && (await isParticipantNameTaken(trx, groupId, next.name, upsert.entityId))) {
    throw nameTakenRejection();
  }

  await updateParticipant(trx, groupId, upsert.entityId, next);

  const { seq } = await appendLogEntry(
    trx,
    groupId,
    logEntry("participant", upsert.entityId, "upsert", context, { fields: changedFields(current, next) }),
  );

  return {
    rev: current.rev + 1,
    seq,
  };
}

/**
 * Applies a `participant.upsert`: creates, renames, archives or reactivates the participant, and writes its log row.
 *
 * Names are unique among the active participants of a group, case-insensitive: an archived participant may share
 * its name, but its reactivation is then refused. An anonymized participant stays archived for good; it may still be
 * renamed.
 *
 * @param trx - Transaction, or savepoint, of the mutation; the caller holds the group lock.
 * @param groupId - Group of the participant.
 * @param upsert - Validated participant, name and archive state.
 * @param limits - Limits of the instance.
 * @param context - Account behind the mutation, and time of the change.
 * @returns The new revision and the number of the log row.
 * @throws {MutationRejection} `limit_reached` when a creation exceeds the participants of the group, `name_taken`
 *   when an active participant has the name, `invalid_reference` when an anonymized participant is reactivated.
 */
export async function applyParticipantUpsert(
  trx: Transaction<Database>,
  groupId: string,
  upsert: ParticipantUpsert,
  limits: ParticipantLimits,
  context: LogContext,
): Promise<AppliedUpsert> {
  const current = await readParticipant(trx, groupId, upsert.entityId);

  if (current === undefined) {
    return await createParticipant(trx, groupId, upsert, limits, context);
  }

  return await changeParticipant(trx, groupId, current, upsert, context);
}

/**
 * Applies a `participant.delete`: deletes for good a participant that nothing uses, and writes its log row.
 *
 * A participant used by an expense, even a deleted one until its purge, or linked to a member's account cannot be
 * deleted: the client archives it instead. Deleting a participant that is already gone does nothing.
 *
 * @param trx - Transaction, or savepoint, of the mutation; the caller holds the group lock.
 * @param groupId - Group of the participant.
 * @param participantId - Participant to delete.
 * @param context - Account behind the mutation, and time of the change.
 * @returns The number of the log row, `null` when the participant was already gone.
 * @throws {MutationRejection} `participant_in_use` when an expense or a member uses the participant.
 */
export async function applyParticipantDelete(
  trx: Transaction<Database>,
  groupId: string,
  participantId: string,
  context: LogContext,
): Promise<AppliedDelete> {
  if ((await readParticipant(trx, groupId, participantId)) === undefined) {
    return { seq: null };
  }

  if (await isParticipantInUse(trx, groupId, participantId)) {
    throw new MutationRejection(
      "participant_in_use",
      "The participant is used by an expense or linked to a member, so it can only be archived.",
    );
  }

  await deleteParticipant(trx, groupId, participantId);

  const { seq } = await appendLogEntry(trx, groupId, logEntry("participant", participantId, "delete", context));

  return { seq };
}

/**
 * Reads the participants of a group, archived and anonymized ones included.
 *
 * @param groupId - Group whose participants are read; the caller checked that the account is a member.
 * @returns The participants, in the order of their names.
 */
export async function readGroupParticipants(executor: Executor, groupId: string): Promise<Participant[]> {
  return await listParticipants(executor, groupId);
}
