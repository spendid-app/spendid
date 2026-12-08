import { randomInt } from "node:crypto";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import { lockGroup } from "../repositories/change-log";
import { clearExpenseAuthor } from "../repositories/expense-writes";
import type { LogEntry } from "../repositories/change-log";
import { findMemberLink, findOldestOtherMember } from "../repositories/membership-reads";
import { deleteMembership, setMemberRole } from "../repositories/membership-writes";
import { anonymizeParticipant, isNameUsedByAnyParticipant } from "../repositories/participant-anonymization";
import { announceLogAdvance, appendLogEntries, logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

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
 * Anonymizes a deleted account in one group within the transaction of the caller, under the group lock.
 *
 * The participant of the account stays, so that the balances do not change, but nothing of the account is left in
 * it: it is renamed `former-` followed by four random characters, drawn again while the group has a participant of
 * that name, then archived and flagged `anonymized`, and its revision goes up. The expenses the account created forget
 * their author, without a new revision or a log row. When the account was the owner,
 * ownership passes to the member who joined first, the smaller account identifier first among those who joined at
 * the same time. The membership of the account is then removed, and the log gets the rows of a job. Running it again
 * for an account that is no longer a member does nothing.
 *
 * @param trx - Write transaction of the caller, which commits or rolls it back and then announces the log advance.
 * @param groupId - Group of the account, deleted or not.
 * @param userId - Deleted account.
 * @param now - Time of the anonymization, in milliseconds since the epoch.
 * @param drawSuffix - Draws the random end of the new name; four random characters by default.
 * @returns The last log number written, or `undefined` when the account was not a member of the group.
 */
export async function anonymizeMemberIn(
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

  if (link === undefined) {
    return undefined;
  }

  const name = await drawFormerName(trx, groupId, drawSuffix);

  await anonymizeParticipant(trx, groupId, link.participantId, name);
  await clearExpenseAuthor(trx, groupId, userId);

  const ownership = link.role === "owner" ? await passOwnership(trx, groupId, userId, context) : [];

  await deleteMembership(trx, groupId, userId);

  return await appendLogEntries(trx, groupId, [
    logEntry("participant", link.participantId, "upsert", context, {
      fields: ["name", "archived", "anonymized"],
    }),
    ...ownership,
    logEntry("membership", userId, "delete", context, { participantId: link.participantId }),
  ]);
}

/**
 * Anonymizes a deleted account in one group, in a transaction of its own, as {@link anonymizeMemberIn} does.
 *
 * @param groupId - Group of the account.
 * @param userId - Deleted account.
 * @param now - Time of the anonymization, in milliseconds since the epoch.
 * @param onGroupLogAdvanced - Told after the commit when the account was a member.
 * @param drawSuffix - Draws the random end of the new name; four random characters by default.
 * @returns Whether the account was a member of the group and has been anonymized in it.
 */
export async function anonymizeMember(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  now: number,
  onGroupLogAdvanced: GroupLogListener,
  drawSuffix: SuffixDraw = drawFormerSuffix,
): Promise<boolean> {
  const lastSeq = await writeTransaction(
    db,
    async (trx) => await anonymizeMemberIn(trx, groupId, userId, now, drawSuffix),
  );

  announceLogAdvance(onGroupLogAdvanced, groupId, lastSeq);

  return lastSeq !== undefined;
}
