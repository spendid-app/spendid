import { randomInt } from "node:crypto";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { MemberLink } from "../models/memberships";
import { lockGroup } from "../repositories/change-log";
import type { LogEntry } from "../repositories/change-log";
import { findMemberLink, findOldestOtherMember } from "../repositories/membership-reads";
import { deleteMembership, setMemberRole } from "../repositories/membership-writes";
import { anonymizeParticipant, isNameUsedByAnyParticipant } from "../repositories/participant-anonymization";
import { readParticipantNames } from "../repositories/participant-reads";
import { mapInSequence } from "../utils/sequence";
import { announceLogAdvance, appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";
import { listParticipantsLastLinkedTo } from "./membership-links";

/** Start of the name of an anonymized participant, which clients show as a translated "Former member". */
const FORMER_NAME_PREFIX = "former-";

/** Characters of the random end of the name of an anonymized participant. */
const FORMER_NAME_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Length of the random end of the name of an anonymized participant. */
const FORMER_NAME_SUFFIX_LENGTH = 4;

/** Draws allowed before giving up on a name: far more than a group of the largest size ever needs. */
const MAX_FORMER_NAME_DRAWS = 100;

/** Draws the random end of the name of an anonymized participant. */
export type SuffixDraw = () => string;

/**
 * Draws four random lowercase letters or digits, the end of the name of an anonymized participant.
 *
 * @returns The characters, such as `7k2q`.
 */
export function drawFormerSuffix(): string {
  return Array.from(
    { length: FORMER_NAME_SUFFIX_LENGTH },
    () => FORMER_NAME_ALPHABET[randomInt(FORMER_NAME_ALPHABET.length)],
  ).join("");
}

/** Draws a name that no participant of the group has, archived ones included, drawing again while it is taken. */
async function drawFormerName(
  trx: Transaction<Database>,
  groupId: string,
  drawSuffix: SuffixDraw,
  drawsLeft: number = MAX_FORMER_NAME_DRAWS,
): Promise<string> {
  const name = `${FORMER_NAME_PREFIX}${drawSuffix()}`;

  if (!(await isNameUsedByAnyParticipant(trx, groupId, name))) {
    return name;
  }

  if (drawsLeft <= 1) {
    throw new Error(`No free name for an anonymized participant of the group ${groupId} was drawn.`);
  }

  return await drawFormerName(trx, groupId, drawSuffix, drawsLeft - 1);
}

/** Passes ownership to the oldest other member, if any, and returns the log row of that change. */
async function passOwnership(
  trx: Transaction<Database>,
  groupId: string,
  formerOwnerId: string,
  context: LogContext,
): Promise<LogEntry[]> {
  const heir = await findOldestOtherMember(trx, groupId, formerOwnerId);

  if (heir === undefined) {
    return [];
  }

  await setMemberRole(trx, groupId, heir.userId, "owner");

  return [
    logEntry("membership", heir.userId, "upsert", context, {
      participantId: heir.participantId,
      role: "owner",
    }),
  ];
}

/**
 * Lists the participants to anonymize for an account: the one it holds, and those no other account held since it did.
 *
 * One that was deleted or already anonymized is left out.
 */
async function listParticipantsToAnonymize(
  trx: Transaction<Database>,
  groupId: string,
  userId: string,
  link: MemberLink | undefined,
): Promise<string[]> {
  const participantIds = new Set(await listParticipantsLastLinkedTo(trx, groupId, userId));

  if (link !== undefined) {
    participantIds.add(link.participantId);
  }

  const participants = await readParticipantNames(trx, groupId, [...participantIds]);

  return participants.flatMap((participant) => (participant.anonymized ? [] : [participant.id]));
}

/** Gives each participant a neutral name of its own, one after the other, and returns the log rows of those changes. */
async function anonymizeParticipants(
  trx: Transaction<Database>,
  groupId: string,
  participantIds: readonly string[],
  context: LogContext,
  drawSuffix: SuffixDraw,
): Promise<LogEntry[]> {
  return await mapInSequence(participantIds, async (participantId) => {
    await anonymizeParticipant(trx, groupId, participantId, await drawFormerName(trx, groupId, drawSuffix));

    return logEntry("participant", participantId, "upsert", context, { fields: ["name", "archived", "anonymized"] });
  });
}

/** Removes the membership of an account, passing its ownership on, and returns the log rows of those changes. */
async function removeMembership(
  trx: Transaction<Database>,
  groupId: string,
  userId: string,
  link: MemberLink,
  context: LogContext,
): Promise<LogEntry[]> {
  const ownership = link.role === "owner" ? await passOwnership(trx, groupId, userId, context) : [];

  await deleteMembership(trx, groupId, userId);

  return [...ownership, logEntry("membership", userId, "delete", context, { participantId: link.participantId })];
}

/**
 * Anonymizes a deleted account in one group within the transaction of the caller, under the group lock.
 *
 * The participants of the account stay, so that the balances do not change, but nothing of the account is left in
 * them: the one it is linked to, and those it left or was removed from that no other account was linked to since, are
 * each renamed `former-` followed by four random characters, drawn again while the group has a participant of that
 * name, then archived and flagged `anonymized`, and their revision goes up. When the account is a member, its
 * membership is removed, and its ownership first passes to the member who joined first, the smaller account identifier
 * first among those who joined at the same time. The log gets the rows of a job. Running it again does nothing.
 *
 * @param trx - Write transaction of the caller, which commits or rolls it back and then announces the log advance.
 * @param groupId - Group that the account belongs or belonged to, deleted or not.
 * @param userId - Deleted account.
 * @param now - Time of the anonymization, in milliseconds since the epoch.
 * @param drawSuffix - Draws the random end of each new name; four random characters by default.
 * @returns The last log number written, or `undefined` when the group had nothing of the account to change.
 */
export async function anonymizeAccountIn(
  trx: Transaction<Database>,
  groupId: string,
  userId: string,
  now: number,
  drawSuffix: SuffixDraw = drawFormerSuffix,
): Promise<number | undefined> {
  const context: LogContext = {
    actorUserId: null,
    now,
  };

  await lockGroup(trx, groupId);

  const link = await findMemberLink(trx, groupId, userId);
  const participantIds = await listParticipantsToAnonymize(trx, groupId, userId, link);
  const participantEntries = await anonymizeParticipants(trx, groupId, participantIds, context, drawSuffix);
  const membershipEntries = link === undefined ? [] : await removeMembership(trx, groupId, userId, link, context);

  return await appendLogEntries(trx, groupId, [...participantEntries, ...membershipEntries]);
}

/**
 * Anonymizes a deleted account in one group, in a transaction of its own, as {@link anonymizeAccountIn} does.
 *
 * @param groupId - Group that the account belongs or belonged to.
 * @param userId - Deleted account.
 * @param now - Time of the anonymization, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit when something changed.
 * @param drawSuffix - Draws the random end of each new name; four random characters by default.
 * @returns Whether the group had something of the account, which is now anonymized.
 */
export async function anonymizeAccount(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
  drawSuffix: SuffixDraw = drawFormerSuffix,
): Promise<boolean> {
  const lastSeq = await writeTransaction(
    db,
    async (trx) => await anonymizeAccountIn(trx, groupId, userId, now, drawSuffix),
  );

  announceLogAdvance(onGroupLogAdvanced, groupId, lastSeq);

  return lastSeq !== undefined;
}
