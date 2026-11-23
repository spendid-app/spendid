# 0009. Dialect differences live in `db/dialect/`

- Status: accepted
- Date: 2026-11-23
- Issue: #60

## Context

[ADR 0004](0004-two-databases-kysely.md) keeps PostgreSQL and SQLite behind Kysely and says that the differences between the two dialects are "isolated in repositories", while the plan ([data-api](../plan/data-api.md)) puts them in `db/dialect/` only. Spreading dialect branches over every repository would make each one harder to read and to test on both databases.

## Decision

SQL or behavior specific to PostgreSQL or SQLite lives only in `packages/server/src/db/dialect/`: the Kysely dialect and plugins, transaction start (`BEGIN IMMEDIATE` on SQLite), job claiming (`FOR UPDATE SKIP LOCKED` on PostgreSQL) and the other rare differences, exposed as functions. Repositories only write portable queries and call those functions. This refines ADR 0004 without replacing it.

## Consequences

- A repository reads the same on both databases; the dialect folder is the one place to review when a third database or a dialect upgrade comes.
- The server test suite still runs on both databases, so a difference forgotten outside `db/dialect/` fails a test.
- `db/` appears in the server layout of `monorepo.md` and in `packages/server/AGENTS.md`.
