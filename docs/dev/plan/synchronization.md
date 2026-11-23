# Detailed synchronization protocol

This protocol is the same for the web (Dexie) and the mobile app (Drift): a client synchronizes through only three routes (the `GET /v1/events` stream is only a signal), `POST /groups/{id}/mutations`, `GET /groups/{id}/changes?since=N` and `GET /groups/{id}/snapshot`.

### A client's local state

- Per group: `lastSeq` (last log number applied), the entities (participants, categories, expenses with their payers and shares, media), and the outbox.
- Outbox: ordered queue of mutations `{mutationId (UUIDv7), type, payload, baseRev?, createdAt, state, attempts, lastError?}`. States: `pending` (to send), `inflight` (sent, response unknown), `conflict` (rejected, waiting for a user decision), `rejected` (final rejection, for example lost permission), then deleted once the server has acknowledged it and the log has caught up with it.
- Display = known server state + outbox mutations replayed on top (optimistic update). The balances displayed are a local estimate (`core` or `core_dart`): as soon as a synchronization succeeds, the server's values (shares, `rev`) replace the estimates.

States of a mutation in the outbox:

```mermaid
stateDiagram-v2
  [*] --> pending: local action
  pending --> inflight: batch sent
  inflight --> pending: network error or crash
  inflight --> acked: applied (replayed or not)
  inflight --> conflict: conflict
  inflight --> rejected: rejected
  conflict --> pending: keep my version
  conflict --> [*]: take the server's version
  acked --> [*]: caught up by the log
  rejected --> [*]: removed from the queue
```

### Synchronization cycle

1. Triggers: app opening, network back, SSE signal, end of a local action, Android background job (workmanager, every 15 min at best), notification received.
2. Sending: if the group's outbox has `pending` mutations, send a batch (50 at most, in creation order) to `POST /mutations`. Only one synchronization at a time per group (local lock).
3. Response: one result per mutation, `applied` (with the log number and the new `rev`), `conflict` (stale `baseRev`, with the current version) or `rejected` (business error code). A `mutationId` already seen returns the stored result with `replayed: true`. On a network error, `inflight` mutations go back to `pending`: idempotency on `mutationId` makes resending safe.
4. Catching up: `GET /changes?since=lastSeq` returns the paginated log entries (500) with the current state of the entities mentioned, or their tombstone. The client applies them in a local transaction, then advances `lastSeq`. While `hasMore` is true, loop.
5. If the response is `resetRequired` (the client is behind `min_valid_seq`, or the group was recreated from a backup), load `/snapshot` page by page (the `seq` of the first page is kept), replace the group's local data, catch up with `/changes?since=<seq of the first page>` (applying is an idempotent upsert: a state is ignored if the local `rev` is greater than or equal), then replay the outbox on top.

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  participant O as Other devices
  C->>C: local action (outbox pending)
  C->>S: POST /mutations (batch of 50 at most)
  S->>S: group lock, validation, log
  S-->>C: result per mutation
  S-->>O: SSE group changed (seq N)
  O->>S: GET /changes?since=lastSeq
  S-->>O: entries and current states
  alt resetRequired
    O->>S: GET /snapshot
    S-->>O: full state + seq
  end
  O->>O: apply, advance lastSeq, replay the outbox
```

### Applying a mutation on the server

One transaction per batch of mutations, per group:

1. The group lock is the log counter itself ([ADR 0004](../decisions/0004-two-databases-kysely.md)): the first `UPDATE groups SET change_seq = change_seq + 1 WHERE id = $1 RETURNING change_seq` of the transaction locks the group row until commit on PostgreSQL, and SQLite write transactions start with `BEGIN IMMEDIATE` (a single writer). No `SELECT ... FOR UPDATE`, which SQLite does not have.
2. Membership was already checked by the membership middleware: a non-member receives 404, a former member of a deleted group 410 `group_deleted` (see [security](security.md)).
3. For each mutation: if `(group_id, mutation_id)` exists in `applied_mutations`, return the stored `result`; otherwise validate (zod schema, business rules, limits), compare `baseRev` to `rev` for updates and deletions, apply (the server computes the shares from the client's inputs), increment `groups.change_seq`, write the `change_log` row with its summary, store the result.
4. Sums (payers, shares) are checked at the end of each mutation, in its savepoint: an invalid mutation is rejected alone, without failing the batch. A mutation that references an entity created by a rejected mutation of the same batch is rejected in turn (`invalid_reference`).
5. After commit: emit the SSE signal to the devices of the group's members (through each user's stream) and schedule the push notification.

### Conflicts

- Creation: never a conflict (client UUID). A duplicate participant or category name returns `rejected` with the code `name_taken`.
- Update with a `baseRev` lower than the server's `rev`: `conflict`. If the mutation only touches fields that the other change did not alter, the server still does not merge: the client receives the current state and offers the user "keep my version" (the mutation is resent with the new `baseRev`) or "take the server's version" (this mutation is removed from the outbox). No automatic merge in v1.
- Edit of a deleted expense: `conflict` with tombstone, the user chooses between giving up and recreating.
- Deletion of an already deleted entity: `applied` with no effect (no log row).
- Invalid reference (participant archived or deleted in the meantime): `rejected` with `invalid_reference`, the conflict screen shows the expense and offers to fix it.
- Duplicate reimbursement: the mutation carries `baseSeq` (last `seq` known to the client). If another reimbursement from the same payer to the same payee was created after this `seq`, `conflict` with the code `possible_duplicate`; the user keeps theirs or drops it.
- Deleted group or lost access: 410 `group_deleted` for former members of a deleted group, 404 if the account was removed or the group is unknown. The client purges its copy and warns the user if mutations were pending.

### Business error codes

Stable codes, listed in `ErrorCode` in `openapi.yaml` and in `ERROR_CODES` in `packages/shared`.

| Code                 | Carried by                 | Cause                                                                                   |
| -------------------- | -------------------------- | --------------------------------------------------------------------------------------- |
| `name_taken`         | mutation result `rejected` | Participant or category name already used in the group (case-insensitive)               |
| `invalid_reference`  | mutation result `rejected` | Reference to an archived or deleted participant, or to an entity of a rejected mutation |
| `possible_duplicate` | mutation result `conflict` | Another reimbursement from the same payer to the same payee since `baseSeq`             |
| `limit_reached`      | mutation result `rejected` | A per-group or per-expense limit (participants, expenses, photos) would be exceeded     |
| `group_deleted`      | HTTP 410                   | The group was deleted (former members only)                                             |
| `client_too_old`     | HTTP 426                   | Client version below `MIN_CLIENT_VERSION`                                               |

### Edge cases and guarantees

- Clock: the server never relies on the client's time for ordering (only `seq` counts); the outbox's `createdAt` is only used for display.
- Order: a client's mutations are applied in sending order; between clients, the order is that of the group lock.
- 90-day purge: tombstones, `applied_mutations` and deleted groups. The purge advances `min_valid_seq`; a client absent for longer receives `resetRequired` and restarts from a snapshot.
- Recovery after a crash: any `inflight` state at startup goes back to `pending`.
- Size: batch of 50 mutations and 1 MiB at most; beyond that, the client splits. Photos go through a dedicated route (separate upload, then referenced by the mutation) and are two-step mutations: the upload is retried independently.
- Version: each request carries `x-spendid-client` (platform and version); the server answers 426 below the minimum supported version (see Operations).
- Reference test: a shared scenario (JSON fixtures of multi-client sessions, network cuts, resends, conflicts) plays the protocol against a real server from the TS tests and from the Dart tests, and verifies that all clients converge to the same state.

### Pagination (from v1)

Principle: each device replicates the whole group, and we paginate the transfer and the display, never the data used to compute or search.

- Transfer: `/snapshot` is cursor-paginated on the identifier (500 rows per page, `nextCursor`, the `seq` is read on the first page; later pages are read afterwards and the client catches up through `/changes?since=` of this `seq`) with progress on screen; `/changes` stays paginated by `seq` (500).
- Local lists: expenses (cursor on date then id), activity feed (cursor on `seq`) and groups, in pages of 50 read from Dexie or Drift, with infinite scrolling.
- Search, filters, statistics and balances: computed locally on the whole group, hence correct offline; no server-side search.
- Server list routes (`GET /groups`, exports): paginated by opaque cursor (`limit`, `cursor`), response `{items, nextCursor}`.
- Out of scope for v1: partial synchronization (only recent expenses), which would break offline search and force balances to be computed server-side.
