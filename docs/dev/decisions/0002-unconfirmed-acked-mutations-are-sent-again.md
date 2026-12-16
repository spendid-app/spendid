# 0002. An acked mutation that no catch-up confirmed is sent again

- Status: accepted
- Date: 2026-12-16
- Issue: #234

## Context

The [outbox of the plan](../plan/synchronization.md#a-clients-local-state) kept an `acked` mutation until the log of the client had caught up with its number, then deleted it. After a restore from a backup, that number no longer tells whether the server still holds the mutation. On a server with a SQLite database, a mutation was applied as log number 14 and then sent again under the same `mutationId`:

- with a backup taken after the mutation restored, the server answered the stored result, `replayed: true`, number 14;
- with a backup taken before it restored, `applied_mutations` was restored with the rest and the server applied it again, as number 14;
- with that same backup restored and a write of another mutation first, that write took number 14, and the server applied the mutation as number 15.

In the last case a client that catches up past 14 deletes a mutation the server lost, and the change disappears without a notice. [Restore detection](../plan/synchronization.md#restore-detection) does not cover it: a log restored to the `lastSeq` of the client or beyond still holds its entry there, so the server does not answer `resetRequired`.

Sending again, after a reset, only the mutations whose number is past the `seq` of the snapshot was rejected: it misses the last case above, and every restore that asks for no reset. Comparing the `entryId` of the entry at the number of the mutation was rejected too: a mutation result carries no `entryId`.

## Decision

An `acked` mutation goes back to `pending`, under the same `mutationId` and payload:

- at the start of every synchronization of its group, when it is still in the outbox, since no catch-up confirmed it;
- when a snapshot replaces the local copy after `resetRequired`, after which the client sends the outbox and catches up once more.

The idempotency on `mutationId` decides the rest: the server answers a mutation it still holds and applies one it lost. A mutation that went back to `pending` keeps the log number it was acked with, so that a client whose group is gone does not report it as never sent.

## Consequences

- A catch-up that fails after a batch was applied costs one more request at the next synchronization, answered from `applied_mutations`.
- A mutation the server lost is judged again on the restored data, so it can come back as a conflict or a rejection, which the user sees.
- Past the retention of `applied_mutations`, a mutation sent again is evaluated as a new one: a creation whose entity exists is a conflict.
- Not covered: a mutation already confirmed by a catch-up has left the outbox and a later restore loses it, and so does a mutation acked in the synchronization under way when a restore that asks for no reset happens before its catch-up.
- The mobile client follows the same rule, since the protocol is shared.
