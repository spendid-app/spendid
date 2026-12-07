# 0042. PostgreSQL 19

- Status: accepted
- Date: 2026-12-07
- Issue: #221

## Context

The plan ([stack](../plan/stack.md)) named PostgreSQL 18. Dependabot (#211) moved the `postgres` images of `docker/compose.yaml` (database and backup service) and `docker/compose.test.yaml` to 19.0, while the tests, the CI job that loads the reference schema, the plan and the site still said 18: two server tests failed on `main`.

No instance of spendid runs yet, so no database has to be upgraded. Rejected option: going back to 18 and holding the updates of the major version in Dependabot, which would only postpone the same move to a time when instances exist.

## Decision

- spendid supports PostgreSQL 19. Every `postgres` image (the complete compose file, its backup service, the test compose file and the schema job of `docs.yml`) is pinned to the same `19.x` version by digest, and `tests/db/test-database.test.ts` checks the major version of the test compose file and of the test server.
- The volume layout does not change: the 19 image keeps its data in `/var/lib/postgresql/19/docker`, under the single mount at `/var/lib/postgresql` that 18 introduced. The backup service runs `pg_dump` from the same 19 image, so its client is never older than the server.
- Dependabot keeps proposing the updates of the `postgres` image, majors included: a new major is a decision of its own, recorded in an ADR, with the plan, the tests and the documentation moving with it.

## Consequences

- The 19 image refuses to start on a volume that holds the data of 18 (`/var/lib/postgresql/18/docker`), and says so in its log: it never starts empty next to old data. A development `pgdata` volume created with 18 is dropped (`docker compose --file docker/compose.yaml down --volumes`); its data can be kept by a `pg_dump` taken with the 18 image and restored with the [backup page](../../../packages/site/docs/en/self-hosting/backup.md) commands. The test database lives in a `tmpfs` and is not concerned.
- The backup and restore commands of the site (`pg_dump --format=custom`, `pg_restore --single-transaction`) and `docker/backup.sh` were run against 19 and work unchanged.
- From the first release on, moving to a new major means an upgrade path for the instances (`pg_upgrade`, or a dump and restore), documented on the site before the image changes.
