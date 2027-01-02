import { z } from "@hono/zod-openapi";
import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import { categoryDeleteMutationSchema, categoryUpsertMutationSchema } from "./categories";
import { expenseDeleteMutationSchema, expenseUpsertMutationSchema } from "./expenses";
import { clientIdSchema } from "./fields";
import { groupUpdateMutationSchema } from "./groups";
import { participantDeleteMutationSchema, participantUpsertMutationSchema } from "./participants";

/** Name of the schema of one mutation in the OpenAPI document. */
const MUTATION_SCHEMA_NAME = "Mutation";

/** One write of the client outbox, discriminated by its type. */
export const mutationSchema = z
  .discriminatedUnion("type", [
    groupUpdateMutationSchema,
    participantUpsertMutationSchema,
    participantDeleteMutationSchema,
    categoryUpsertMutationSchema,
    categoryDeleteMutationSchema,
    expenseUpsertMutationSchema,
    expenseDeleteMutationSchema,
  ])
  .openapi(MUTATION_SCHEMA_NAME);

export type Mutation = z.infer<typeof mutationSchema>;

/** Mutation of one type. */
export type MutationOf<Type extends Mutation["type"]> = Extract<Mutation, { readonly type: Type }>;

/**
 * Envelope of one mutation of a batch: its identifier and its type, the other fields kept as sent.
 *
 * The route checks only the envelope, so that a malformed payload is rejected alone, in the savepoint of its mutation,
 * instead of failing the whole batch. The OpenAPI document still describes each item as a {@link mutationSchema}.
 */
const mutationEnvelopeSchema = z
  .unknown()
  .pipe(z.looseObject({ mutationId: clientIdSchema, type: z.string() }))
  .openapi({ allOf: [{ $ref: `#/components/schemas/${MUTATION_SCHEMA_NAME}` }] });

export type MutationEnvelope = z.infer<typeof mutationEnvelopeSchema>;

/**
 * Body of `POST /groups/{groupId}/mutations`: the mutations of the outbox, in the order to apply them.
 *
 * Unlike the other bodies, it ignores a field it does not know: one beside the mutations holds nothing that the user
 * wrote, and refusing it would block the whole outbox of an app newer than the server.
 */
export const mutationBatchSchema = z.object({
  mutations: z
    .array(mutationEnvelopeSchema)
    .max(MAX_MUTATIONS_PER_BATCH, `A batch holds at most ${MAX_MUTATIONS_PER_BATCH} mutations.`),
});

/**
 * Creation that a mutation asks for: an upsert without a base revision.
 *
 * Read from the envelope, so that it is known even when the payload of the mutation is invalid.
 */
export const creationTargetSchema = z.object({
  type: z.enum([
    participantUpsertMutationSchema.shape.type.value,
    categoryUpsertMutationSchema.shape.type.value,
    expenseUpsertMutationSchema.shape.type.value,
  ]),
  entityId: clientIdSchema,
  baseRev: z.null().optional(),
});

/** Outcome of an applied upsert of a participant or a category. */
export type AppliedUpsert = {
  /** New revision of the entity, 1 when the upsert created it. */
  readonly rev: number;
  /** Number of the log row of the entity. */
  readonly seq: number;
};

/** Outcome of an applied delete of a participant or a category. */
export type AppliedDelete = {
  /** Number of the log row of the delete, `null` when the entity was already gone and nothing was written. */
  readonly seq: number | null;
};
