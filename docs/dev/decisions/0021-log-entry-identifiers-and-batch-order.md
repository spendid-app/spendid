# 0021. Log entry identifiers and batch order

- Status: accepted
- Date: 2026-11-26
- Issue: #101

## Context

The phase 0 review found two gaps in the synchronization protocol ([synchronization](../plan/synchronization.md)) that phase 1 would build on.

- **Restore.** The plan expected a client to receive `resetRequired` after a backup restore because its `lastSeq` would be greater than the restored log. That holds only until the next write: new writes reuse the `seq` numbers that clients already saw, with other content, and a client whose `lastSeq` is again within the log catches up from there and misses those changes forever. The number alone cannot tell two histories apart.
- **Batch order.** [ADR 0004](0004-two-databases-kysely.md) makes the first `UPDATE groups SET change_seq = change_seq + 1 … RETURNING change_seq` of a transaction both the group lock and the number of the first log row, and [ADR 0015](0015-kysely-and-two-databases.md) tested writers that read before taking it. A batch must read `applied_mutations` and validate before it knows whether it writes a log row: reading before the lock lets two copies of the same batch, sent in parallel after a network error, both see an unknown `mutationId` on PostgreSQL; incrementing first consumes a number for a mutation that is replayed or rejected.

## Decision

- Each `change_log` row gets a random `entry_id` (UUID), written with the row and returned as `entryId` with each entry of `/changes` and with the `seq` of the first snapshot page. The client keeps the `entryId` of its last applied entry and sends it as `sinceEntryId` with `since`; the server answers `resetRequired` when the log has no entry at `since`, or one with another `entry_id`. With `since=0` there is nothing to compare.
- A batch takes the group lock first, without consuming a number: `UPDATE groups SET change_seq = change_seq WHERE id = ?`, after `BEGIN IMMEDIATE` on SQLite. Then each mutation, in its savepoint, looks up `applied_mutations`, is validated and applied, takes one number per log row with `UPDATE groups SET change_seq = change_seq + 1 … RETURNING change_seq`, writes its log rows and stores its result. A replayed or rejected mutation consumes no number. The exact order is the numbered list of [synchronization](../plan/synchronization.md#applying-a-mutation-on-the-server).
- The log is kept in full. The 90-day purge removes the data of deleted entities and `applied_mutations`, never log rows: a `delete` row without data is enough to catch up, so the purge does not raise `min_valid_seq`. `min_valid_seq` stays for the restore case and for a purge of old log rows if one is ever added.

## Consequences

- ADR 0004 holds for the mechanism (the group row is both the lock and the counter, with the same statements on both databases) and is refined: the lock is taken by a statement of its own, before any read.
- A restore needs no step of its own in the operations procedure, and a client never applies a history it did not see: the cost is one UUID per log row and one comparison per catch-up.
- Two copies of a batch sent in parallel serialize on the lock: one applies, the other replays the stored results, and the numbers stay contiguous. `packages/server/tests/db/journal.test.ts` checks it on both databases.
- The activity feed goes back to the creation of the group, and the log grows with every write of a group; a purge of old rows would raise `min_valid_seq` and send the clients below it to the snapshot.
- Migration 0001 (P1-01) creates `entry_id`; the API sketch carries `sinceEntryId` and `entryId`.
