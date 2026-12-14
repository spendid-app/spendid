import { AUTH_BASE_PATH, AUTH_ROUTES, GATEWAY_STATUSES } from "../config/api";
import type { SignUpMode } from "../queries/serverInfo";
import type { ApiFailure } from "./errors";

/** Why a request to the authentication routes failed, as the screens of the account report it. */
export type AuthFailure =
  | "wrongCredentials"
  | "emailNotVerified"
  | "emailTaken"
  | "registrationRefused"
  | "invalidInput"
  | "invalidToken"
  | "rateLimited"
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

/** Credentials of a sign-in. */
export interface SignInRequest {
  email: string;
  password: string;
}

/** Fields of a sign-up; the registration code only on an instance that asks for one. */
export interface SignUpRequest extends SignInRequest {
  name: string;
  locale: string;
  registrationCode?: string;
}

/** New password of a reset, with the token of the link that the e-mail carried. */
export interface PasswordResetRequest {
  token: string;
  newPassword: string;
}

/** Error body of the server or of its authentication library: both name the failure with a code. */
interface CodedBody {
  code?: unknown;
}

/** Body of a sign-up: the session token, null while the address waits for its confirmation. */
interface SignUpBody {
  token?: unknown;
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
 * The failure of a code of the server (`forbidden`, `rate_limited`) or of its authentication library.
 *
 * A sign-up is the only request the server refuses with `forbidden`, when its registration policy does not let it in.
 */
function failureOfCode(code: string): AuthFailure {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "wrongCredentials";
    case "EMAIL_NOT_VERIFIED":
      return "emailNotVerified";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "emailTaken";
    case "forbidden":
      return "registrationRefused";
    case "INVALID_TOKEN":
      return "invalidToken";
    case "VALIDATION_ERROR":
    case "INVALID_EMAIL":
    case "PASSWORD_TOO_SHORT":
    case "PASSWORD_TOO_LONG":
    case "invalid_request":
      return "invalidInput";
    case "rate_limited":
      return "rateLimited";
    case "client_too_old":
      return "outdated";
    default:
      return "unexpected";
  }
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/** Classifies a response that is not OK. */
async function failureOfResponse(response: Response): Promise<AuthFailure> {
  const code = codeOf(await readBody(response));

  if (code !== undefined) {
    return failureOfCode(code);
  }

  return GATEWAY_STATUSES.has(response.status) ? "unreachable" : "unexpected";
}

/**
 * Sends a JSON body to an authentication route of the instance, on the origin of the page.
 *
 * @returns The body of the answer.
 * @throws {AuthError} When the server cannot be reached or refuses the request.
 */
async function post(path: string, body: object): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(new URL(`${AUTH_BASE_PATH}${path}`, window.location.origin), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "include",
    });
  } catch {
    throw new AuthError("unreachable");
  }

  if (!response.ok) {
    throw new AuthError(await failureOfResponse(response));
  }

  return await readBody(response);
}

/** Opens a session with an e-mail and a password; the server sets the session cookie. */
export async function signIn(request: SignInRequest): Promise<void> {
  await post(AUTH_ROUTES.signIn, request);
}

/**
 * Creates an account.
 *
 * @returns `signedIn` when the server opened a session, `confirmEmail` when it sent a link to confirm the address
 *   first.
 */
export async function signUp(request: SignUpRequest): Promise<SignUpOutcome> {
  const body = await post(AUTH_ROUTES.signUp, request);
  const { token } = (body ?? {}) as SignUpBody;

  return typeof token === "string" ? "signedIn" : "confirmEmail";
}

/** Ends the session of this browser. */
export async function signOut(): Promise<void> {
  await post(AUTH_ROUTES.signOut, {});
}

/**
 * Asks for a password reset e-mail; the server answers the same whether the address has an account or not.
 *
 * @param email - Address of the account.
 * @param redirectTo - Page that the link of the e-mail opens, with its token.
 */
export async function requestPasswordReset(email: string, redirectTo: string): Promise<void> {
  await post(AUTH_ROUTES.requestPasswordReset, { email, redirectTo });
}

/** Sets a new password from the token of a reset link; every session of the account ends. */
export async function resetPassword(request: PasswordResetRequest): Promise<void> {
  await post(AUTH_ROUTES.resetPassword, request);
}

/** The failure of the API that an authentication failure amounts to, for the alert of the application. */
export function apiFailureOf(failure: AuthFailure): ApiFailure {
  if (failure === "unreachable" || failure === "outdated") {
    return { kind: failure };
  }

  if (failure === "rateLimited") {
    return { kind: "rejected", code: "rate_limited" };
  }

  return { kind: "unexpected" };
}

/** Message keys of the failures that only the authentication routes answer. */
const AUTH_FAILURE_KEYS: Record<Exclude<AuthFailure, "registrationRefused">, string> = {
  wrongCredentials: "auth.errors.wrongCredentials",
  emailNotVerified: "auth.errors.emailNotVerified",
  emailTaken: "auth.errors.emailTaken",
  invalidInput: "auth.errors.invalidInput",
  invalidToken: "auth.errors.invalidToken",
  rateLimited: "errors.codes.rateLimited",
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
