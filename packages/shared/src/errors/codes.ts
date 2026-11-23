import type { MutationResultStatus } from "../types/sync";

/** Contract of a business error code: where it appears and with which status. */
export type ErrorCodeContract = {
  /** HTTP status of the response carrying the code, or `null` when it only appears in a mutation result. */
  readonly httpStatus: number | null;
  /** Status of the mutation result carrying the code, or `null` when it is not a mutation result. */
  readonly mutationStatus: Exclude<MutationResultStatus, "applied"> | null;
};

/** Stable business error codes of the API, sent in `ErrorBody.code` or `MutationResult.code`. */
export const ERROR_CODES = {
  /** A participant or category name is already used in the group, case-insensitive. */
  name_taken: {
    httpStatus: null,
    mutationStatus: "rejected",
  },
  /** The mutation references an archived or deleted participant, or an entity of a rejected mutation of its batch. */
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
  /** The request does not match the schema of its route: parameters, query, headers or body. */
  invalid_request: {
    httpStatus: 400,
    mutationStatus: null,
  },
  /** The route or the resource does not exist, or the account is not allowed to know that it exists. */
  not_found: {
    httpStatus: 404,
    mutationStatus: null,
  },
  /** An unexpected server error; its details are logged on the server, never sent to the client. */
  internal_error: {
    httpStatus: 500,
    mutationStatus: null,
  },
} as const satisfies Readonly<Record<string, ErrorCodeContract>>;

/** Business error code, one of the keys of {@link ERROR_CODES}. */
export type ErrorCode = keyof typeof ERROR_CODES;
