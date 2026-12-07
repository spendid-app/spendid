# 0040. Enum checks only on closed lists, and the missing indexes, in 0001

- Status: accepted
- Date: 2026-12-07
- Issue: #201

## Context

The [reference schema](../plan/schema.sql) stores every enumeration as a `text` column with a `CHECK (column IN (...))`. SQLite cannot alter a check constraint: adding a value means creating the table again, copying its rows and swapping it in, inside a migration that every self-hosted instance runs. For `change_log`, the largest table, that copy grows with the history of every group. Most of these lists will grow: a new entity kind, split method, push provider (APNs), payment method kind or image type is a normal feature.

The review of phase 1 (#199, findings D1 and D2) also found common lookups that read a whole table or a whole primary key: the groups of an account (`GET /v1/groups`, every avatar read, the account export and deletion), the payment methods of an account and their access log, the log rows of one expense (the duplicate-reimbursement check), and the listings of the daily purges.

No instance of spendid runs yet: as for [ADR 0035](0035-later-migrations-merged-into-0001-before-the-first-release.md), the fix costs nothing in `0001_init` and a table rebuild in any later migration.

Rejected option: keep every check and accept the rebuild, documented in each migration that adds a value. It turns small features into the riskiest kind of migration on SQLite.

## Decision

- Second and last exception to the rule against editing a published migration, still before the first release: `0001_init` is rewritten, with the reference schema `docs/dev/plan/schema.sql` following.
- A `CHECK` on a list of values stays only on a column whose list never grows: `change_log.op` (`upsert`, `delete`) and `jobs.state`. The length, amount, size, currency and boolean checks stay as they are.
- The check is removed from these eight columns, whose values the server alone checks:

  | Column                                      | Checked by                                                                                                         |
  | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
  | `expenses.type`, `expenses.split_method`    | the schema of the expense mutations and of a group import: `invalid_mutation`, or 400 `invalid_request`            |
  | `payment_methods.kind`                      | the schema of the payment method routes: 400 `invalid_request`                                                     |
  | `media.mime`                                | the signature of the uploaded file, from which the server sets the type: any other file gets 400 `invalid_request` |
  | `memberships.role`, `change_log.entity`     | no request carries them: the server writes its own values, closed by the `Database` type                           |
  | `devices.platform`, `devices.push_provider` | no route writes a device yet: the device registration route checks them with its schema                            |

- `0001_init` adds the indexes of these lookups: `memberships_user` (`user_id`), `payment_methods_user` (`user_id`), `payment_method_reads_owner` (`owner_user_id`, `read_at`), `change_log_entity` (`group_id`, `entity`, `entity_id`), `applied_mutations_applied_at` (`applied_at`), and `expenses_deleted` (`deleted_at`, `group_id`) and `groups_deleted` (`id`, `deleted_at`), partial on `deleted_at is not null` so that they hold only the tombstones, and covering the listings of the purge. `groups_deleted` starts with `id`, the order of its listing: without statistics, SQLite would otherwise rather scan the whole primary key than sort.

## Consequences

- A new value of these eight lists needs no migration: the server's schema and type change, and the database stores it.
- A row written outside the server (a manual `insert`, a restore edited by hand) is no longer refused by the database for an unknown value of these columns.
- A development database migrated before this change no longer starts, as after ADR 0035: the fingerprint of `0001_init` differs. It is dropped and created again.
- `tests/db/indexes.test.ts` checks, on both databases, that the query plan of each lookup uses its index.
