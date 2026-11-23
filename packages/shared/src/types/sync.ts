/** Entities recorded in the change log. */
export const CHANGE_ENTITIES = ["group", "participant", "category", "expense", "membership", "media"] as const;

/** Entity of a change log entry, one of {@link CHANGE_ENTITIES}. */
export type ChangeEntity = (typeof CHANGE_ENTITIES)[number];

/** Operations of a change log entry. */
export const CHANGE_OPS = ["upsert", "delete"] as const;

/** Operation of a change log entry, one of {@link CHANGE_OPS}. */
export type ChangeOp = (typeof CHANGE_OPS)[number];

/** Statuses of a mutation result returned by `POST /groups/{id}/mutations`. */
export const MUTATION_RESULT_STATUSES = ["applied", "conflict", "rejected"] as const;

/** Status of a mutation result, one of {@link MUTATION_RESULT_STATUSES}. */
export type MutationResultStatus = (typeof MUTATION_RESULT_STATUSES)[number];

/**
 * States of a mutation in the client outbox.
 *
 * `pending` to send, `inflight` sent with an unknown response, `acked` applied and waiting for the log, `conflict`
 * waiting for a user decision, `rejected` final.
 */
export const OUTBOX_STATES = ["pending", "inflight", "acked", "conflict", "rejected"] as const;

/** State of a mutation in the client outbox, one of {@link OUTBOX_STATES}. */
export type OutboxState = (typeof OUTBOX_STATES)[number];
