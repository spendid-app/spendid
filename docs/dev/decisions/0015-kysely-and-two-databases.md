# 0015. Kysely and two databases

- Status: accepted
- Date: 2026-11-24
- Issue: #24

## Context

[ADR 0004](0004-two-databases-kysely.md) keeps PostgreSQL and SQLite behind Kysely, and [ADR 0009](0009-dialect-differences-in-db-dialect.md) puts their differences in `db/dialect/`. Four questions were left to this spike ([data-api](../plan/data-api.md#postgresql-and-sqlite)): which SQLite dialect runs on `bun:sqlite`, whether the log counter (`UPDATE groups SET change_seq = change_seq + 1 … RETURNING change_seq`) stays contiguous under concurrent transactions on both databases, whether better-auth runs on both, and how the `jobs` queue works. The test database (P0-10) and migration 0001 (P1-01) build on the answer.

The spike code is `packages/server/src/db/` and the tests of `packages/server/tests/db/`, run on SQLite (temporary file) and PostgreSQL 18 (Bun 1.4.5, Kysely 0.29.9, `pg` 8.23.1, better-auth 1.7.27).

### Findings

1. **SQLite dialect.** The `SqliteDialect` built into Kysely runs on `bun:sqlite` as is: since Bun 1.4, a statement has the `reader` property, `all`, `run` and `iterate` that the Kysely driver calls. Only the declared types differ (Kysely passes the bindings as one array, `bun:sqlite` declares them as separate arguments), which a small typed adapter covers. The community dialect `kysely-bun-sqlite` and a dialect written for this repository are not needed.
2. **`BEGIN IMMEDIATE` is required.** The Kysely SQLite driver starts transactions with a plain `BEGIN`, which takes the write lock only at the first write. With 4 processes of 5 writers that read before writing (as a batch would if it read `applied_mutations` before taking the group lock, which [ADR 0021](0021-log-entry-identifiers-and-batch-order.md) rules out), 16 of the 20 writers failed at once with `database is locked`: `busy_timeout` does not apply when a read lock cannot be upgraded. With `BEGIN IMMEDIATE`, the 20 writers succeeded with numbers 1 to 20.
3. **One SQLite connection per process.** Kysely serializes the queries of its single SQLite connection with a mutex, so in-process transactions never interleave. A second `bun:sqlite` connection to the same file in the same process is harmful: `bun:sqlite` is synchronous, so a connection waiting for the lock blocks the event loop, including the transaction that holds the lock; measured, the waiting connection froze the process for the whole `busy_timeout`, then failed. Reads also queue behind the waiting transactions: a read issued during 20 queued writes ran after all of them.
4. **PostgreSQL counter.** At `READ COMMITTED`, the default level, 20 writers through a pool of 10 connections got numbers 1 to 20; a reader polling the log during the writes never saw a gap; writers that rolled back after taking their number left no gap, since the counter rolls back with them (unlike a sequence). At `REPEATABLE READ`, 4 of 5 concurrent writers failed with `could not serialize access due to concurrent update`. A value of `change_seq` read before the `UPDATE` may be stale: only the `RETURNING` value counts.
5. **Integer types.** `pg` returns `bigint` and `count(*)` as strings, `bun:sqlite` returns numbers.
6. **Migrations.** The Kysely Migrator (from `kysely/migration` since 0.29) applies the same migration on both and has nothing left to apply on a second run. On PostgreSQL it runs the migrations in one transaction and takes a session advisory lock with a timeout, so a second instance waits. On SQLite, Kysely declares no transactional DDL: a migration that fails halfway keeps its first statements, although SQLite itself supports DDL in a transaction.
7. **better-auth.** It starts on both through `database: { db, type, transaction: true }`, which reuses the server's Kysely instance; its migration creates `users`, `session`, `account` and `verification`, then sign-up and sign-in succeed. `modelName: "users"`, `fields` (snake_case columns), `additionalFields` with `fieldName` and `advanced.database.generateId` (UUIDv7) give the table of the plan. Its dates are `timestamptz` on PostgreSQL and ISO 8601 text on SQLite, its booleans `boolean` and `0`/`1`. Telemetry is off by default, but the `BETTER_AUTH_TELEMETRY` variable turns it on even when the options set `telemetry.enabled: false`.
8. **Job claiming.** The claim query below gave each of 8 due jobs to exactly one of 5 concurrent workers on both databases, and gave back a job whose lease had expired.

## Decision

### Data access

- `openDatabase(url)` (`src/db/database.ts`) opens `postgres://…`, `postgresql://…` or `sqlite:///path` (read as a file URL, so Windows paths work) and returns the Kysely instance with its engine (`postgres` or `sqlite`, the names better-auth uses).
- SQLite (`src/db/dialect/sqlite.ts`): the built-in Kysely `SqliteDialect` on `bun:sqlite`, through a typed adapter, with a driver whose transactions start with `BEGIN IMMEDIATE`. Every connection gets `journal_mode = wal`, `foreign_keys = on`, `busy_timeout = 5000` and `synchronous = normal`. The process opens each file once, and every user of the database (repositories, jobs, better-auth) shares that Kysely instance.
- PostgreSQL (`src/db/dialect/postgres.ts`): `PostgresDialect` on a `pg` pool of 10 connections. Write transactions stay at `READ COMMITTED`.
- The pool converts `int8` to a number and throws a `RangeError` outside the safe integer range instead of losing precision, so both databases return numbers. The parser is set on the pool, not with the global `pg.types.setTypeParser`.
- The log counter is the single mechanism of ADR 0004, confirmed: the number of a log entry is the value returned by the `UPDATE … RETURNING`, the `(group_id, seq)` primary key of `change_log` refuses a duplicate, and a rolled back mutation leaves no gap.
- Server tests read `TEST_DATABASE_URL` (default `postgres://spendid:spendid@localhost:5433/spendid_test`; the name must end with `_test`). The CI job of the server runs a `postgres:18` service on port 5433 until P0-10 provides the test compose file.

### Rules for P1-01 and P1-03

- better-auth's four tables keep better-auth's column types (dates, booleans): they are the only exception to the portable types. The fields that spendid adds to `users` through `additionalFields` follow the portable rules (`deletion_requested_at` as a `number` of milliseconds).
- better-auth's schema is generated once and written into migration 0001, never computed at startup, so that an upgrade of better-auth cannot change the database silently.
- The server sets `telemetry: { enabled: false }` and refuses to start when `BETTER_AUTH_TELEMETRY` is set to a true value.
- On SQLite, the migration wrapper makes each migration atomic (by declaring transactional DDL in the dialect adapter), so that a failed migration leaves nothing behind.

### Job queue

The `jobs` table holds one row per job: `type`, `payload` (JSON as text), `run_at`, `state` (`queued`, `running`, `done`, `failed`), `attempts`, `last_error` and a lease, `locked_until`, added to the reference schema so that a job whose worker died is taken again. Timestamps are milliseconds passed by the application, so no SQL date function differs between the databases.

- Enqueue: insert a `queued` row, in the same transaction as the write that causes it.
- Claim: `UPDATE jobs SET state = 'running', attempts = attempts + 1, locked_until = :now + :lease WHERE id IN (SELECT id FROM jobs WHERE (state = 'queued' AND run_at <= :now) OR (state = 'running' AND locked_until < :now) ORDER BY run_at LIMIT :batch) RETURNING *`. On PostgreSQL, the subquery ends with `FOR UPDATE SKIP LOCKED`, so workers skip each other's rows; on SQLite, the statement runs in the exclusive transaction. This suffix is the only difference, in `db/dialect/`.
- Success: `state = 'done'`. Failure: back to `queued` with `run_at` pushed back exponentially and `last_error` set, or `failed` once the attempts are exhausted.
- A worker of the server polls the due jobs at a fixed interval and is woken up in process right after an enqueue. A job may run more than once (a lease that expires during a slow run), so each handler is idempotent.

### Dependencies

| Package       | Version | Kind                            | License |
| ------------- | ------- | ------------------------------- | ------- |
| `kysely`      | 0.29.9  | dependency of `@spendid/server` | MIT     |
| `pg`          | 8.23.1  | dependency of `@spendid/server` | MIT     |
| `@types/pg`   | 8.23.1  | dev dependency                  | MIT     |
| `better-auth` | 1.7.27  | dev dependency until P1-03      | MIT     |

License check of the packages they bring: `kysely` has no dependency. `pg` brings `pg-pool`, `pg-protocol`, `pg-types`, `pg-connection-string`, `pgpass`, `pg-cloudflare`, `postgres-array`, `postgres-bytea`, `postgres-date`, `postgres-interval` and `xtend` (MIT), `pg-int8` and `split2` (ISC). `better-auth` brings the `@better-auth/*` packages, `better-call`, `@better-fetch/fetch`, `jose`, `nanostores`, `defu`, `rou3`, `set-cookie-parser`, `@noble/hashes` and `@noble/ciphers` (MIT), and `zod`, already used. None is copyleft, so all are compatible with AGPL-3.0. The drivers of better-auth's other adapters (MongoDB, Prisma, Drizzle) are optional peer dependencies and are not installed. Versions are exact, as in the rest of the repository.

### Fallbacks

- If a Bun or Kysely upgrade breaks the built-in dialect on `bun:sqlite`, the adapter of `dialect/sqlite.ts` is the one place to fix; beyond it, a driver for this repository (a `Driver` and a `DatabaseConnection`, about a hundred lines on the model of Kysely's), or `kysely-bun-sqlite` (MIT) after its own license check.
- If SQLite writers time out under load, raise `busy_timeout`; if reads waiting behind writes become a problem, add one read-only connection (WAL readers never wait for the writer) used outside write transactions.
- If `pg` misbehaves under Bun, `Bun.SQL` behind a small Kysely dialect replaces it without touching the repositories.
- If better-auth can no longer share the Kysely instance, it takes its own dialect on PostgreSQL; on SQLite it must not open a second connection (finding 3), so its tables would go through its custom adapter API on the shared instance.

## Consequences

- ADR 0004 holds and is refined: the SQLite dialect is the built-in one, transactions on SQLite always start with `BEGIN IMMEDIATE`, and write transactions on PostgreSQL stay at `READ COMMITTED`.
- One SQLite file per server instance, opened once per process. Another process (a CLI command) may write to the same file: `BEGIN IMMEDIATE` and `busy_timeout` queue it behind the server, as the multi-process test shows.
- On SQLite every query waits for the transaction in progress: transactions must stay short, and never wait for the network or a user.
- Each server test file starts from an empty database: a new SQLite file, or the PostgreSQL test database with its `public` schema dropped. Server tests need a PostgreSQL at `TEST_DATABASE_URL`.
- Code reading the `users` table handles better-auth's types, which differ between the two databases.
