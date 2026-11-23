/**
 * Entities recorded in the change log.
 *
 * See `change_log.entity` in `docs/dev/plan/schema.sql` and `Change.entity` in `docs/dev/plan/openapi.yaml`.
 */
export const CHANGE_ENTITIES = ["group", "participant", "category", "expense", "membership", "media"] as const;

/** Entity of a change log entry, one of {@link CHANGE_ENTITIES}. */
export type ChangeEntity = (typeof CHANGE_ENTITIES)[number];

/** Operations of a change log entry (`change_log.op` in `docs/dev/plan/schema.sql`). */
export const CHANGE_OPS = ["upsert", "delete"] as const;

/** Operation of a change log entry, one of {@link CHANGE_OPS}. */
export type ChangeOp = (typeof CHANGE_OPS)[number];

/**
 * Statuses of a mutation result returned by `POST /groups/{id}/mutations`.
 *
 * See `MutationResult.status` in `docs/dev/plan/openapi.yaml`.
 */
export const MUTATION_RESULT_STATUSES = ["applied", "conflict", "rejected"] as const;

/** Status of a mutation result, one of {@link MUTATION_RESULT_STATUSES}. */
export type MutationResultStatus = (typeof MUTATION_RESULT_STATUSES)[number];

/**
 * States of a mutation in the client outbox.
 *
 * `pending` to send, `inflight` sent with an unknown response, `acked` applied and waiting for the log, `conflict`
 * waiting for a user decision, `rejected` final. See "A client's local state" in `docs/dev/plan/synchronization.md`.
 */
export const OUTBOX_STATES = ["pending", "inflight", "acked", "conflict", "rejected"] as const;

/** State of a mutation in the client outbox, one of {@link OUTBOX_STATES}. */
export type OutboxState = (typeof OUTBOX_STATES)[number];
