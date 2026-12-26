import {
  changePassword as changePasswordCall,
  createClient,
  createConfig,
  requestPasswordReset as requestPasswordResetCall,
  resetPassword as resetPasswordCall,
  sendVerificationEmail as sendVerificationEmailCall,
  signIn as signInCall,
  signOut as signOutCall,
  signUp as signUpCall,
  type Client,
  type PasswordChange,
  type PasswordReset,
  type SignIn,
  type SignUp,
} from "@spendid/client";
import { GATEWAY_STATUSES } from "../config/api";
import type { SignUpMode } from "../queries/serverInfo";
import { AccountChangedError } from "../sync/accountChange";
import { withSessionLock } from "../sync/lock";
import { accountHeaders, shownAccountId } from "./account";
import { ApiError, isNetworkFailure, type ApiFailure } from "./errors";
import { limitTime } from "./timeLimit";

/** Why a request to the authentication routes failed, as the screens of the account report it. */
export type AuthFailure =
  | "wrongCredentials"
  | "wrongPassword"
  | "emailNotVerified"
  | "emailTaken"
  | "registrationRefused"
  | "wrongAddress"
  | "invalidInput"
  | "invalidToken"
  | "rateLimited"
  | "sessionLost"
  | "unreachable"
  | "outdated"
  | "unexpected";

/** Error thrown by every call of the authentication routes, carrying the failure it reports. */
export class AuthError extends Error {
  readonly failure: AuthFailure;

  constructor(failure: AuthFailure) {
    super(`The authentication request failed: ${failure}.`);
    this.name = "AuthError";
    this.failure = failure;
  }
}

/** What a sign-up leads to: a session at once, or a confirmation of the address first. */
export type SignUpOutcome = "signedIn" | "confirmEmail";

/** Error body of the server or of its authentication library: both name the failure with a code. */
interface CodedBody {
  code?: unknown;
}

/** Code with which the server or its authentication library names a failure. */
function codeOf(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) {
    return undefined;
  }

  const { code } = body as CodedBody;

  return typeof code === "string" ? code : undefined;
}

/**
 * The failure of a code of the server (`forbidden`, `origin_not_allowed`) or of its authentication library.
 *
 * A sign-up is the only request the server refuses with `forbidden`, when its registration policy does not let it in.
 */
function failureOfCode(code: string): AuthFailure {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "wrongCredentials";
    case "INVALID_PASSWORD":
      return "wrongPassword";
    case "EMAIL_NOT_VERIFIED":
      return "emailNotVerified";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "emailTaken";
    case "forbidden":
      return "registrationRefused";
    case "origin_not_allowed":
      return "wrongAddress";
    case "INVALID_TOKEN":
      return "invalidToken";
    case "VALIDATION_ERROR":
    case "INVALID_EMAIL":
    case "PASSWORD_TOO_SHORT":
    case "PASSWORD_TOO_LONG":
    case "invalid_request":
      return "invalidInput";
    case "unauthenticated":
      return "sessionLost";
    case "rate_limited":
      return "rateLimited";
    case "client_too_old":
      return "outdated";
    default:
      return "unexpected";
  }
}

/**
 * Classifies what the generated client threw for a request of the authentication routes.
 *
 * @param error - The parsed error body for a response that is not OK, or what ofetch or a validator threw.
 * @param response - The response, when the server or a proxy answered.
 */
function failureOf(error: unknown, response: Response | undefined): AuthFailure {
  if (response === undefined) {
    return isNetworkFailure(error) ? "unreachable" : "unexpected";
  }

  if (response.ok) {
    return "unexpected";
  }

  const code = codeOf(error);

  if (code !== undefined) {
    return failureOfCode(code);
  }

  return GATEWAY_STATUSES.has(response.status) ? "unreachable" : "unexpected";
}

/**
 * Client of the authentication routes, which the server serves at its root rather than under the versioned API.
 *
 * Requests carry the session cookie, are sent once and have the time limit of those of the API. Every failure is thrown
 * as an {@link AuthError}, or as an {@link AccountChangedError} when the session belongs to another account than the one
 * the request names.
 */
const authClient = createClient(createConfig({ credentials: "include", retry: 0, throwOnError: true }));

authClient.interceptors.request.use(limitTime);
authClient.interceptors.error.use(function toAuthError(error, response): Error {
  if (codeOf(error) === "account_mismatch") {
    return new AccountChangedError();
  }

  return error instanceof AuthError ? error : new AuthError(failureOf(error, response));
});

/** Where every call of the authentication routes goes: their client and the origin it calls. */
interface AuthCallOptions {
  client: Client;
  baseUrl: string;
}

/** Options of every call: the client of the authentication routes, on the origin of the page. */
function authOptions(): AuthCallOptions {
  return { client: authClient, baseUrl: window.location.origin };
}

/**
 * Sends a request that may open a session, once no other tab works for the account of the previous one.
 *
 * @throws {AuthError} The request failed, or another tab still waits for the server after a while.
 */
async function openSession<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await withSessionLock("exclusive", request);
  } catch (error) {
    throw error instanceof ApiError ? new AuthError("unreachable") : error;
  }
}

/**
 * Opens a session with an e-mail and a password; the server sets the session cookie.
 *
 * It waits for the synchronizations that other tabs run for the account of the previous session.
 */
export async function signIn(request: SignIn): Promise<void> {
  await openSession(async () => await signInCall({ ...authOptions(), body: request }));
}

/**
 * Creates an account.
 *
 * As it may open a session, it waits for the synchronizations that other tabs run, as {@link signIn} does.
 *
 * @returns `signedIn` when the server opened a session, `confirmEmail` when it sent a link to confirm the address
 *   first.
 */
export async function signUp(request: SignUp): Promise<SignUpOutcome> {
  const { data } = await openSession(async () => await signUpCall({ ...authOptions(), body: request }));

  return typeof data?.token === "string" ? "signedIn" : "confirmEmail";
}

/**
 * Ends the session of this browser; it succeeds when there is none any more.
 *
 * @param accountId - The account to sign out, `undefined` when the page showed none yet: the session then ends whoever
 *   it belongs to.
 * @throws {AccountChangedError} The session belongs to another account, which stays signed in.
 */
export async function signOut(accountId: string | undefined): Promise<void> {
  await signOutCall({ ...authOptions(), headers: accountHeaders(accountId) });
}

/**
 * Asks for another link that confirms the address of an account.
 *
 * It leaves without the session cookie: the server refuses the address of another account than that of the session, and
 * the browser may well be signed in to another one.
 *
 * The server answers the same whether it sends one or not: it sends none to an address without an account, nor to one
 * that is already confirmed.
 *
 * @param email - Address of the account.
 * @param confirmationPage - Page that the link of the e-mail opens.
 */
export async function sendConfirmationLink(email: string, confirmationPage: string): Promise<void> {
  await sendVerificationEmailCall({
    ...authOptions(),
    credentials: "omit",
    body: { email, callbackURL: confirmationPage },
  });
}

/**
 * Asks for a password reset e-mail; the server answers the same whether the address has an account or not.
 *
 * @param email - Address of the account.
 * @param redirectTo - Page that the link of the e-mail opens, with its token.
 */
export async function requestPasswordReset(email: string, redirectTo: string): Promise<void> {
  await requestPasswordResetCall({ ...authOptions(), body: { email, redirectTo } });
}

/** Sets a new password from the token of a reset link; every session of the account ends. */
export async function resetPassword(request: PasswordReset): Promise<void> {
  await resetPasswordCall({ ...authOptions(), body: request });
}

/**
 * Changes the password of the account that the page shows; every other session of the account ends.
 *
 * @throws {AccountChangedError} The session belongs to another account, whose password stays.
 */
export async function changePassword(request: PasswordChange): Promise<void> {
  await changePasswordCall({ ...authOptions(), headers: accountHeaders(shownAccountId()), body: request });
}

/** The failure of the API that an authentication failure amounts to, for the toast of the application. */
export function apiFailureOf(failure: AuthFailure): ApiFailure {
  if (failure === "unreachable" || failure === "outdated" || failure === "sessionLost") {
    return { kind: failure };
  }

  if (failure === "rateLimited") {
    return { kind: "rejected", code: "rate_limited" };
  }

  if (failure === "wrongAddress") {
    return { kind: "rejected", code: "origin_not_allowed" };
  }

  return { kind: "unexpected" };
}

/** Message keys of the failures that only the authentication routes answer. */
const AUTH_FAILURE_KEYS: Record<Exclude<AuthFailure, "registrationRefused">, string> = {
  wrongCredentials: "auth.errors.wrongCredentials",
  wrongPassword: "auth.errors.wrongPassword",
  emailNotVerified: "auth.errors.emailNotVerified",
  emailTaken: "auth.errors.emailTaken",
  wrongAddress: "errors.codes.originNotAllowed",
  invalidInput: "auth.errors.invalidInput",
  invalidToken: "auth.errors.invalidToken",
  rateLimited: "errors.codes.rateLimited",
  sessionLost: "errors.sessionLost",
  unreachable: "errors.unreachable",
  outdated: "errors.outdated",
  unexpected: "errors.unexpected",
};

/**
 * Message key of an authentication failure, in the source locale.
 *
 * @param signUpMode - Registration mode of the instance, which tells why a sign-up was refused; undefined until known.
 */
export function authFailureMessageKey(failure: AuthFailure, signUpMode: SignUpMode | undefined): string {
  if (failure !== "registrationRefused") {
    return AUTH_FAILURE_KEYS[failure];
  }

  if (signUpMode === "invite") {
    return "auth.errors.invalidCode";
  }

  return signUpMode === "closed" ? "auth.registrationClosed" : "auth.errors.registrationRefused";
}
