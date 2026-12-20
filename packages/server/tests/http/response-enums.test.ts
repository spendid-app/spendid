import { describe, expect, test } from "bun:test";
import type { Introductions } from "../../src/models/client-version";
import { VALUE_INTRODUCTIONS } from "../../src/services/sync/client-compatibility";
import { readResponseEnums } from "../support/response-enums";

/**
 * Response enums whose values change how an app applies what it reads.
 *
 * The server leaves out or rewrites a value for an app older than the version that introduced it, by the table of each.
 */
const GATED_ENUMS: Readonly<Record<string, Introductions<string>>> = {
  "ActivityEntry.entity": VALUE_INTRODUCTIONS.entities,
  "Change.entity": VALUE_INTRODUCTIONS.entities,
  "Expense.splitMethod": VALUE_INTRODUCTIONS.splitMethods,
};

/** Values of the gated enums in the first release, which every app knows; any later value needs its version. */
const FIRST_RELEASE_VALUES: Readonly<Record<string, readonly string[]>> = {
  "ActivityEntry.entity": ["group", "participant", "category", "expense", "membership", "media"],
  "Change.entity": ["group", "participant", "category", "expense", "membership", "media"],
  "Expense.splitMethod": ["even", "shares", "amounts", "percentages"],
};

/** Response enums that the generated clients decode whatever their value, so that a new value needs no gate. */
const OPEN_ENUMS: ReadonlySet<string> = new Set([
  "AccountExport.format",
  "AccountExport.version",
  "ActivityEntry.op",
  "AuthErrorCode",
  "Change.op",
  "ErrorCode",
  "Expense.type",
  "ExportedExpense.splitMethod",
  "ExportedExpense.type",
  "ExportedMembership.role",
  "GroupRole",
  "GroupExport.format",
  "GroupExport.version",
  "Media.mime",
  "Membership.role",
  "MutationResult.status",
  "PaymentMethodClear.kind",
  "PaymentMethodMasked.kind",
  "ServerInfo.pushProviders[]",
  "ServerInfo.registration",
]);

const responseEnums = readResponseEnums();

describe("enums of the responses", () => {
  test("are each either gated by the version of the app or open", () => {
    const unclassified = responseEnums
      .map((responseEnum) => responseEnum.location)
      .filter((location) => !OPEN_ENUMS.has(location) && !(location in GATED_ENUMS));

    expect(unclassified).toEqual([]);
  });

  test.each(Object.keys(GATED_ENUMS))("%s lists exactly the values of its table of versions", (location) => {
    const values = responseEnums.find((responseEnum) => responseEnum.location === location)?.values;

    expect(values?.toSorted()).toEqual(Object.keys(GATED_ENUMS[location] ?? {}).toSorted());
  });

  test.each(Object.keys(GATED_ENUMS))("%s gives each value added after the first release its version", (location) => {
    const introductions = GATED_ENUMS[location] ?? {};
    const firstRelease = new Set(FIRST_RELEASE_VALUES[location]);
    const ungated = Object.entries(introductions)
      .filter(([value, version]) => !firstRelease.has(value) && version === null)
      .map(([value]) => value);

    expect(ungated).toEqual([]);
  });
});
