import {
  BASIS_POINTS_BOUNDS,
  CATEGORY_NAME_LENGTH,
  DESCRIPTION_LENGTH,
  EXPENSE_TITLE_LENGTH,
  EXPENSE_TYPES,
  GROUP_TITLE_LENGTH,
  ICON_MAX_LENGTH,
  MAX_AMOUNT_MINOR,
  MAX_CATEGORY_POSITION,
  MAX_CATEGORIES_PER_GROUP,
  PARTICIPANT_NAME_LENGTH,
  SHARE_WEIGHT_BOUNDS,
  SPLIT_METHODS,
} from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import { countJsonValues } from "../utils/json-values";
import { GROUP_EXPORT_FORMAT, GROUP_EXPORT_VERSION } from "./group-export";
import type { ExportedExpense, ExportedParticipant, GroupExport } from "./group-export";
import type { GroupImport } from "./group-import";

/** Limits of the instance that an imported group respects, on which the size of an import depends. */
export type ImportLimits = Pick<ServerLimits, "participantsPerGroup" | "expensesPerGroup">;

type ExportedCategory = GroupExport["categories"][number];

type ExportedPayer = ExportedExpense["payers"][number];

type ExportedShare = ExportedExpense["shares"][number];

/**
 * Character that JSON writes the longest for one UTF-16 code unit.
 *
 * It is a control character, which `JSON.stringify` escapes as `\u0001`, 6 bytes, where any other code unit takes 3
 * bytes of UTF-8 at most.
 */
const WIDEST_CHARACTER = "\u0001";

/** Identifier as an export writes it: a UUID, 36 characters. */
const WIDEST_ID = "00000000-0000-7000-8000-000000000000";

/** Time of an export as it writes it: ISO 8601 in UTC, 24 characters up to the year 9999. */
const WIDEST_TIMESTAMP = "9999-12-31T23:59:59.999Z";

/** Day of an expense, `YYYY-MM-DD`. */
const WIDEST_DATE = "9999-12-31";

/** Code of the currency of a group: three letters. */
const WIDEST_CURRENCY_CODE = "EUR";

/** Bytes of the comma that separates an element of a JSON array from the next one. */
const SEPARATOR_BYTES = 1;

function widestText(length: number): string {
  return WIDEST_CHARACTER.repeat(length);
}

function longestOf<Value extends string>(values: readonly [Value, ...Value[]]): Value {
  return values.reduce((longest, value) => (value.length > longest.length ? value : longest));
}

function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

const WIDEST_PARTICIPANT: ExportedParticipant = {
  id: WIDEST_ID,
  name: widestText(PARTICIPANT_NAME_LENGTH.max),
  archived: false,
};

const WIDEST_CATEGORY: ExportedCategory = {
  id: WIDEST_ID,
  name: widestText(CATEGORY_NAME_LENGTH.max),
  icon: widestText(ICON_MAX_LENGTH),
  position: MAX_CATEGORY_POSITION,
};

const WIDEST_PAYER: ExportedPayer = { participantId: WIDEST_ID, amountMinor: MAX_AMOUNT_MINOR };

/** Shares with each input of a split; an export writes one of them at most for each share. */
const WIDEST_SHARES: readonly ExportedShare[] = [
  { participantId: WIDEST_ID, shareMinor: MAX_AMOUNT_MINOR, weight: SHARE_WEIGHT_BOUNDS.max },
  { participantId: WIDEST_ID, shareMinor: MAX_AMOUNT_MINOR, basisPoints: BASIS_POINTS_BOUNDS.max },
  { participantId: WIDEST_ID, shareMinor: MAX_AMOUNT_MINOR, inputAmountMinor: MAX_AMOUNT_MINOR },
];

/** Expense without its payers and shares, which grow with the participants of the group. */
const WIDEST_EXPENSE_WITHOUT_PARTS: ExportedExpense = {
  id: WIDEST_ID,
  type: longestOf(EXPENSE_TYPES),
  title: widestText(EXPENSE_TITLE_LENGTH.max),
  description: widestText(DESCRIPTION_LENGTH.max),
  date: WIDEST_DATE,
  amountMinor: MAX_AMOUNT_MINOR,
  splitMethod: longestOf(SPLIT_METHODS),
  categoryId: WIDEST_ID,
  payers: [],
  shares: [],
};

/** Import without participants, categories or expenses, which create a participant under the longest name. */
const WIDEST_EMPTY_IMPORT: GroupImport = {
  export: {
    format: GROUP_EXPORT_FORMAT,
    version: GROUP_EXPORT_VERSION,
    exportedAt: WIDEST_TIMESTAMP,
    group: {
      title: widestText(GROUP_TITLE_LENGTH.max),
      description: widestText(DESCRIPTION_LENGTH.max),
      icon: widestText(ICON_MAX_LENGTH),
      currencyCode: WIDEST_CURRENCY_CODE,
    },
    participants: [],
    categories: [],
    expenses: [],
  },
  newParticipantName: widestText(PARTICIPANT_NAME_LENGTH.max),
  withoutParticipant: false,
};

/** Measure of an element of a JSON list, with the comma that separates it from the next one. */
type JsonMeasure = (value: unknown) => number;

/** Measures the largest import of a group within the limits of an instance, from its widest parts. */
function measureLargestImport({ participantsPerGroup, expensesPerGroup }: ImportLimits, of: JsonMeasure): number {
  const partsOfParticipant = of(WIDEST_PAYER) + Math.max(...WIDEST_SHARES.map(of));

  return (
    of(WIDEST_EMPTY_IMPORT) +
    participantsPerGroup * of(WIDEST_PARTICIPANT) +
    MAX_CATEGORIES_PER_GROUP * of(WIDEST_CATEGORY) +
    expensesPerGroup * (of(WIDEST_EXPENSE_WITHOUT_PARTS) + participantsPerGroup * partsOfParticipant)
  );
}

/**
 * Largest body of an import of a group, in bytes, for the limits of an instance.
 *
 * It bounds the body that imports any JSON export that the server writes within those limits, sent as compact JSON
 * with a participant to create: every participant, as many categories as an import holds and every expense, each
 * paid and shared by every participant, every text at its longest in the widest JSON a character takes, and every
 * number at its largest. So a server never refuses an export it wrote, whatever its limits.
 *
 * @param limits - Participants and expenses that a group of the instance holds at most.
 * @returns The bound, in bytes.
 */
export function maxGroupImportBytes(limits: ImportLimits): number {
  return measureLargestImport(limits, (value) => jsonBytes(value) + SEPARATOR_BYTES);
}

/**
 * Largest number of JSON values in the body of an import of a group, for the limits of an instance.
 *
 * It bounds the same body as {@link maxGroupImportBytes}, as {@link countJsonValues} counts its values.
 *
 * @param limits - Participants and expenses that a group of the instance holds at most.
 * @returns The bound, in values.
 */
export function maxGroupImportValues(limits: ImportLimits): number {
  return measureLargestImport(limits, (value) => countJsonValues(JSON.stringify(value)));
}
