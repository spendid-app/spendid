# 0004. PostgreSQL and SQLite behind Kysely

- Status: accepted
- Date: 2026-11-23
- Issue: #12

## Context

spendid targets self-hosting: a small deployment should work without a database server, while a busier instance wants PostgreSQL. The plan (`stack.md`, `donnees-api.md`) keeps both. A heavy ORM or two separate sets of queries would double the work and the risk of divergence.

## Decision

The server supports PostgreSQL 18 (`pg`) and SQLite (`bun:sqlite`) through Kysely, a typed query builder with one dialect per database. The reference schema is `docs/dev/plan/schema.sql`. Migrations are numbered, applied by the Kysely Migrator with a checksum, and never edited afterwards. Queries are parameterized. The same server test suite runs on both databases, which are real databases (never mocks).

The journal counter and the group lock are a single mechanism, `UPDATE groups SET change_seq = change_seq + 1 WHERE id = ? RETURNING change_seq`, valid on both.

## Consequences

- Code and SQL stay within the subset common to both dialects; differences are isolated in repositories.
- Tests take longer (two databases); the test PostgreSQL listens on port 5433 and its database name ends with `_test`.
- The phase 0 spike (P0-14) validates Kysely with both dialects before migration 0001.
