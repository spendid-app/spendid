import type { ERROR_CODES, ErrorCode } from "@spendid/shared";

/** Error code answered with an HTTP status, as opposed to a code carried only by a mutation result. */
export type HttpErrorCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["httpStatus"] extends number ? Code : never;
}[ErrorCode];

/** Error code that a rejected mutation result carries. */
export type RejectedMutationCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["mutationStatus"] extends "rejected" ? Code : never;
}[ErrorCode];

/** Error code that a conflicting mutation result carries. */
export type ConflictMutationCode = {
  [Code in ErrorCode]: (typeof ERROR_CODES)[Code]["mutationStatus"] extends "conflict" ? Code : never;
}[ErrorCode];

/**
 * Business error thrown by a route, a service or a middleware and answered by the global error handler.
 *
 * The handler answers with the HTTP status the shared error codes declare for its code, so a code cannot be sent
 * with another status.
 */
export class ApiError extends Error {
  /** Stable code sent in the error body; its HTTP status is the one declared for it. */
  readonly code: HttpErrorCode;

  /** @param message - Full sentence sent to the client; it must not reveal internal details. */
  constructor(code: HttpErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

/**
 * Business rule broken by a mutation, which the batch answers with a `rejected` result instead of an HTTP error.
 *
 * Thrown inside the savepoint of the mutation, so that rolling back to it undoes that mutation alone.
 */
export class MutationRejection extends Error {
  /** Stable code of the rejected result. */
  readonly code: RejectedMutationCode;
  /** Code of the rule of `core` that the mutation breaks, set by {@link CoreRuleRejection} only; `null` otherwise. */
  readonly detail: string | null = null;

  /** @param message - Full sentence for the logs; it must not reveal internal details. */
  constructor(code: RejectedMutationCode, message: string) {
    super(message);
    this.name = "MutationRejection";
    this.code = code;
  }
}

/**
 * Mutation whose inputs break a rule of `core`: rejected with `invalid_mutation`, the code of the rule as its detail.
 *
 * The server checks its own rules first, each with its own code, so the detail only ever carries a code of `core`.
 */
export class CoreRuleRejection extends MutationRejection {
  override readonly detail: string;

  /**
   * @param detail - Stable code of the broken rule, for example `split.amounts_sum_mismatch`.
   * @param message - Full sentence for the logs, naming the rule by default; it must not hold names or amounts.
   */
  constructor(detail: string, message = `The inputs of the mutation break the rule ${detail} of core.`) {
    super("invalid_mutation", message);
    this.name = "CoreRuleRejection";
    this.detail = detail;
  }
}

/** Error of a signed-in session whose account was deleted since the session was opened. */
export function accountGoneError(): ApiError {
  return new ApiError("unauthenticated", "The account of this session no longer exists.");
}

/** Error of a group that does not exist, or that the account is not a member of: the two cases are not told apart. */
export function groupNotFoundError(): ApiError {
  return new ApiError("not_found", "The group does not exist or is not shared with this account.");
}

/** Tells whether an error of the file system has the given code, such as `ENOENT` for a file that does not exist. */
export function isFileSystemError(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/** Tells whether an error of the file system says that a file or a folder does not exist. */
export function isMissingFile(error: unknown): boolean {
  return isFileSystemError(error, "ENOENT");
}
