import type { Expense, MutationResult } from "@spendid/client";
import type { LocalDatabase } from "./database";
import { nameInMutation, nameInVersion } from "./entityNames";
import { isDeletion } from "./mutations";
import type { RefusalDetail } from "./notices";
import type { RefusedMutation } from "./outbox";

/** Name of the only participant of a side of a reimbursement, `null` when there are several or the copy lacks them. */
async function soleParticipantName(
  database: LocalDatabase,
  groupId: string,
  side: Expense["payers"] | Expense["shares"],
): Promise<string | null> {
  const [only, ...others] = side;

  if (only === undefined || others.length > 0) {
    return null;
  }

  return (await database.participants.get([groupId, only.participantId]))?.entity.name ?? null;
}

async function duplicateDetail(
  database: LocalDatabase,
  groupId: string,
  theirs: Expense,
  currencyCode: string,
): Promise<RefusalDetail> {
  return {
    kind: "duplicate",
    payer: await soleParticipantName(database, groupId, theirs.payers),
    recipient: await soleParticipantName(database, groupId, theirs.shares),
    amountMinor: theirs.amountMinor,
    currencyCode,
    date: theirs.date,
  };
}

function expenseIn(current: MutationResult["current"]): Expense | null {
  return current !== null && "amountMinor" in current ? current : null;
}

/**
 * Tells what a refusal adds to the name of its entity: what the server holds instead of the change.
 *
 * @param database - The local database, inside a transaction that reads the groups and the participants.
 * @param groupId - The group of the refused mutation.
 * @param refused - The mutation and the answer of the server.
 * @returns The detail of a conflict, `null` for a rejection, which its code explains.
 */
export async function detailOf(
  database: LocalDatabase,
  groupId: string,
  refused: RefusedMutation,
): Promise<RefusalDetail | null> {
  const { mutation, result } = refused;

  if (result.status !== "conflict") {
    return null;
  }

  const currencyCode = (await database.groups.get(groupId))?.group.currencyCode;
  const theirs = expenseIn(result.current);

  if (result.code === "possible_duplicate") {
    return theirs === null || currencyCode === undefined
      ? { kind: "notApplied" }
      : await duplicateDetail(database, groupId, theirs, currencyCode);
  }

  if (result.current === null) {
    return { kind: "deleted" };
  }

  if (isDeletion(mutation)) {
    return { kind: "kept" };
  }

  const yoursName = nameInMutation(mutation);
  const theirsName = nameInVersion(result.current);

  if (yoursName !== null && theirsName !== null && yoursName !== theirsName) {
    return { kind: "renamed", yours: yoursName, theirs: theirsName };
  }

  if (
    mutation.type === "expense.upsert" &&
    theirs !== null &&
    currencyCode !== undefined &&
    mutation.expense.amountMinor !== theirs.amountMinor
  ) {
    return { kind: "amountChanged", yours: mutation.expense.amountMinor, theirs: theirs.amountMinor, currencyCode };
  }

  return { kind: "notApplied" };
}
