import { schemas, type ErrorCode } from "@spendid/client";
import { FIRST_SERVER_FAILURE_STATUS, GATEWAY_STATUSES, LATER_STATUSES } from "../config/api";

/** The server could not be reached: no network, no answer in time, or a proxy without the server behind it. */
interface UnreachableFailure {
  kind: "unreachable";
}

/** The server no longer accepts this version of the client. */
interface OutdatedFailure {
  kind: "outdated";
}

/** The request had no valid session: the user must sign in again. */
interface SessionLostFailure {
  kind: "sessionLost";
}

/** The server opened a session, but the browser did not keep its cookie: nobody can sign in. */
interface SessionNotKeptFailure {
  kind: "sessionNotKept";
}

/** The server refused the request with a code of its error catalogue. */
interface RejectedFailure {
  kind: "rejected";
  code: ErrorCode;
}

/** Anything else: a response the client cannot read, or a request it could not build. */
interface UnexpectedFailure {
  kind: "unexpected";
  /** Status of a refusal without a code of the server, such as that of a proxy; none for the other failures. */
  status?: number;
}

/** Why a request to the API failed, as the application reports it. */
export type ApiFailure =
  | UnreachableFailure
  | OutdatedFailure
  | SessionLostFailure
  | SessionNotKeptFailure
  | RejectedFailure
  | UnexpectedFailure;

/** Error thrown by every call of the API client, carrying the failure it reports. */
export class ApiError extends Error {
  readonly failure: ApiFailure;
  /** How long the server asks to wait before the same request, in milliseconds; `undefined` when it does not say. */
  readonly retryAfterMs: number | undefined;

  constructor(failure: ApiFailure, retryAfterMs?: number) {
    super(`The API request failed: ${failure.kind}.`);
    this.name = "ApiError";
    this.failure = failure;
    this.retryAfterMs = retryAfterMs;
  }
}

const MS_PER_SECOND = 1000;

/** Reads the wait that a response asks for in whole seconds, as the server writes it. */
export function retryAfterMsOf(response: Response | undefined): number | undefined {
  const header = response?.headers.get("retry-after") ?? "";

  return /^\d+$/.test(header) ? Number(header) * MS_PER_SECOND : undefined;
}

/** Whether a request failed because it had no valid session. */
export function isSessionLost(error: unknown): boolean {
  return error instanceof ApiError && error.failure.kind === "sessionLost";
}

/** Whether a request failed because the server could not be reached. */
export function isUnreachable(error: unknown): boolean {
  return error instanceof ApiError && error.failure.kind === "unreachable";
}

/** Codes of a server that may take the same request later. */
const TEMPORARY_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>(["rate_limited", "internal_error"]);

/** Whether the same request may succeed later, without the user changing anything: the server is unreachable or fails. */
export function isTemporary(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }

  const { failure } = error;

  if (failure.kind === "rejected") {
    return TEMPORARY_CODES.has(failure.code);
  }

  if (failure.kind === "unexpected") {
    return failure.status !== undefined && isTemporaryStatus(failure.status);
  }

  return failure.kind === "unreachable";
}

function isTemporaryStatus(status: number): boolean {
  return status >= FIRST_SERVER_FAILURE_STATUS || LATER_STATUSES.has(status);
}

/**
 * Classifies what the generated client threw.
 *
 * @param error - The parsed error body for a response that is not OK, or what ofetch or a validator threw.
 * @param response - The response, when the server or a proxy answered.
 */
export function classifyFailure(error: unknown, response: Response | undefined): ApiFailure {
  if (error instanceof ApiError) {
    return error.failure;
  }

  if (response === undefined) {
    return isNetworkFailure(error) ? { kind: "unreachable" } : { kind: "unexpected" };
  }

  if (response.ok) {
    return { kind: "unexpected" };
  }

  const body = schemas.zErrorBody.safeParse(error);

  if (!body.success) {
    return GATEWAY_STATUSES.has(response.status)
      ? { kind: "unreachable" }
      : { kind: "unexpected", status: response.status };
  }

  return failureOfCode(body.data.code);
}

/** Whether ofetch got no answer, or not all of it in time, other than for a request that the application cancelled. */
export function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  /* The time limit may pass while the body is read, which ofetch does not wrap in an error of its own. */
  if (error.name === "TimeoutError") {
    return true;
  }

  return error.name === "FetchError" && !(error.cause instanceof Error && error.cause.name === "AbortError");
}

function failureOfCode(code: ErrorCode): ApiFailure {
  if (code === "unauthenticated") {
    return { kind: "sessionLost" };
  }

  if (code === "client_too_old") {
    return { kind: "outdated" };
  }

  return { kind: "rejected", code };
}

type GeneralFailureKind = Exclude<ApiFailure["kind"], "rejected">;

const GENERAL_FAILURE_KEYS: Record<GeneralFailureKind, string> = {
  unreachable: "errors.unreachable",
  outdated: "errors.outdated",
  sessionLost: "errors.sessionLost",
  sessionNotKept: "errors.sessionNotKept",
  unexpected: "errors.unexpected",
};

/** Message key of a failure, in the source locale. */
export function failureMessageKey(failure: ApiFailure): string {
  if (failure.kind === "rejected") {
    return codeMessageKey(failure.code);
  }

  return GENERAL_FAILURE_KEYS[failure.kind];
}

/** Message of what to do about a failure, in the source locale. */
interface FailureHelp {
  key: string;
  parameters: Record<string, string>;
}

/**
 * What to do about a failure, `undefined` when its message is enough.
 *
 * A browser that accepts cookies drops that of a session on a page opened over plain HTTP, when the server is set up for
 * HTTPS; otherwise it refuses every cookie of the site.
 */
export function failureHelp(failure: ApiFailure): FailureHelp | undefined {
  if (failure.kind === "rejected" && failure.code === "origin_not_allowed") {
    return { key: "errors.wrongAddressHelp", parameters: { address: window.location.origin } };
  }

  if (failure.kind !== "sessionNotKept") {
    return undefined;
  }

  const needsHttps = window.location.protocol === "http:" && navigator.cookieEnabled;

  return { key: needsHttps ? "errors.sessionNeedsHttps" : "errors.sessionNeedsCookies", parameters: {} };
}

/** Message key of an error code; a code that a later server added gets the generic message. */
function codeMessageKey(code: ErrorCode): string {
  switch (code) {
    case "name_taken":
      return "errors.codes.nameTaken";
    case "invalid_reference":
      return "errors.codes.invalidReference";
    case "possible_duplicate":
      return "errors.codes.possibleDuplicate";
    case "limit_reached":
      return "errors.codes.limitReached";
    case "currency_mismatch":
      return "errors.codes.currencyMismatch";
    case "currency_locked":
      return "errors.codes.currencyLocked";
    case "participant_in_use":
      return "errors.codes.participantInUse";
    case "invalid_mutation":
      return "errors.codes.invalidMutation";
    case "participant_taken":
      return "errors.codes.participantTaken";
    case "already_member":
      return "errors.codes.alreadyMember";
    case "ownership_transfer_required":
      return "errors.codes.ownershipTransferRequired";
    case "group_deleted":
      return "errors.codes.groupDeleted";
    case "account_mismatch":
      return "errors.codes.accountMismatch";
    case "client_too_old":
      return "errors.outdated";
    case "invalid_request":
      return "errors.codes.invalidRequest";
    case "unauthenticated":
      return "errors.sessionLost";
    case "forbidden":
      return "errors.codes.forbidden";
    case "origin_not_allowed":
      return "errors.codes.originNotAllowed";
    case "not_found":
      return "errors.codes.notFound";
    case "payload_too_large":
      return "errors.codes.payloadTooLarge";
    case "rate_limited":
      return "errors.codes.rateLimited";
    case "internal_error":
      return "errors.codes.internalError";
    default:
      return "errors.unexpected";
  }
}
