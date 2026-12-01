import type { AppliedGroupUpdate } from "../models/groups";
import type { MutationOutcome } from "../models/mutation-results";
import type { AppliedDelete, AppliedUpsert } from "../models/mutations";
import type { MutationRejection } from "../utils/errors";

const NOTHING_ELSE = {
  code: null,
  detail: null,
  current: null,
} as const;

/**
 * Builds the outcome of an applied creation or change.
 *
 * @param applied - New revision of the entity and number of its log row.
 * @returns The `applied` outcome.
 */
export function appliedUpsertOutcome(applied: AppliedUpsert | AppliedGroupUpdate): MutationOutcome {
  return {
    ...NOTHING_ELSE,
    status: "applied",
    rev: applied.rev,
    seq: applied.seq,
  };
}

/**
 * Builds the outcome of an applied deletion, which has no revision: the entity is gone for the clients.
 *
 * @param applied - Number of the log row of the deletion, `null` when the entity was already gone.
 * @returns The `applied` outcome.
 */
export function appliedDeleteOutcome(applied: AppliedDelete): MutationOutcome {
  return {
    ...NOTHING_ELSE,
    status: "applied",
    rev: null,
    seq: applied.seq,
  };
}

/**
 * Builds the outcome of a mutation that broke a rule.
 *
 * @param rejection - The rule broken, with its code and the detail of a rule of `core`.
 * @returns The `rejected` outcome.
 */
export function rejectedOutcome(rejection: MutationRejection): MutationOutcome {
  return {
    status: "rejected",
    code: rejection.code,
    detail: rejection.detail,
    rev: null,
    seq: null,
    current: null,
  };
}
