# Security and privacy

### Threat model

We protect: a group's data against non-members, payment methods against any database or backup leak, accounts against session theft and credential stuffing. We do not claim to protect against the instance administrator: they can read the database. Amounts and expense titles are therefore not end-to-end encrypted (that would be incompatible with search, exports and simple restoration); this is a documented choice in the site's privacy page.

### Authentication and sessions

- Passwords hashed by better-auth (scrypt), minimum length 10, no composition rules. E-mail verification only if an SMTP is configured. Rate limiting on sign-in, sign-up, reset and password change (per IP and per account, in memory). better-auth's `/verify-password` is not served: no client needs it, and it would let a stolen session guess the password.
- Web: `HttpOnly`, `Secure`, `SameSite=Lax` session cookie, `Origin` check on every write. Mobile: bearer token stored in the keystore (flutter\_secure\_storage). Each device has its own session, revocable from the settings; changing the password revokes the others. A session lasts 90 days, extended each day it is used. Every end of a session (sign-out, revocation, password change or reset, deletion request, expiry) ends the event streams opened with it; an account holds at most `EVENT_STREAMS_PER_ACCOUNT` streams (10 by default), and one more ends the oldest.
- Registrations can be closed or subject to an invitation code defined by an environment variable. In invitation mode, a valid group invitation link also works as a registration code; when registrations are closed, it does not. There is no administrator role in the app in v1: administration goes only through environment variables.

### Authorization

- Any access to a `/groups/{id}/...` route goes through a membership middleware that returns 404 (not 403) to non-members, so as not to reveal the existence of a group, except 410 `group_deleted` for former members of a deleted group (they knew it). All members edit expenses; deleting the group, regenerating the link and removing accounts are reserved to the owner.
- The invitation link is a random 128-bit token, with no expiration; every member reads it to share it, and only the owner regenerates it, which invalidates the old one. The token never appears in a log row or its summary, nor in the server logs, and the preview of a link does not repeat it. Joining is rate-limited, and so is importing a group, which writes a whole group at once (per account and per address, in memory). Every request body is limited before a route reads it: 1 MiB by default, 64 KiB for authentication, and more only for the routes that need it: the uploads of photos, and the import of a group, whose body may hold the largest export of a group within the limits of the instance, about 262 MiB with the default limits. A body sent in chunks to one of these is read only once its sender is signed in and within the rate limit.
- Risks accepted in v1: a leaked invitation link grants the rights of a member (the owner can regenerate the link and remove accounts; logical deletion of expenses limits the damage); a participant without an account is claimed by the first person who joins.
- Also accepted in v1, for payment methods: any member, a stranger holding a leaked invitation link included, can invent a debt. They record an expense paid by a participant and shared with themselves alone, which makes them its debtor in the settlement plan, read the payment methods of the account linked to that participant, then delete the expense.
  - What remains: the read in the owner's access log (reader, group, time), and in the group log the creation and the deletion of the expense, with their author, its title and its amount, which the purge keeps.
  - What weakens it: an owner of the group who does this can then delete the group, whose log the purge removes with it, leaving the read without its group; a reader whose account is deleted leaves the read without a reader, and the group log with an account identifier that no longer names anyone.
  - Planned mitigation: telling the owner of each read ([#173](https://github.com/spendid-app/spendid/issues/173), phase 4), which brings an abuse to light without preventing it.
- Media served through an authenticated route (never a guessable public URL), with `Content-Disposition` and `X-Content-Type-Options: nosniff`. Images are re-encoded by sharp (EXIF stripped, dimensions capped): the original file is never served.

### Payment methods (IBAN, phone, PayPal, link)

- Encrypted storage: AES-256-GCM, random 96-bit nonce, the key derived (HKDF) from the `SECRET_KEY` variable with a context specific to payment methods; `key_version` allows rotation, with `SECRET_KEY_VERSION` and `SECRET_KEY_PREVIOUS` ([ADR 0030](../decisions/0030-rotation-of-the-payment-method-key.md)). `SECRET_KEY` is kept separately from backups.
- They belong to an account, not to a group. Outside the synchronization log, outside the snapshot, outside JSON group exports and backups, outside application logs and error reports (list of fields to mask in LogLayer).
- Default visibility: only the debtor of a transfer to the owner of the payment methods can read them, that is a member whose participant pays the owner's participant in the current settlement plan of a shared group, and only on explicit request (on-demand `GET`, no preloading). Each read by another account is recorded in an access log that the owner consults through `GET /v1/users/me/payment-method-reads`. A member can make themselves a debtor with an expense they invent: an accepted risk, described under [authorization](#authorization).
- The owner changes the label of a payment method, or its value with its kind, without reading the former value back; the identifier is kept and a new value is encrypted with the current key ([ADR 0046](../decisions/0046-route-to-change-a-payment-method.md)). The access log keeps its earlier reads. It records reader, group and time, never which payment methods were answered nor their values: a read answered them as they were at its time, so after a change its reader may still hold the former value, and nothing in the log says that it changed since.
- No offline reading: the response is cached neither in Dexie nor in Drift.
- Validation: IBAN (mod 97 key), phone E.164, PayPal (e-mail or name), link in https only, domains neither resolved nor tracked by the server. Display masked by default with "show" and "copy" actions.

### Web application

- Headers sent by Hono (`secureHeaders`) on every response: strict CSP (no inline, `default-src 'self'`), `Referrer-Policy: no-referrer`, minimal `Permissions-Policy`. HSTS is recommended and set by the reverse proxy, whose examples add nothing else ([ADR 0047](../decisions/0047-security-headers-from-the-server.md)).
- CORS, with credentials, only for the origins of `BASE_URL` and `WEB_URLS`; any other origin gets no CORS header.
- No `v-html` on user data (lint rule). External links with `rel="noopener noreferrer"`.
- Service worker: only caches static resources and keeps no API response containing a payment method.

### Personal data and GDPR

- Data collected: e-mail, display name, group content, devices (name, platform, push endpoint). No telemetry, no tracker, including in the mobile app (the foss flavor ships no Google library).
- Account deletion: the request revokes every session of the account; 30-day grace period, cancelled only by signing in again, then deletion of the account, devices and payment methods. A participant is an entry of the group, which an account may link to: the deletion removes that link and leaves the participant unchanged, so that balances and the activity of the group stay as they were (ADR 0045).
- Deletion, in each group of the account, all in one transaction for the account: (1) if the account was the `owner`, ownership passes to the oldest other member; (2) the account is deleted, which removes its membership; its participant keeps its name and its state, and becomes a participant without an account, which another account may claim by joining. In the same transaction, the expenses the account created forget their author in every group, those it had left included (`createdBy` becomes null, without a new revision). No account identifier and no account data (e-mail, display name, photo, payment methods) stay reachable. The activity feed names the actor of an entry by its participant, never by its account: the entries of a deleted account, as those of an account that left, show the participant it was linked to, under the name that participant has now.
- Export: the user can download their data (profile, groups, expenses) as JSON. The CSV export of a group puts an apostrophe before every `=`, `+`, `-`, `@`, tab or carriage return that starts a cell, and before any of them or a quote that follows a semicolon or a line break inside a cell, spaces in between included: a spreadsheet whose list separator is a semicolon starts a new cell there whatever the quotes, and must never run user text as a formula.

### Supply chain and secrets

- Docker images pinned by version and digest, `bun install --frozen-lockfile`, `pub get` with lockfile, Dependabot, `bun audit` and `osv-scanner` in CI.
- No secret in the repository; sensitive variables (`SECRET_KEY`, database password, SMTP) can also be passed by file (`*_FILE`) for Docker secrets. `SECRET_KEY` rotation documented (re-encryption command).
- Reporting policy: `SECURITY.md` with the contact address security@maelchiotti.dev and GitHub's private reporting feature; `CODE_OF_CONDUCT.md` names conduct@maelchiotti.dev. The general contact address is contact@maelchiotti.dev.
- Automated security tests: an integration test walks all the OpenAPI routes with a non-member account and requires 404 (410 `group_deleted` for former members of a deleted group), another verifies that no synchronization response or export contains a payment method.
