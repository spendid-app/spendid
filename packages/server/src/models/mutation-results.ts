import { z } from "@hono/zod-openapi";
import { MUTATION_RESULT_STATUSES } from "@spendid/shared";
import type { ErrorCode } from "@spendid/shared";
import { categorySchema } from "./categories";
import type { Category } from "./categories";
import { ERROR_CODE_SCHEMA_NAME } from "./error";
import { expenseSchema } from "./expenses";
import type { Expense } from "./expenses";
import { groupSchema } from "./groups";
import type { Group } from "./groups";
import { participantSchema } from "./participants";
import type { Participant } from "./participants";

/** Entity as the clients read it, sent with a conflict as the version the server holds. */
export type CurrentVersion = Group | Participant | Category | Expense;

/**
 * Code of a conflict or of a rejection, `null` when the mutation is applied or conflicts on its base revision.
 *
 * A stored result is answered again as it was stored, so its code is read as any string: a code renamed or removed
 * from the catalogue since still reaches the client, until the purge of the stored results, instead of failing the
 * replay. The OpenAPI document describes it as a code of the catalogue, which every new result carries.
 */
const resultCodeSchema = z
  .unknown()
  .pipe(z.string().nullable())
  .openapi({ oneOf: [{ $ref: `#/components/schemas/${ERROR_CODE_SCHEMA_NAME}` }, { type: "null" }] });

/** Version the server holds of the entity of a conflict, `null` for a tombstone or anything else than a conflict. */
const currentVersionSchema = z.union([groupSchema, participantSchema, categorySchema, expenseSchema, z.null()]);

const resultSchema = z.object({
  mutationId: z.uuid(),
  status: z.enum(MUTATION_RESULT_STATUSES),
  code: resultCodeSchema,
  /** Code of the rule of `core` that an `invalid_mutation` breaks, `null` otherwise. */
  detail: z
    .string()
    .nullable()
    .openapi({
      description:
        "Stable code of the money, split or balance rule that a mutation rejected as invalid_mutation breaks, such as " +
        "split.amounts_sum_mismatch. Null for any other result, and for an invalid_mutation whose payload the schema of " +
        "its type refuses or whose type is unknown.",
    }),
  /** Revision of the entity after an applied upsert, or the server's revision of a conflicting entity. */
  rev: z.int().min(1).nullable(),
  /** Number of a log row: the last one of an applied mutation, or of the group for a possible duplicate. */
  seq: z
    .int()
    .min(1)
    .nullable()
    .openapi({
      description:
        "Number of the last log row that an applied mutation wrote, null when it wrote none. For a conflict " +
        "possible_duplicate, number of the last log row of the group when the mutation was compared with it: the baseSeq " +
        "to send the mutation with when the user keeps it. Null for any other result.",
    }),
  current: currentVersionSchema,
});

/**
 * Result as the batch reads it back from storage, to answer it again.
 *
 * A stored result must always be answered again, or the client could never get past its mutation: a version of the
 * entity that the schemas of today refuse, stored by an older server, is answered as `null` and the rest of the result
 * as it was stored. The batch stores only applied and rejected results, which hold no version.
 */
const storedMutationResultSchema = resultSchema.extend({ current: currentVersionSchema.catch(null) });

export type StoredMutationResult = z.infer<typeof storedMutationResultSchema>;

/** Result of a mutation as the batch stores it, with the digest of the mutation it answers. */
export type StoredMutation = {
  readonly result: StoredMutationResult;
  /** SHA-256 of the canonical JSON of the mutation. */
  readonly requestDigest: string;
};

/**
 * Reads a stored result back.
 *
 * @param json - JSON text the batch stored.
 * @returns The result.
 * @throws {z.ZodError} The text is not a stored result.
 */
export function parseStoredMutationResult(json: string): StoredMutationResult {
  return storedMutationResultSchema.parse(JSON.parse(json));
}

/** Result of one mutation of a batch. */
const mutationResultSchema = resultSchema
  .extend({
    /** Whether the mutation was already seen, so that the stored result is answered again. */
    replayed: z.boolean(),
  })
  .openapi("MutationResult");

export type MutationResult = z.infer<typeof mutationResultSchema>;

/** What applying a mutation decides, before its identifier is attached to it; its code is one of the catalogue. */
export type MutationOutcome = Omit<StoredMutationResult, "mutationId" | "code"> & {
  readonly code: ErrorCode | null;
};

/** Response of `POST /groups/{groupId}/mutations`: one result per mutation, in the order of the batch. */
export const mutationBatchResultSchema = z.object({ results: z.array(mutationResultSchema) });
