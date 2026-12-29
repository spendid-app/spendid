import { describe, expect, test } from "bun:test";
import {
  CATEGORY_NAME_LENGTH,
  DESCRIPTION_LENGTH,
  EXPENSE_TITLE_LENGTH,
  GROUP_TITLE_LENGTH,
  ICON_MAX_LENGTH,
  MAX_AMOUNT_MINOR,
  MAX_CATEGORY_POSITION,
  MAX_CATEGORIES_PER_GROUP,
  BYTES_PER_MIB,
  DEFAULT_SERVER_LIMITS,
  PARTICIPANT_NAME_LENGTH,
} from "@spendid/shared";
import { groupImportSchema } from "../../src/models/group-import";
import type { GroupImport } from "../../src/models/group-import";
import { maxGroupImportBytes, maxGroupImportValues } from "../../src/models/group-import-size";
import type { ImportLimits } from "../../src/models/group-import-size";
import { countJsonValues } from "../../src/utils/json-values";

/** Share of the bound that the widest body must reach, so that the bound is not far above what an export takes. */
const TIGHTNESS = 0.99;

const ID = "0190a5c0-0000-7000-8000-000000000001";

/** Text at its longest in the character that `JSON.stringify` writes the longest: a control character, 6 bytes. */
function widest(length: number): string {
  return "\u0001".repeat(length);
}

/** Import of the widest export within limits: every text, number and list at its largest. */
function widestImport(limits: ImportLimits): GroupImport {
  const participantIds = Array.from({ length: limits.participantsPerGroup }, () => ID);

  return {
    export: {
      format: "spendid.group",
      version: 1,
      exportedAt: "9999-12-31T23:59:59.999Z",
      group: {
        title: widest(GROUP_TITLE_LENGTH.max),
        description: widest(DESCRIPTION_LENGTH.max),
        icon: widest(ICON_MAX_LENGTH),
        currencyCode: "EUR",
      },
      participants: participantIds.map((id) => ({ id, name: widest(PARTICIPANT_NAME_LENGTH.max), archived: false })),
      categories: Array.from({ length: MAX_CATEGORIES_PER_GROUP }, () => ({
        id: ID,
        name: widest(CATEGORY_NAME_LENGTH.max),
        icon: widest(ICON_MAX_LENGTH),
        position: MAX_CATEGORY_POSITION,
      })),
      expenses: Array.from({ length: limits.expensesPerGroup }, () => ({
        id: ID,
        type: "reimbursement" as const,
        title: widest(EXPENSE_TITLE_LENGTH.max),
        description: widest(DESCRIPTION_LENGTH.max),
        date: "9999-12-31",
        amountMinor: MAX_AMOUNT_MINOR,
        splitMethod: "percentages" as const,
        categoryId: ID,
        payers: participantIds.map((participantId) => ({ participantId, amountMinor: MAX_AMOUNT_MINOR })),
        shares: participantIds.map((participantId) => ({
          participantId,
          shareMinor: MAX_AMOUNT_MINOR,
          inputAmountMinor: MAX_AMOUNT_MINOR,
        })),
      })),
    },
    newParticipantName: widest(PARTICIPANT_NAME_LENGTH.max),
  };
}

describe("maxGroupImportBytes", () => {
  test("fits the import of the default limits in the 262 MiB that the documentation quotes", () => {
    const bound = maxGroupImportBytes(DEFAULT_SERVER_LIMITS);

    expect(bound).toBeLessThanOrEqual(262 * BYTES_PER_MIB);
    expect(bound).toBeGreaterThan(261 * BYTES_PER_MIB);
  });

  test.each([
    [1, 1],
    [3, 4],
    [12, 2],
  ])(
    "bounds the widest import of %p participants and %p expenses, closely",
    (participantsPerGroup, expensesPerGroup) => {
      const limits: ImportLimits = { participantsPerGroup, expensesPerGroup };
      const body = widestImport(limits);
      const bytes = Buffer.byteLength(JSON.stringify(body));
      const bound = maxGroupImportBytes(limits);

      expect(groupImportSchema.safeParse(body).success).toBe(true);
      expect(bytes).toBeLessThanOrEqual(bound);
      expect(bytes / bound).toBeGreaterThan(TIGHTNESS);
    },
  );
});

describe("maxGroupImportValues", () => {
  test.each([
    [1, 1],
    [12, 40],
  ])(
    "bounds the values of the widest import of %p participants and %p expenses, closely",
    (participantsPerGroup, expensesPerGroup) => {
      const limits: ImportLimits = { participantsPerGroup, expensesPerGroup };
      const values = countJsonValues(JSON.stringify(widestImport(limits)));
      const bound = maxGroupImportValues(limits);

      expect(values).toBeLessThanOrEqual(bound);
      expect(values / bound).toBeGreaterThan(TIGHTNESS);
    },
  );
});
