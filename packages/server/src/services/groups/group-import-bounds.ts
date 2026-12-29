import { z } from "@hono/zod-openapi";
import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import type { InputIssue } from "../../models/error";
import { exportedExpenseSchema } from "../../models/group-export";
import type { ExportedExpense } from "../../models/group-export";
import { GROUP_IMPORT_SCHEMA_NAME, groupImportOutlineSchema } from "../../models/group-import";
import type { GroupImport } from "../../models/group-import";
import type { ImportLimits } from "../../models/group-import-size";
import { ApiError } from "../../utils/errors";

/** Number of rows of each kind that an import holds or writes. */
type ImportCounts = {
  readonly participants: number;
  readonly categories: number;
  readonly expenses: number;
};

/**
 * Checks that a group of the instance may hold as many rows as an import.
 *
 * @throws {ApiError} `limit_reached` beyond a limit.
 */
export function assertWithinLimits(counts: ImportCounts, limits: ImportLimits): void {
  if (counts.participants > limits.participantsPerGroup) {
    throw new ApiError("limit_reached", "The export holds more participants than a group of this instance may have.");
  }

  if (counts.categories > MAX_CATEGORIES_PER_GROUP) {
    throw new ApiError("limit_reached", `The export holds more than ${MAX_CATEGORIES_PER_GROUP} categories.`);
  }

  if (counts.expenses > limits.expensesPerGroup) {
    throw new ApiError("limit_reached", "The export holds more expenses than a group of this instance may have.");
  }
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

/** Reads a list of a body that no schema checked yet; what is not a list counts as empty, and its schema refuses it. */
function listOf(value: unknown, key: string): readonly unknown[] {
  const list = fieldOf(value, key);

  return Array.isArray(list) ? list : [];
}

function assertListsWithinLimits(body: unknown, limits: ImportLimits): void {
  const groupExport = fieldOf(body, "export");
  const expenses = listOf(groupExport, "expenses");

  assertWithinLimits(
    {
      participants: listOf(groupExport, "participants").length,
      categories: listOf(groupExport, "categories").length,
      expenses: expenses.length,
    },
    limits,
  );

  for (const expense of expenses) {
    if (Math.max(listOf(expense, "payers").length, listOf(expense, "shares").length) > limits.participantsPerGroup) {
      throw new ApiError(
        "limit_reached",
        "An expense of the export has more payers or shares than a group of this instance may have participants.",
      );
    }
  }
}

/** Reports the parts of an import that a schema refuses, from the keys down to what the schema read. */
function refuse(context: z.RefinementCtx, keys: readonly PropertyKey[], issues: readonly InputIssue[]): never {
  for (const { path, message } of issues) {
    context.addIssue({ code: "custom", path: [...keys, ...path], message });
  }

  return z.NEVER;
}

/**
 * Builds the schema of the body of an import, whose checks cost no more than the limits of the instance allow.
 *
 * The size of every list is checked before any content, then the expenses are read one at a time up to the first that
 * is invalid. It reads what the schema of an import in the OpenAPI document describes, which the router registers.
 *
 * @param limits - Limits of the instance.
 * @returns The schema, whose parsing throws an {@link ApiError} `limit_reached` for a list beyond a limit.
 */
export function boundedImportSchema(limits: ImportLimits): z.ZodType<GroupImport> {
  return z
    .unknown()
    .transform(function readImport(body, context): GroupImport {
      assertListsWithinLimits(body, limits);

      const outline = groupImportOutlineSchema.safeParse(body);

      if (!outline.success) {
        return refuse(context, [], outline.error.issues);
      }

      const expenses: ExportedExpense[] = [];

      for (const [index, sent] of outline.data.export.expenses.entries()) {
        const expense = exportedExpenseSchema.safeParse(sent);

        if (!expense.success) {
          return refuse(context, ["export", "expenses", index], expense.error.issues);
        }

        expenses.push(expense.data);
      }

      return { ...outline.data, export: { ...outline.data.export, expenses } };
    })
    .openapi({ allOf: [{ $ref: `#/components/schemas/${GROUP_IMPORT_SCHEMA_NAME}` }] });
}
