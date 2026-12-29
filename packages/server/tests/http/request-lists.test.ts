import { describe, expect, test } from "bun:test";
import { MAX_MUTATIONS_PER_BATCH, SERVER_LIMIT_MAXIMUMS } from "@spendid/shared";
import type { z } from "zod";
import { expenseUpsertMutationSchema } from "../../src/models/expenses";
import { groupCreateSchema } from "../../src/models/groups";
import { mutationBatchSchema } from "../../src/models/mutations";

/** A list that a client sends: the schema that reads it, its name and its largest number of elements. */
type RequestList = {
  readonly name: string;
  readonly schema: z.ZodType;
  readonly maximum: number;
};

const { participantsPerGroup } = SERVER_LIMIT_MAXIMUMS;
const expenseLists = expenseUpsertMutationSchema.shape.expense.shape;

const REQUEST_LISTS: readonly RequestList[] = [
  { name: "participants", schema: groupCreateSchema.shape.participants, maximum: participantsPerGroup },
  { name: "mutations", schema: mutationBatchSchema.shape.mutations, maximum: MAX_MUTATIONS_PER_BATCH },
  { name: "payers", schema: expenseLists.payers, maximum: participantsPerGroup },
  { name: "shares", schema: expenseLists.shares, maximum: participantsPerGroup },
];

describe("lists of the request bodies", () => {
  test.each(REQUEST_LISTS)("refuses $name longer than their maximum without validating them", ({ schema, maximum }) => {
    const invalidElements = Array.from({ length: maximum + 1 }, () => null);
    const issues = schema.safeParse(invalidElements).error?.issues;

    expect(issues?.map(({ code, path }) => ({ code, path }))).toEqual([{ code: "too_big", path: [] }]);
  });
});
