# 0028. Validation and results of the mutation batch

- Status: accepted
- Date: 2026-12-01
- Issue: #34

## Context

[Synchronization](../plan/synchronization.md#applying-a-mutation-on-the-server) fixes the order of a batch: the group lock first, then each mutation in its savepoint, its result stored in `applied_mutations`, and an invalid mutation rejected alone. Building the batch left open questions that the plan does not settle.

- Validating the whole body with the schema of each mutation type answers `400 invalid_request` to the whole batch for one malformed mutation: a client whose outbox holds one, after a bug or a version skew, could never synchronize again.
- [ADR 0022](0022-complete-error-code-catalogue.md) gives `invalid_mutation` to a mutation that breaks a rule of `core`, with the code of the rule in `detail`; a payload that its schema refuses has no code of `core`.
- The outbox sends a `conflict` back to `pending` when the user keeps their version, with the new `baseRev`: a stored conflict would be replayed forever for that `mutationId`.
- A database error, or any error that is not a business rule, can happen inside a mutation. Rejecting the mutation would drop the write of the user for good over a transient failure.
- An upsert without `baseRev` can reach an entity that exists (a creation sent again once `applied_mutations` is purged), and an upsert with a `baseRev` can reach a participant or a category deleted for good, which leaves no tombstone.

## Decision

- The route checks only the envelope of the batch: an object with a `mutations` array of at most 50 items, each an object with a UUID `mutationId` and a string `type`; anything else answers `400 invalid_request` for the whole batch. The OpenAPI document still describes each item as a `Mutation`.
- Each payload is validated with the schema of its type inside the savepoint of its mutation. A payload that its schema refuses, or an unknown type, is rejected alone with `invalid_mutation` and a `null` `detail`; this extends ADR 0022, where `invalid_mutation` always carries a code of `core`. A failed check of the sums of an expense is `invalid_mutation` with the code of the same rule of `core` (`balance.payers_sum_mismatch`, `balance.shares_sum_mismatch`).
- `applied_mutations` stores the `applied` and `rejected` results, answered again as they were stored: the code of a stored result is read as any string, and a version of the entity that the schemas of today refuse as `null`, so that a change of the catalogue or of the schemas never fails a replay until the purge.
- Each stored result keeps the SHA-256 of the canonical JSON of the mutation it answers (`request_digest`, added by migration 0002; keys in order, so the order of the fields does not count). The same `mutationId` sent again with another mutation is a bug of its client: it is rejected with `invalid_mutation`, nothing is stored, and the stored result stays the one of the first mutation. A result stored before the digests is answered again whatever the mutation. A `conflict` writes nothing and is not stored: the same `mutationId` sent again is evaluated again, so "keep my version" sends the same mutation with the new `baseRev`, or a newer `baseSeq` for a possible duplicate.
- An error that is neither a rejection nor a conflict rolls back the savepoint and fails the whole batch with a logged `500 internal_error`: nothing is committed, and the client sends the batch again later. When the rollback to the savepoint fails itself, the transaction is unusable (PostgreSQL refuses every other query of it, and the writes of the mutation may still be in it): the failure is logged, and the batch fails the same way with the error of the mutation, rejection included, without storing anything.
- Base revisions: an upsert without `baseRev` on an entity that exists is a `conflict` with its current version, never a change; an upsert with a `baseRev` on an entity that does not exist is a `conflict` with `current` and `rev` `null`; the edit of a deleted expense is a `conflict` with its tombstone (`current` `null`, the `rev` of the tombstone), whatever its `baseRev`; deleting an entity that does not exist or is deleted is `applied` without effect, whatever its `baseRev`.
- A mutation that asked to create its entity (an upsert without `baseRev`, read from the envelope, so that an invalid payload counts too) and that the batch rejects, or answers with a conflict such as a possible duplicate, marks the entity for the rest of the batch: a later mutation that changes or deletes it is rejected with `invalid_reference`, instead of a conflict that would show it as deleted by another client.
- `possible_duplicate` is checked when an `expense.upsert` creates a reimbursement: another live reimbursement from the same payer to the same payee, created by another account, whose first log row comes after `baseSeq`. The reimbursements of the account that sends the batch never count, whether it created them in the same batch or an earlier one: it knew about them when it sent the new one. A reimbursement created without an account counts. The conflict holds the newest such reimbursement in `current`, the one whose first log row comes last, with a `null` `rev`. A reimbursement creation without `baseSeq` is refused by its schema.

## Consequences

- One malformed mutation never blocks an outbox; clients handle `invalid_mutation` with or without `detail` as a client bug or a version skew, and drop that mutation.
- A conflict answered again is not `replayed`, and the client may resend a conflicting mutation without a new `mutationId`.
- A server bug inside a mutation fails every batch that holds it until the bug is fixed, rather than losing the write.
- Two partial repayments between the same two participants that one account records offline, with the same `baseSeq`, are both applied; only a reimbursement of the pair recorded by another account since `baseSeq` asks the user to keep theirs or drop it. The same person on two devices signed in with one account is not warned, since both devices send under the same account.
- The duplicate check reads the log of each candidate reimbursement up to `baseSeq`, without an index on the entity: there are few candidates, a reimbursement between the same two participants, and only a creation runs it.
