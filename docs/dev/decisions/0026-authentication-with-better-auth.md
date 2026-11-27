# 0026. Authentication with better-auth

- Status: accepted
- Date: 2026-11-27
- Issue: #29

## Context

[ADR 0015](0015-kysely-and-two-databases.md) showed that better-auth runs on the server's Kysely instance on both databases, and kept it as a development dependency until this task. The plan sets the rules of accounts and sessions ([security](../plan/security.md#authentication-and-sessions), [functional](../plan/functional.md#business-rules), [data-api](../plan/data-api.md)): passwords of at least 10 characters, a session cookie for the web and a bearer token for the app, one revocable session per device, an `Origin` check on writes, registration `open`, `invite` or `closed`, rate limits per IP and per account, e-mails only with SMTP, and a deletion request that revokes every session.

A few points were left open by the plan:

- better-auth answers its own errors with its own body (`{ code, message }`, codes such as `PASSWORD_TOO_SHORT`), while ADR 0022 gives the server a closed catalogue. Turning every better-auth error into a catalogue code was rejected: its 422 `USER_ALREADY_EXISTS` and its other specific codes have no counterpart, and the clients would lose them.
- better-auth's rate limiter counts per IP and per path only, reads the IP from `X-Forwarded-For` without a trusted proxy setting, and answers 429 with its own body and an `X-Retry-After` header.
- better-auth sends e-mails through callbacks; Bun has no SMTP client.
- With an SMTP server, verifying an address can either block the sign-in until the link is opened, or only record it.

## Decision

- better-auth 1.7.27 becomes a dependency of `@spendid/server`, configured in `src/auth/auth.ts` with the table mapping of ADR 0015 and served under `/auth/*`. Its telemetry is off, and the server refuses to start when `BETTER_AUTH_TELEMETRY` is true. Its routes that would change an account outside spendid's rules (`/update-user`, `/change-email`, `/delete-user`) are not served; the profile changes through `PATCH /v1/users/me`, which writes better-auth's own columns through its internal adapter.
- The session cookie is `__Secure-better-auth.session_token`, always `Secure`, `HttpOnly` and `SameSite=Lax`, whatever the scheme of `BASE_URL` (browsers accept a `Secure` cookie from `http://localhost`). The contract names it so. The app uses the `bearer` plugin, with signed tokens only.
- `/auth/*` answers better-auth's error body, except for spendid's own checks, which are thrown out of better-auth (`onAPIError.throw`) and answered by the global error handler with a catalogue code: 403 `forbidden` for a refused sign-up (registration closed, or no valid code in `invite` mode; the client knows the mode from `GET /v1/server`), 400 `invalid_request` for a display name outside 1 to 60 characters or an invalid locale at sign-up, 403 `forbidden` for a write from a foreign origin, 429 `rate_limited` with `retry-after`, 413 `payload_too_large` above 64 KiB. Routes of `/v1` that need an account answer 401 `unauthenticated` without a valid session.
- Every write (any method but `GET`, `HEAD`, `OPTIONS`) whose `Origin` is not that of `BASE_URL` or of `WEB_URLS` is refused, as is a write that carries a cookie without `Origin`. A write with neither, as the app sends it with its bearer token, passes.
- Rate limits are spendid's own middleware in front of better-auth, whose limiter is off: fixed windows in memory, per client address (the last address of `X-Forwarded-For` with `TRUST_PROXY`, the socket otherwise) and per account (the lowercased `email` of the body), on sign-in, sign-up, password reset request, password reset and the resend of the verification e-mail. The limits are constants of `src/middlewares/auth-rate-limit.ts`.
- Changing the password always revokes the other sessions, whatever the client sends; a password reset revokes all of them. A deletion request revokes every session in the transaction that sets `deletion_requested_at`, and only a successful e-mail sign-in clears it.
- With `SMTP_URL`, a new account must open the link of its verification e-mail before it signs in (`requireEmailVerification`), and a forgotten password is reset by e-mail. Without it, no e-mail is sent, addresses stay unverified and sign-in is not blocked. E-mails belong to their own service (`src/services/emails.ts`), which better-auth only calls with the account and the link. They are plain text, taken from the `emails` category of `src/locales/en-US.json`, the single file of the server's texts, in the language of the account, English when a text is missing, and sent by nodemailer (`src/mail/mailer.ts`).

### Dependencies

| Package       | Version | Kind                                                      | License |
| ------------- | ------- | --------------------------------------------------------- | ------- |
| `better-auth` | 1.7.27  | dependency of `@spendid/server` (was a dev dependency)    | MIT     |
| `nodemailer`  | 10.6.1  | dependency of `@spendid/server`, ships its own type files | MIT-0   |

License check: the packages better-auth brings are those listed in ADR 0015 (`@better-auth/*`, `better-call`, `@better-fetch/fetch`, `jose`, `nanostores`, `defu`, `rou3`, `set-cookie-parser`, `@noble/hashes`, `@noble/ciphers`), all MIT, checked again in the installed tree. nodemailer has no dependency; MIT-0 is MIT without the attribution clause. All are compatible with AGPL-3.0-or-later. nodemailer 10.6.1 was published seven days before this decision, the cooldown of ADR 0018.

## Consequences

- Clients handle two error bodies under `/auth/*`: better-auth's for its own errors, and `ErrorBody` for 403, 400 (sign-up fields), 413 and 429. Everything under `/v1` uses `ErrorBody` only.
- Rate limits hold for one server instance; several instances would each count on their own, which v1 does not support anyway.
- A later route that needs an account adds its path to `ACCOUNT_PATHS` (`src/app.ts`) and reads `c.var.account`.
- An upgrade of better-auth can change its routes or its error codes: the authentication tests cover each flow the clients use.
