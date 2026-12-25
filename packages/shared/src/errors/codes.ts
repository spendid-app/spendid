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
  /**
   * A participant or category name is already used in the group, case-insensitive.
   *
   * Carried by a rejected mutation result, and by HTTP 409 when joining through an invitation link creates a
   * participant whose name is taken, or when two participants of a group to create have the same name.
   */
  name_taken: { httpStatus: 409, mutationStatus: "rejected" },
  /**
   * The mutation references an archived or deleted participant, or an entity its batch did not create.
   *
   * The batch did not create an entity when it rejected the mutation that created it, or answered it with a conflict.
   */
  invalid_reference: { httpStatus: null, mutationStatus: "rejected" },
  /** Another account created a reimbursement from the same payer to the same payee after the client's `baseSeq`. */
  possible_duplicate: { httpStatus: null, mutationStatus: "conflict" },
  /**
   * A limit of the instance (participants, expenses, categories, photos) would be exceeded.
   *
   * Carried by a rejected mutation result, and by HTTP 409 when an upload exceeds the photo limit of an expense, when
   * joining through an invitation link creates a participant beyond the participant limit of the group, or when a group
   * to create has more participants than that limit.
   */
  limit_reached: { httpStatus: 409, mutationStatus: "rejected" },
  /** The currency of an expense is not the currency of its group. */
  currency_mismatch: { httpStatus: null, mutationStatus: "rejected" },
  /** The currency of a group cannot change once the group has an expense, deleted expenses included. */
  currency_locked: { httpStatus: null, mutationStatus: "rejected" },
  /** The participant cannot be deleted: an expense uses it, or it is linked to a member's account. */
  participant_in_use: { httpStatus: null, mutationStatus: "rejected" },
  /**
   * The mutation breaks a rule of the money, split or balance computations, or its payload does not match its type.
   *
   * `MutationResult.detail` carries the stable code of the broken rule, for example `split.amounts_sum_mismatch`, and is
   * `null` for a payload that the schema of its type refuses or an unknown type.
   */
  invalid_mutation: { httpStatus: null, mutationStatus: "rejected" },
  /** The participant claimed through an invitation link is already linked to another account. */
  participant_taken: { httpStatus: 409, mutationStatus: null },
  /** The account joining through an invitation link is already a member of the group. */
  already_member: { httpStatus: 409, mutationStatus: null },
  /** The owner cannot leave the group before transferring ownership to another member. */
  ownership_transfer_required: { httpStatus: 409, mutationStatus: null },
  /** The group was deleted; only sent to its former members. */
  group_deleted: { httpStatus: 410, mutationStatus: null },
  /**
   * The request names, in `x-spendid-account`, another account than that of its session; it was not carried out.
   *
   * The session of a browser may change account under a page left open: its client follows the account of the session.
   */
  account_mismatch: { httpStatus: 412, mutationStatus: null },
  /** The client version, sent in `x-spendid-client`, is below the minimum supported version. */
  client_too_old: { httpStatus: 426, mutationStatus: null },
  /** The request does not match the schema of its route: parameters, query, headers or body. */
  invalid_request: { httpStatus: 400, mutationStatus: null },
  /** The request carries no valid session or token. */
  unauthenticated: { httpStatus: 401, mutationStatus: null },
  /** The account is authenticated but its role does not allow the action, for example an owner-only action. */
  forbidden: { httpStatus: 403, mutationStatus: null },
  /**
   * The write comes from a page whose origin is neither that of `BASE_URL` nor one of `WEB_URLS`; it was not carried out.
   *
   * Also answered to a write that carries a cookie without telling its origin.
   */
  origin_not_allowed: { httpStatus: 403, mutationStatus: null },
  /** The route or the resource does not exist, or the account is not allowed to know that it exists. */
  not_found: { httpStatus: 404, mutationStatus: null },
  /** The request body is larger than the limit of its route. */
  payload_too_large: { httpStatus: 413, mutationStatus: null },
  /** Too many requests from the same client or account in the window of the rate limit. */
  rate_limited: { httpStatus: 429, mutationStatus: null },
  /** An unexpected server error; its details are logged on the server, never sent to the client. */
  internal_error: { httpStatus: 500, mutationStatus: null },
} as const satisfies Readonly<Record<string, ErrorCodeContract>>;

/** Business error code, one of the keys of {@link ERROR_CODES}. */
export type ErrorCode = keyof typeof ERROR_CODES;
