# Data model and API

Three ideas structure the model: identifiers are UUID v7 created by the client (so offline creation is possible), amounts are integers in minor units, and every write in a group leaves a row in a log numbered per group. The server is the source of truth: it validates, computes the shares, assigns `rev` and `seq`; clients only send intents.

<!-- #region data-model -->

```mermaid
erDiagram
  users ||--o{ memberships : "is a member"
  groups ||--o{ memberships : "has members"
  groups ||--o{ participants : "contains"
  participants ||--o| memberships : "is linked to"
  groups ||--o{ categories : "defines"
  groups ||--o{ expenses : "contains"
  categories ||--o{ expenses : "classifies"
  expenses ||--|{ expense_payers : "paid by"
  expenses ||--|{ expense_shares : "split between"
  participants ||--o{ expense_payers : "pays"
  participants ||--o{ expense_shares : "owes"
  expenses ||--o{ media : "has photos"
  groups ||--o{ change_log : "logs"
  groups ||--o{ applied_mutations : "remembers"
  users ||--o{ devices : "owns"
  session ||--o| devices : "authenticates"
  users ||--o{ payment_methods : "owns"
```

<!-- #endregion data-model -->

### Computation and retention constraints

- **Server-side balances** by SQL aggregate (sum paid minus sum owed per participant), without loading the expenses, for `GET /v1/groups/:id/balances`. A balance is a sum over a group, so it can exceed 10^12 (the cap of one amount) and 2^53: `balanceMinor` and the transfer `amountMinor` of that route are decimal strings, not JSON numbers, and `core` handles them as `bigint`.
- **Deferred account deletion.** `users.deletion_requested_at`; the request revokes every session of the account, and only signing in again before the delay cancels it; a job purges after 30 days. In one transaction per account, under the lock of the account and of each of its groups (taken in the order of their identifiers), it checks again that the request is still due, then runs the anonymization procedure of [security](security.md#personal-data-and-gdpr) in each group, with the log rows of a mutation, before deleting the account (ADR 0033):
  1. The participant linked to the account is renamed `former-` followed by four random characters (drawn again while the group already has a participant of that name), archived, and flagged `anonymized`; its `rev` goes up and the log gets a `participant` row. The name carries nothing of the account, no label is stored, and the flag, not the name, makes clients show the translated "Former member". An anonymized participant is always archived (`CHECK`), so it never takes part in the unique name index and cannot be reactivated.
  2. If the account is the `owner`, the oldest other member becomes `owner` ([ownership](functional.md#business-rules)).
  3. Deleting the account removes its membership, devices, sessions and payment methods by cascade; the log gets the `membership` rows.
- **Empty groups.** A job deletes for good a group that has had no member account for 30 days, counted from its last `membership` log row (ADR 0033).

### Routes

| Route                                                                                                          | Usage                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth/*`                                                                                                      | served by better-auth and documented separately: sign-up, sign-in, session, bearer token                                                                                                                                                                      |
| `GET /v1/server`                                                                                               | public: version, registration mode, push providers, effective limits, oldest accepted client version ([ADR 0038](../decisions/0038-server-info-serves-the-oldest-accepted-client.md))                                                                         |
| `GET, POST /v1/groups`; `GET, DELETE /v1/groups/:id`                                                           | list (paginated), creation with client UUID, read, logical deletion (owner). A group carries the token of its current invitation link for every member (`invitationToken`). Edits go through mutations. Deleted group: 410 `group_deleted` for former members |
| `GET /v1/invitations/:token`; `POST /v1/invitations/:token/join`                                               | group preview, then join by choosing a participant or creating one                                                                                                                                                                                            |
| `POST /v1/groups/:id/invitation/regenerate`                                                                    | revokes the link and creates another (owner role), under the group lock; raises the group `rev` and writes a `group` log row naming the field, never the token, so every member catches up with the new link                                                  |
| `POST /v1/groups/:id/leave`; `POST /v1/groups/:id/transfer-ownership`; `DELETE /v1/groups/:id/members/:userId` | leave, transfer ownership, remove an account (owner); online only                                                                                                                                                                                             |
| `PUT, DELETE /v1/groups/:id/archive`                                                                           | archive or unarchive the group for the current user only, outside the group log (`memberships.archived`)                                                                                                                                                      |
| GET `/v1/groups/:id/participants`, `/categories`                                                               | read; writes go through mutations                                                                                                                                                                                                                             |
| `POST /v1/groups/:id/mutations`                                                                                | ordered batch (50 at most) of outbox writes (group, expenses, participants, categories), one response per operation: applied, conflict or rejected (`replayed` if already seen)                                                                               |
| `GET /v1/groups/:id/changes?since=N`                                                                           | everything that changed since number N, paginated                                                                                                                                                                                                             |
| `GET /v1/groups/:id/snapshot?cursor=`                                                                          | full state for the first load, cursor-paginated; the client then catches up through `changes`                                                                                                                                                                 |
| `GET /v1/events`                                                                                               | single SSE stream per user: "group X moved to number N". A mere signal, no replay: after a disconnection, the client resynchronizes all its groups                                                                                                            |
| `GET /v1/groups/:id/balances`                                                                                  | balances and settlement plan computed server-side (check, and clients without a local copy)                                                                                                                                                                   |
| `POST, GET, DELETE /v1/groups/:id/expenses/:eid/attachments`                                                   | attachments, sent from a queue separate from the outbox once the mutation that creates the expense is acknowledged                                                                                                                                            |
| `GET /v1/groups/:id/export.csv`, `GET /v1/groups/:id/export.json`, `POST /v1/groups/import`                    | CSV export (formula-like cells escaped), JSON export of a group, import of a JSON export, with the participant of the account (creates a new group with new identifiers, ADR 0033)                                                                            |
| `POST, DELETE /v1/push/subscriptions`                                                                          | registered devices                                                                                                                                                                                                                                            |
| `GET, PATCH, DELETE /v1/users/me`                                                                              | profile, display name and language, account deletion (revokes every session)                                                                                                                                                                                  |
| `PUT, DELETE /v1/users/me/avatar`                                                                              | profile photo                                                                                                                                                                                                                                                 |
| `GET /v1/users/:uid/avatar`                                                                                    | profile photo of the account itself or of a member of a shared group, 404 to anyone else ([ADR 0032](../decisions/0032-profile-photo-served-to-shared-groups.md))                                                                                             |
| `GET /v1/users/me/export`                                                                                      | JSON export of the account data                                                                                                                                                                                                                               |
| `GET, POST /v1/users/me/payment-methods`; `DELETE /v1/users/me/payment-methods/:id`                            | my payment methods (values masked), at most 20                                                                                                                                                                                                                |
| `GET /v1/users/me/payment-method-reads`                                                                        | access log of my payment methods: who read them, from which group, when (paginated)                                                                                                                                                                           |
| `GET /v1/groups/:id/participants/:pid/payment-methods`                                                         | read on demand, only by the debtor of a transfer to that participant (logged, never cached)                                                                                                                                                                   |

Group roles: `owner` (deletes the group, regenerates the link, removes accounts, transfers ownership) and `member`; both edit expenses. Instance settings are environment variables (see Operations), with no admin screen in v1.

### SQL schema

The reference schema (PostgreSQL 18) is in [`schema.sql`](schema.sql), from which migration 0001 derives (portable version: next section). Conventions: UUIDv7 identifiers generated by the client for everything created in a group, timestamps in `timestamptz`, amounts in `bigint` (minor units, in the group's currency), no Postgres ENUM (`text` columns, with a `CHECK` only on a list of values that never grows: SQLite rebuilds a table to change one, so the server alone checks the others, [ADR 0040](../decisions/0040-enum-checks-only-on-closed-lists.md)).

Notes:

- Sums (payers equal amount, shares equal amount) are not checked by a trigger but by the code, at the end of each mutation (see [synchronization](synchronization.md)).
- The activity feed is derived from `change_log` and its `summary` column, without a table of its own. The log is kept in full, so the feed goes back to the creation of the group: the 90-day purge removes the data of deleted entities and `applied_mutations`, never log rows, and the `delete` row of a purged expense keeps its summary. A reimbursement is an expense of type `reimbursement`, with no dedicated table. Background jobs live in the `jobs` table.
- Each `change_log` row has a random `entry_id`, so that a client detects a log restored from a backup (see [restore detection](synchronization.md#restore-detection)); `min_valid_seq` stays for that case and for a purge of old log rows if one is ever added.
- The `users` table is better-auth's, extended; its other tables (`account`, `session`, `verification`) are generated by its CLI in the same migration. better-auth's `name` is the `display_name` column (`fields`, no second name column), and `email_verified`, `image` and `updated_at` are its own columns. `locale` defaults to `en-US`, a locale tag the clients ship.
- A device belongs to the session it registered with (`devices.session_id`, `ON DELETE CASCADE`): revoking or expiring a session removes the device and its push subscription. `schema.sql` lists `session` only because `devices` references it; the generated schema of better-auth replaces that definition.
- Deleting a group deletes its memberships (`memberships.group_id` cascades) as well as its participants, categories, expenses and log. The payers and shares of its expenses cascade from the group itself (`group_id`), not only through their expense: PostgreSQL checks the references to the deleted participants before the cascade through the expenses would reach them. A membership still refuses the deletion of a participant on its own.

### PostgreSQL and SQLite

The server supports both databases from v1, through Kysely (typed query builder). The schema above is the reference in PostgreSQL; these rules give its portable version, which serves as migration 0001 on both databases.

- Data access: Kysely with the PostgreSQL dialect (`pg`) and Kysely's built-in SQLite dialect on `bun:sqlite`, one connection per process ([ADR 0015](../decisions/0015-kysely-and-two-databases.md)). The `Database` type is written by hand. No database-specific SQL outside `db/dialect/`, which holds the few differences ([ADR 0009](../decisions/0009-dialect-differences-in-db-dialect.md)).
- Portable types: identifiers as `text` (UUID in lowercase), timestamps as `bigint` (milliseconds since the epoch, UTC) so that sorting and comparison are identical, expense dates as `text` `YYYY-MM-DD`, JSON as serialized `text`, binaries as `blob`/`bytea`, booleans converted by a Kysely plugin (`boolean` on PostgreSQL, `integer` 0/1 on SQLite), currency as `text` with `CHECK (length(currency) = 3)`.
- Case-insensitive uniqueness: a `name_key` column (name normalized and lowercased by the application) with a partial unique index (`WHERE archived = false`, supported by both databases), instead of indexes on `lower(...)`.
- Composite keys `(id, group_id)`: kept in both databases (foreign keys enabled in SQLite by `PRAGMA foreign_keys = ON`). `ON DELETE SET NULL (category_id)` does not exist in SQLite: the reset of the category is done by the application in the same transaction as the deletion, with a log entry for each affected expense.
- Payer and share sums: checked by the code at the end of each mutation, in its savepoint (the server computes the shares with `core`, compares to the sum of the payers), tested on both databases. No deferred trigger: a check done at commit would fail the whole batch instead of a single mutation.
- Log counter and group lock: both use the group row, with the same statements on both databases. A batch first takes the lock without consuming a number, `UPDATE groups SET change_seq = change_seq WHERE id = ?`, before any read; then each log row takes its number with `UPDATE groups SET change_seq = change_seq + 1 WHERE id = ? RETURNING change_seq`. PostgreSQL locks the row, at `READ COMMITTED`; SQLite has only one writer at a time, so its transactions start with `BEGIN IMMEDIATE`. The number is the `RETURNING` value, never one read earlier, and a replayed or rejected mutation consumes none (exact order of a batch: [synchronization](synchronization.md#applying-a-mutation-on-the-server)).
- Background jobs: a small queue in a `jobs` table (type, payload, `run_at`, state, attempts, `locked_until` lease, retry with backoff), which takes its jobs with `FOR UPDATE SKIP LOCKED` on PostgreSQL and simply in an exclusive transaction on SQLite; a job whose lease expired is taken again, so handlers are idempotent (ADR 0015). Jobs are rare (tombstone purge, removal of media files that no row references, account deletion, empty-group cleanup, push and e-mail sending).
- SQLite settings: WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`, `synchronous = NORMAL`. A single server instance per file.
- Migrations: Kysely's Migrator, with a small wrapper that keeps the fingerprint of each migration and refuses a migration modified after publication. Advisory lock on PostgreSQL so that a single instance migrates.
- The minimal compose (`docker/compose.minimal.yaml`) uses SQLite (a single container, a single file to back up); the complete compose (`docker/compose.yaml`) uses PostgreSQL.
- When to choose which (to put in the docs): SQLite for a family or small-team instance, PostgreSQL for many users. SSE, rate limiting and signals are in memory, hence a single server instance in v1; multi-instance (`LISTEN/NOTIFY`, database-backed limiting) is postponed. There is no automatic migration from one database to the other in v1; the JSON group export allows moving from one to the other group by group.
- Authentication: better-auth shares the server's Kysely instance on PostgreSQL and SQLite (ADR 0015); its tables keep its own column types (dates, booleans), the only exception to the portable types, and its schema is written into migration 0001. Telemetry stays disabled. Its user table is the only one: it is called `users` (`modelName`), its identifiers are UUIDs (`generateId`), its `name` is mapped to `display_name` through `fields`, and `locale`, `avatar_key`, `deletion_requested_at` are added to it through `additionalFields`.
- A conformance test compares the results of the same scenarios on both databases (the complete integration suite runs on both: see [tests.md](tests.md)).

### OpenAPI specification (sketch)

This sketch fixes the general shape of the API. The real specification comes out of the server's `zod-openapi` routes and is exported to `packages/client/openapi.json`. The working file is `openapi.yaml`, next to this document.

- No PUT or PATCH per resource: all group writes go through `POST /groups/{groupId}/mutations`, a single entry point for the outbox. Exceptions: creating, importing and deleting a group, member actions (join, leave, remove, transfer), attachments, payment methods, and what belongs to the user rather than to the group (personal archive, profile, profile photo), which stays outside the group log.
- Amounts: integers in minor units, capped at 10^12, in the group's currency. `PositiveMinorUnits` (1 to 10^12) for an expense total and a payer, `MinorUnits` (0 to 10^12) for a share, which can be zero. An expense carries `currencyCode`, which must equal the group's (`currency_mismatch` otherwise), and the group currency is locked once the group has an expense, even a deleted one (`currency_locked`).
- OpenAPI 3.1: the Dart generator will have to accept it, including the discriminated union of mutations (`oneOf` on `type`), which the phase 0 spike verifies.
- Evolution: request schemas are strict; response schemas may grow (a field, an enum value, a looser bound) and the generated clients read them openly. An entity kind of the log or a split method added later is gated by the version of the app ([ADR 0041](../decisions/0041-responses-evolve-without-breaking-older-clients.md)).

The full sketch is in [`openapi.yaml`](openapi.yaml).
