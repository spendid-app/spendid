import { formatMoney, fromMinorUnits } from "@spendid/core";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { ExportedExpense, ExportedParticipant, GroupExport } from "../models/group-export";
import { readProfile } from "../repositories/users";
import { csvDocument } from "../utils/csv";
import { ApiError } from "../utils/errors";
import { translate } from "../utils/i18n";
import { readGroupExport } from "./group-export";

/** What the CSV export needs to know of each row: the currency of the amounts and the names of the categories. */
type CsvContext = {
  readonly currency: string;
  readonly categoryNames: ReadonlyMap<string, string>;
  readonly participants: readonly ExportedParticipant[];
};

function headerRow(locale: string, participants: readonly ExportedParticipant[]): string[] {
  return [
    translate(locale, "exports.csv.date"),
    translate(locale, "exports.csv.title"),
    translate(locale, "exports.csv.type"),
    translate(locale, "exports.csv.category"),
    translate(locale, "exports.csv.description"),
    translate(locale, "exports.csv.amount"),
    translate(locale, "exports.csv.currency"),
    ...participants.flatMap(({ name }) => [
      translate(locale, "exports.csv.paidBy", { name }),
      translate(locale, "exports.csv.owedBy", { name }),
    ]),
  ];
}

function formatAmount(amountMinor: number | undefined, currency: string): string {
  return amountMinor === undefined ? "" : formatMoney(fromMinorUnits(amountMinor, currency));
}

function expenseRow(locale: string, expense: ExportedExpense, context: CsvContext): string[] {
  const { currency } = context;
  const paid = new Map(expense.payers.map((payer) => [payer.participantId, payer.amountMinor]));
  const owed = new Map(expense.shares.map((share) => [share.participantId, share.shareMinor]));

  return [
    expense.date,
    expense.title,
    translate(locale, `exports.csv.types.${expense.type}`),
    expense.categoryId === null ? "" : (context.categoryNames.get(expense.categoryId) ?? ""),
    expense.description ?? "",
    formatAmount(expense.amountMinor, currency),
    currency,
    ...context.participants.flatMap(({ id }) => [
      formatAmount(paid.get(id), currency),
      formatAmount(owed.get(id), currency),
    ]),
  ];
}

/**
 * Writes the expenses of a group export as a CSV file, one row per expense, for a spreadsheet.
 *
 * The header and the types are in the language of the reader; amounts are neutral decimals, a dot before the minor
 * units, so that every spreadsheet reads them the same. Each participant gets a column of what it paid and one of
 * what it owes, empty when it takes no part in the expense. Every cell that starts like a formula is escaped.
 *
 * @param groupExport - Export of the group.
 * @param locale - Language of the reader, such as `en-US`.
 * @returns The content of the file.
 */
function writeGroupCsv(groupExport: GroupExport, locale: string): string {
  const context: CsvContext = {
    currency: groupExport.group.currencyCode,
    categoryNames: new Map(groupExport.categories.map((category) => [category.id, category.name])),
    participants: groupExport.participants,
  };

  return csvDocument([
    headerRow(locale, groupExport.participants),
    ...groupExport.expenses.map((expense) => expenseRow(locale, expense, context)),
  ]);
}

/**
 * Reads the CSV export of a group, in the language of the account that asks for it.
 *
 * @param groupId - Group to export; the caller checked that the account is a member.
 * @param userId - Account that asks for the export.
 * @param now - Time of the export, in milliseconds since the epoch.
 * @returns The content of the file.
 * @throws {ApiError} `unauthenticated` when the account no longer exists.
 */
export async function readGroupCsv(
  db: Kysely<Database>,
  groupId: string,
  userId: string,
  now: number,
): Promise<string> {
  const profile = await readProfile(db, userId);

  if (profile === undefined) {
    throw new ApiError("unauthenticated", "The account of this session no longer exists.");
  }

  return writeGroupCsv(await readGroupExport(db, groupId, now), profile.locale);
}
