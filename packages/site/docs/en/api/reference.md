# API reference

<script setup>
import { VPButton } from "vitepress/theme";
</script>

Everything a client does goes through this HTTP API. The routes and schemas of the explorer are generated from the OpenAPI document that the server's own routes produce (`packages/client/openapi.json`, OpenAPI 3.1). A running server serves it at `GET /v1/doc`. The [Bruno](https://www.usebruno.com) collection of the repository, `bruno/spendid`, holds a request for each route.

<div class="api-explorer-button">
  <VPButton theme="brand" href="./explorer" target="_blank">
    <span class="vp-external-link-icon">Open the API explorer</span>
  </VPButton>
</div>

## Basics

- The versioned API is under `/v1`. Bodies are JSON, except the uploads of photos, which are `multipart/form-data`.
- Identifiers are UUIDs. A client creates the identifiers of what it adds, preferably as UUIDv7.
- Amounts are integers in the minor unit of the group's currency: `1200` is 12.00 EUR.
- An error answers with an <a href="./explorer#models/ErrorBody" target="_blank"><code>ErrorBody</code></a>: a stable <a href="./explorer#models/ErrorCode" target="_blank"><code>code</code></a> to act on and a `message` for a person.
- The writes of a group go through one route, <a href="./explorer#tag/synchronization/POST/groups/{groupId}/mutations" target="_blank" v-pre><code>POST /v1/groups/{groupId}/mutations</code></a>, which can be replayed safely: each mutation carries its own `mutationId`.
- The activity of a group, <a href="./explorer#tag/synchronization/GET/groups/{groupId}/activity" target="_blank" v-pre><code>GET /v1/groups/{groupId}/activity</code></a>, answers its log newest first, page by page with `before`, without the state of the entities: each entry names its author and the participants it is about, by name, so that a client shows it without a copy of the group. An account that left the group or was deleted shows as the participant it was linked to, under the name that participant has now. With `expenseId`, it answers the entries of that expense alone.
- The recent activity, <a href="./explorer#tag/synchronization/GET/users/me/activity" target="_blank" v-pre><code>GET /v1/users/me/activity</code></a>, answers the entries of every group of the account in one feed, newest first, page by page with the opaque cursor `before`: each entry is that of the activity of its group, with the identifier and title of the group. Only the groups the account is a member of count: a group it archived, a deleted group and a group it left or was removed from show nothing.
- The list of the groups, <a href="./explorer#tag/groups/GET/groups" target="_blank" v-pre><code>GET /v1/groups</code></a>, gives each group a `summary`: the balance of the member and the total spent without reimbursements, as decimal strings, the number of active participants with the first five of them, and the newest entry of the activity, `null` without any. A client shows the list without a copy of each group; the summary is never part of the group it synchronizes.
- The synchronization routes (snapshot, changes and mutations), the activity, the recent activity and the list of the groups accept an `x-spendid-client: <platform>/<major>.<minor>.<patch>` header, and answer 426 to a version older than [`MIN_CLIENT_VERSION`](../self-hosting/configuration#server).
- Requests are validated strictly, but responses can grow from one version of the server to the next: a client ignores a field it does not know, keeps a value of an enum it does not know instead of failing, and does not check lengths or ranges. A new kind of change or split method waits for the version of the app that knows it: an older app gets no change of that kind, and reads an expense split that way as split by `amounts`.
- <a href="./explorer#tag/instance/GET/server" target="_blank"><code>GET /v1/server</code></a> answers the version of the server, its registration mode, whether it sends e-mails, its push services and limits, and its `MIN_CLIENT_VERSION` (`null` without one), without a session and even to a client too old for the synchronization routes: an app reads it to tell its user to update.
- `GET /health`, outside `/v1`, answers `{"status":"ok"}` without a session. `GET /ready` is meant for monitoring, on the internal network: see [health, logs and stop](../self-hosting/operations#health-logs-and-stop).

## Authentication

Every route of `/v1`, except `GET /v1/doc` and `GET /v1/server`, needs a session. Accounts and sessions are under `/auth`, outside `/v1`: the document describes the routes that the clients call, under <a href="./explorer#tag/authentication/POST/auth/sign-up/email" target="_blank">Authentication</a>, with the root of the instance as their server, and not the others.

| Route                               | Body                                                        | Does                                                                               |
| ----------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `POST /auth/sign-up/email`          | `email`, `password`, `name`, `locale?`, `registrationCode?` | Creates an account, see [registration](../self-hosting/configuration#registration) |
| `POST /auth/sign-in/email`          | `email`, `password`                                         | Opens a session                                                                    |
| `POST /auth/sign-out`               | none                                                        | Closes the current session                                                         |
| `GET /auth/list-sessions`           |                                                             | Lists the sessions of the account                                                  |
| `POST /auth/revoke-session`         | `token`                                                     | Closes one of them                                                                 |
| `POST /auth/change-password`        | `currentPassword`, `newPassword`                            | Changes the password and closes the other sessions                                 |
| `POST /auth/request-password-reset` | `email`                                                     | Sends a reset link; needs [e-mail](../self-hosting/configuration#e-mail)           |

A password has 10 to 128 characters. With e-mail configured, an account confirms its address before it can sign in.

A session lasts 90 days, extended each day it is used: a device left unused for 90 days signs in again. A session that ends, whether signed out, revoked, replaced by a password change or reset, or expired, also ends the event stream of its device (`GET /v1/events`).

A sign-in, and a sign-up that needs no confirmation, answer with the session token in the `set-auth-token` response header. Scripts and apps send it back with each request:

```txt
Authorization: Bearer <token>
```

A browser gets the same session as a `Secure`, `HttpOnly` cookie. Writes are only accepted from the [allowed origins](../self-hosting/configuration#server), and the routes that spend or guess a password are rate limited, answering 429 with `retry-after`, as are the joins, the imports, the exports and the uploads of images (see the [limits](../self-hosting/configuration#server)).
