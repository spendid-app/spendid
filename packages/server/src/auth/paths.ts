/** Path under which better-auth serves its routes. */
export const AUTH_PREFIX = "/auth";

/** Path of the e-mail sign-up route of better-auth, under the authentication prefix. */
export const SIGN_UP_PATH = "/sign-up/email";

/** Path of the e-mail sign-in route of better-auth, under the authentication prefix. */
export const SIGN_IN_PATH = "/sign-in/email";

/** Path of the route of better-auth that sends a password reset e-mail. */
export const REQUEST_PASSWORD_RESET_PATH = "/request-password-reset";

/** Path of the route of better-auth that sets a new password from a reset link. */
export const RESET_PASSWORD_PATH = "/reset-password";

/** Path of the route of better-auth that sends the e-mail verification link again. */
export const SEND_VERIFICATION_EMAIL_PATH = "/send-verification-email";

/** Path of the route of better-auth that changes the password of the signed-in account. */
export const CHANGE_PASSWORD_PATH = "/change-password";

/** Path of the route of better-auth that checks the password of the signed-in account. */
export const VERIFY_PASSWORD_PATH = "/verify-password";

/** Path of the route of better-auth that ends the session of the request. */
export const SIGN_OUT_PATH = "/sign-out";

/** Path of the route of better-auth that lists the sessions of the signed-in account. */
export const LIST_SESSIONS_PATH = "/list-sessions";

/** Path of the route of better-auth that ends one session of the signed-in account. */
export const REVOKE_SESSION_PATH = "/revoke-session";

/** Path of the route of better-auth that ends every session of the signed-in account but that of the request. */
export const REVOKE_OTHER_SESSIONS_PATH = "/revoke-other-sessions";

/** Path of the route of better-auth that ends every session of the signed-in account; no client calls it. */
export const REVOKE_SESSIONS_PATH = "/revoke-sessions";
