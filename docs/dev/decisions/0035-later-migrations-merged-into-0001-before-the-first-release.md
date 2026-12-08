# 0035. Later migrations merged into 0001 before the first release

- Status: accepted
- Date: 2026-12-03
- Issue: #170

## Context

`AGENTS.md` and the [governance](../plan/governance.md) forbid editing a published migration: an instance that applied it would keep the old schema, and the migrator refuses to start once the fingerprint of an applied file changes. Phase 1 published `0001_init` and then two small migrations, `0002_mutation_request_digest` (the `request_digest` column of `applied_mutations`, [ADR 0028](0028-validation-and-results-of-the-mutation-batch.md)) and `0003_media_expense_index` (the `media_group_expense` index). The schema of `0001_init` also keys the payers and shares of an expense without their group, so that two groups cannot hold an expense with the same identifiers (#179).

No instance of spendid runs yet: no image was released, and the only databases that applied these files are test and development databases, which are recreated. Keeping three files, and adding a fourth one to fix the keys, would carry history that nobody needs into every future instance.

Rejected option: a new migration `0004` that rebuilds the payer and share tables. On SQLite a primary key cannot be changed in place, so it copies both tables; it would run on every new instance for a database that never existed.

## Decision

- Exception to the rule, once and only before the first release: the changes of `0002` and `0003` are written into `0001_init`, and both files are removed. The schema that an empty database gets is the same before and after, which a `pg_dump --schema-only` on PostgreSQL and the `sqlite_master` and `pragma` listings on SQLite showed.
- The keys of `expense_payers` and `expense_shares` become `(group_id, expense_id, participant_id)` directly in `0001_init`, with the reference schema `docs/dev/plan/schema.sql` and the `Database` type following.
- From the first release on, the rule applies without exception: a schema change is a new file.

## Consequences

- A development database migrated before this change no longer starts: its fingerprint of `0001_init` differs, and the server says so. It is dropped and created again; test databases are created for each run and are not concerned. A `pgdata` volume created with PostgreSQL 18 is dropped as well ([ADR 0042](0042-postgresql-19.md)): `docker compose --file docker/compose.yaml down --volumes` removes it with the others.
- [ADR 0028](0028-validation-and-results-of-the-mutation-batch.md) names migration 0002 for `request_digest`: that column now comes from `0001_init`.
- The exception cannot be repeated once an instance exists, since its database would refuse to start; a later fix of the schema is a migration of its own.
- [ADR 0040](0040-enum-checks-only-on-closed-lists.md) used it once more, still before the first release, to remove the checks on lists of values that grow and add the missing indexes: a development database migrated before that change is dropped and created again too.
- [ADR 0043](0043-activity-feed-route.md) used it for one index, `expenses_created_by`, still before the first release: a development database migrated before that change is dropped and created again too.
