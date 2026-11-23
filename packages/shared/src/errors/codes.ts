import type { MutationResultStatus } from "../types/sync";

/** Contract of a business error code: where it appears and with which status. */
export type ErrorCodeContract = {
  /** HTTP status of the response carrying the code, or `null` when it only appears in a mutation result. */
  readonly httpStatus: number | null;
  /** Status of the mutation result carrying the code, or `null` when it is not a mutation result. */
  readonly mutationStatus: Exclude<MutationResultStatus, "applied"> | null;
};

/**
 * Stable business error codes of the API, sent in `ErrorBody.code` or `MutationResult.code`
 * (`docs/dev/plan/openapi.yaml`, `docs/dev/plan/synchronization.md`, "Conflicts").
 */
export const ERROR_CODES = {
  /** A participant or category name is already used in the group, case-insensitive. */
  name_taken: {
    httpStatus: null,
    mutationStatus: "rejected",
  },
  /**
   * The mutation references an archived or deleted participant, or an entity created by a rejected
   * mutation of the same batch.
   */
  invalid_reference: {
    httpStatus: null,
    mutationStatus: "rejected",
  },
  /** Another reimbursement from the same payer to the same payee was created after the client's `baseSeq`. */
  possible_duplicate: {
    httpStatus: null,
    mutationStatus: "conflict",
  },
  /** A limit of the instance (participants, expenses, photos) would be exceeded. */
  limit_reached: {
    httpStatus: null,
    mutationStatus: "rejected",
  },
  /** The group was deleted; only sent to its former members. */
  group_deleted: {
    httpStatus: 410,
    mutationStatus: null,
  },
  /** The client version, sent in `x-spendid-client`, is below the minimum supported version. */
  client_too_old: {
    httpStatus: 426,
    mutationStatus: null,
  },
} as const satisfies Readonly<Record<string, ErrorCodeContract>>;

/** Business error code, one of the keys of {@link ERROR_CODES}. */
export type ErrorCode = keyof typeof ERROR_CODES;
