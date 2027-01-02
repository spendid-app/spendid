# Detailed synchronization protocol

This protocol is the same for the web (Dexie) and the mobile app (Drift): a client synchronizes through only three routes (the `GET /v1/events` stream is only a signal), `POST /groups/{id}/mutations`, `GET /groups/{id}/changes?since=N` and `GET /groups/{id}/snapshot`.

### A client's local state

- Per group: `lastSeq` (last log number applied) and `lastEntryId` (the `entryId` of that entry, both taken from `nextSeq` and `nextEntryId`), the entities (participants, memberships, categories, expenses with their payers and shares, media), and the outbox.
- Outbox: ordered queue of mutations `{mutationId (UUIDv7), type, payload, baseRev?, createdAt, state, attempts, lastError?}`. Five states: `pending` (to send), `inflight` (sent, response unknown), `acked` (applied by the server, replayed or not, deleted once a catch-up has reached it; one that is still there when the next synchronization starts, or when a reset replaces the local copy, is `pending` again under the same `mutationId`, since a restored server may have lost it), `conflict` (rejected, waiting for a user decision) and `rejected` (final rejection, for example lost permission).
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
  acked --> pending: next synchronization or reset
  rejected --> [*]: removed from the queue
```

### Synchronization cycle

1. Triggers: app opening, network back, SSE signal, end of a local action, Android background job (workmanager, every 15 min at best), notification received.
2. Sending: if the group's outbox has `pending` mutations, send a batch (50 at most, in creation order, one mutation per entity at most: see [several mutations of one entity](#several-mutations-of-one-entity)) to `POST /mutations`. Only one synchronization at a time per group (local lock).
3. Response: one result per mutation, `applied` (with the log number and the new `rev`), `conflict` (stale `baseRev`, with the current version) or `rejected` (business error code). A `mutationId` already seen returns the stored result with `replayed: true`. On a network error, or without an answer in the time a request is given, `inflight` mutations go back to `pending` and the local lock is released: idempotency on `mutationId` makes resending safe. When the server answers the batch as a whole with an error, such as a 500, or when the client gives up after repeated 429, its mutations go back to `pending` too, but the client still catches up (steps 4 and 5) before it reports the failure: a mutation that the server fails on each attempt must not keep the device from receiving the changes of the others. After such a failure, it sends nothing more in that synchronization, even after a reset. A mutation answered `conflict` or `rejected` stops nothing: the client sends the rest of the queue, then catches up. A lost session, a client too old (426) or a group that is gone stops the synchronization at once. One limit remains: a gateway response (502, 503 or 504) without an error body of the API, or a request that exceeds its time limit, counts as an unreachable server, so the client does not catch up, even if the group could still be read. On 429 `rate_limited`, here as on the pages of steps 4 and 5, the client waits as `retry-after` says, then sends the same request again without leaving the synchronization: one that started over would send its `acked` mutations or read its pages again, and reach the limit at the same place. It gives up when the wait is over a minute or the server keeps refusing. While it waits, a web client gives back the lock that keeps a tab from opening another session, then checks the session before it goes on: a session that ended or changed meanwhile stops the synchronization, which sends nothing more.
4. Catching up: `GET /changes?since=lastSeq&sinceEntryId=lastEntryId` returns the paginated log entries (the client asks for 100 per page with `limit`, see [pagination](#pagination-from-v1)), each with its `entryId`, with the current state of the entities mentioned, or their tombstone, and `nextSeq` with `nextEntryId`, the number and the `entryId` of the last log entry the page covers. That entry may be missing from the page: an app gets no entry of an entity kind it does not know. A page that covers no log entry repeats the `since` and `sinceEntryId` received. `nextEntryId` is `null` when `nextSeq` is 0, as on `resetRequired`. While `hasMore` is true, the client requests the next page with `since=nextSeq&sinceEntryId=nextEntryId` and keeps the pages in memory; once `hasMore` is false, it applies every page in one local transaction and stores `nextSeq` and `nextEntryId` of the last page as `lastSeq` and `lastEntryId`, always the two together and never read from the last entry. An interrupted catch-up leaves the local copy unchanged. Photos follow their expense: deleting an expense writes no `media` log row, so a client that removes an expense from its copy also removes the photos of that expense. A `media` entry whose expense is deleted carries no state, and the snapshot holds the photos of live expenses only. Participants follow the memberships in the same way: joining by claiming a participant, leaving and removing a member log only a `membership` row and leave the `rev` of the participant unchanged, so a client derives `linked` (a participant is linked when one of its memberships names it) and ignores the stored value. Expenses follow the categories: deleting a category logs only its own row and leaves the `rev` of its expenses unchanged, so a client that applies a `delete` entry of a category also sets to `null` the `categoryId` of the expenses of its copy that name it, in the same transaction. It does so even when the entry carries a state, that of a category created again since under the same identifier: these expenses are not in the new one. An expense of the outbox that still names a deleted category shows without one.
5. If the response is `resetRequired` (`since` is below `min_valid_seq`, or the log has no entry at `since` with this `entryId`: see [restore detection](#restore-detection)), load `/snapshot` page by page (the `seq` and `entryId` of the first page are kept), replace the group's local data in one local transaction, catch up with `/changes?since=<seq of the first page>` (applying is an idempotent upsert: a state is ignored if the local `rev` is greater than or equal), then replay the outbox on top. Its `acked` mutations are `pending` again: the client sends the outbox and catches up once more.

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

One transaction per batch of mutations, per group. Membership was already checked by the membership middleware: a non-member receives 404, a former member of a deleted group 410 `group_deleted` (see [security](security.md)). The batch then runs in this exact order:

1. Take the group lock without consuming a number: `UPDATE groups SET change_seq = change_seq WHERE id = $1`. On PostgreSQL it locks the group row until commit, at `READ COMMITTED`; SQLite write transactions start with `BEGIN IMMEDIATE` (a single writer), and the same statement runs there too. No `SELECT ... FOR UPDATE`, which SQLite does not have. Every read below happens under the lock, so none can be stale.
2. For each mutation, in sending order, in its own savepoint:
   1. Look up `(group_id, mutation_id)` in `applied_mutations`: if it exists, return the stored `result` with `replayed: true` and go to the next mutation. The stored result keeps the digest of the mutation it answers: another mutation sent under the same `mutationId` is rejected with `invalid_mutation` and nothing is stored.
   2. Validate (zod schema of its type, with at most 1000 payers and 1000 shares, the largest `LIMIT_PARTICIPANTS`; business rules, limits, references), compare `baseRev` to `rev` for updates and deletions, apply (the server computes the shares from the client's inputs) and check the sums (payers, shares).
   3. For each log row the mutation writes: increment the counter with `UPDATE groups SET change_seq = change_seq + 1 WHERE id = $1 RETURNING change_seq`, then insert the `change_log` row with this number, a random `entry_id` and its summary. The number is the `RETURNING` value, never one read earlier.
   4. Store the result in `applied_mutations`: an `applied` result in the savepoint of its writes, a `rejected` one once its savepoint is rolled back. A `conflict` is never stored.
3. Commit, then emit the SSE signal to the devices of the group's members (through each user's stream) and schedule the push notification. A batch that wrote no log row signals nothing.

A replayed mutation, a conflict, a rejection and a deletion without effect write no log row, so they consume no number; a mutation that fails after its increment rolls back to its savepoint, counter included. An invalid mutation is rejected alone, without failing the batch. A mutation that references an entity created by a rejected mutation of the same batch, or by one answered with a conflict such as a possible duplicate, is rejected in turn (`invalid_reference`).

The route checks only the envelope of the batch: at most 50 mutations, each with a `mutationId` (UUID) and a `type` (string); anything else answers `400 invalid_request` for the whole batch. Each payload is validated with the schema of its type in step 2.2: a payload its schema refuses or whose text holds a NUL character, or an unknown type, is rejected alone with `invalid_mutation` and a `null` `detail`, so that one malformed mutation never blocks an outbox. A field that the schema does not know, at any level, is such a refusal: dropping it would answer `applied` for a change partly lost. A mutation whose arrays and objects are nested deeper than 32 levels, far above any real one, is rejected the same way before step 2.1, and nothing is stored. An error that is neither a business rule nor a conflict (a database failure) rolls back the savepoint and fails the whole batch with `500 internal_error`: nothing is committed and the client sends the batch again: a transient failure never drops a write. A stored result is answered again as it was stored, even when the catalogue or the schemas have changed since.

### Restore detection

A backup restore can bring the log back to an earlier number: new writes then reuse `seq` numbers that clients already saw, with other content, and a client catching up from its `lastSeq` would miss them forever. Each `change_log` row therefore gets a random `entry_id` (UUID), returned as `entryId` with each entry and with the `seq` of the first snapshot page. The client sends `sinceEntryId` with `since`: when the log has no entry at `since`, or one with another `entry_id`, the server answers `resetRequired` and the client restarts from the snapshot. With `since=0`, there is no entry to compare and `sinceEntryId` is omitted.

### Conflicts

- The `rev` of an entity rises only when a mutation of that entity is applied ([ADR 0014](../decisions/0014-only-a-mutation-of-an-entity-raises-its-rev.md)): a pending change conflicts only with another change of the same entity. What the write of another entity changes in it, the clients derive from the log rows of that other entity (`linked`, the category of an expense), since they ignore a state whose `rev` they already hold. One write still breaks this rule: renewing the invitation link raises the `rev` of the group (#632).
- The `baseRev` of a change is the revision of the version that the form showed, not the one the copy holds when the user saves: a catch-up may have replaced it meanwhile, and the change would undo that of another member without a conflict. While a form is open, either the fields that the user did not touch follow the copy, and the base with them, or the form tells the user that the entity changed before it saves.
- Creation: never a conflict (client UUID). A duplicate participant or category name returns `rejected` with the code `name_taken`. An upsert without `baseRev` on an entity that already exists (a creation sent again after the purge of `applied_mutations`) is a `conflict` with the current state, never a change.
- Update with a `baseRev` lower than the server's `rev`: `conflict`. If the mutation only touches fields that the other change did not alter, the server still does not merge: the client receives the current state and offers the user "keep my version" (the mutation is resent with the new `baseRev`) or "take the server's version" (this mutation is removed from the outbox). No automatic merge in v1.
- A conflict is not stored in `applied_mutations`: "keep my version" resends the same `mutationId` with the new `baseRev` (or the `seq` of the conflict as `baseSeq`, for a possible duplicate), which is evaluated again, and a conflict answered again is not `replayed`.
- Edit of a deleted expense: `conflict` with tombstone (`current` `null`, the `rev` of the tombstone), whatever its `baseRev`; the user chooses between giving up and recreating. Recreating sends a new expense, under a new identifier and a new `mutationId`, without a `baseRev`: the deleted one answers the same conflict to every `baseRev`, so sending the mutation again would never end. Edit of a participant or a category deleted for good, which leaves no tombstone: `conflict` with `current` and `rev` `null`.
- Deletion of an already deleted entity: `applied` with no effect (no log row), whatever its `baseRev`.
- Archived participant: a mutation may keep a participant that is archived if it already appears in the previous version of the expense (as a payer or in a share). A new reference to an archived participant, or a reference to a deleted one, is `rejected` with `invalid_reference`; the conflict screen shows the expense and offers to fix it.
- Deleted category: an expense created or changed with a category that the group deleted, which the log tells, is applied without a category. A category that the group never had is `rejected` with `invalid_reference`.
- Duplicate reimbursement: the mutation that creates a reimbursement carries `baseSeq` (last `seq` known to the client), which its schema requires. If another account created a live reimbursement from the same payer to the same payee after this `seq` (its first log row comes later), `conflict` with the code `possible_duplicate`, that reimbursement, the newest one, in `current`, and the last `seq` of the group log in `seq`; the user keeps theirs or drops it. Kept, it is sent with that `seq` as its `baseSeq`, never with the one of the local copy: the copy may not have caught up yet, and the same question would come back, or may have applied a reimbursement recorded after the answer. Only such a later one is reported in turn; those recorded before the answer count as known, although `current` holds the newest one alone. If the server is restored from a backup while the user decides, that `seq` comes from the former log and may hide a duplicate: this is accepted, since capping it at the `lastSeq` of the copy would bring the question back. The reimbursements of the account that sends the mutation never count, in the same batch or an earlier one: it knew about them, so two partial repayments it records offline are both applied. An edit is never checked.
- Deleted group or lost access: 410 `group_deleted` for former members of a deleted group, 404 if the account was removed or the group is unknown. The client purges its copy and warns the user if mutations that the server never applied were pending.

### Several mutations of one entity

The outbox may hold several mutations of one entity. The server does not link them: it compares each `baseRev` with the revision it holds, so a predicted one can match a revision that another member produced and overwrite it.

1. A client never predicts a `baseRev`. It ends a batch before the second mutation of one entity, and the mutations queued after it wait too. The second one takes as `baseRev` the revision returned for the first. A browser gives a page opened over plain HTTP no lock that its tabs share, so two of them may send the outbox of a group at once: a tab sends nothing behind an `inflight` mutation, whoever sent it, ignores the answer to an `acked` one, and a `replayed` answer never replaces a `baseRev`.
2. **Conflict** on the first: the following mutation of that entity is folded into it (fields combined, the later one wins, a delete replaces the change). "Keep my version" sends the result with the server's `baseRev`, "take the server's version" drops it. The rest of the queue is still sent. A creation answered `possible_duplicate` with its deletion queued behind it is not offered to the user: the client drops both mutations, since the entity never existed on the server.
3. **Rejection** of an update: the following mutation is sent with the same `baseRev` and judged on its own. Rejection of a creation: the following ones are rejected with it.
4. The server does nothing more: these rules are the client's.

### Evolution of the protocol

An app, a web page left open and a self-hosted server are updated at different times, so each one meets older and newer versions of the others. What a server answers to an older app is in [operations](operations.md#updates-and-compatibility); these rules cover the rest.

1. **Copy of an updated client.** A client stores the version of what its copy holds, and loads the snapshot again, keeping its outbox, when its own differs. The catch-up would never bring back what the older version left out: the log entries are behind `lastSeq`, and the states have a `rev` that the copy already holds.
2. **Field that the server does not know.** Every request body under `/v1` is strict, so an app newer than the server gets a refusal instead of an answer that hides a loss: `invalid_mutation` for that mutation alone, `400 invalid_request` for the other routes. The refusal of a mutation is stored like any other, so it stands once the server is updated: the user makes the change again, under a new `mutationId`. This is a safety net: the app reads the version of the server (`GET /v1/server`) and does not offer what it does not know. One object stays open, the body of a batch around its `mutations`: a field there holds nothing that the user wrote, and refusing it would block the whole outbox. An older server therefore ignores it in silence, and a protection carried by such a field cannot count on it. An unknown query parameter is ignored too. The bodies of `/auth/*` are those of better-auth.
3. **Field that the app, or its copy, does not know.** A field added to an upsert after the first release is optional: absent, it keeps its value, and only `null` erases it. An `expense.upsert` replaces the whole expense, so a default of `null` would let each change from an older app erase the field. In its schema, it is `.nullable().optional()`, never `.default(null)`; the `description` and `categoryId` of an expense, which every app knows, keep their default. This protects the value only if the client does its part: it leaves out of an upsert each such field that its copy does not hold, unless the user filled it in, and never sends `null` or a default value in its place. After an update, an expense edited offline before the first synchronization comes from a copy that the older version wrote: the form knows the field but does not find it, and a `null` would erase the real value without a conflict, since the `baseRev` is current. A client therefore keeps a field missing from its copy apart from one that is `null`, from the copy to the form and to the outbox.
4. **Mutation already sent.** It is sent again exactly as it was, by an updated app too: a client stores the JSON it sends, and a migration of its database never completes or rewrites it. The server compares its digest with the one it stored, where a `null` field differs from an absent one, and rejects a mutation that it had applied if they differ. Its base alone may change, and only when the server holds no result for it: after a `conflict`, which is not stored, or after a restore that lost it, when the mutation before it on the same entity is applied anew and returns another `rev`.

### Error codes

Every error answers one body, `ErrorBody` (`code`, `message`), and every rejected mutation a result, both with a `code` from one closed catalogue: `ERROR_CODES` in `packages/shared`, exported as `ErrorCode` in `packages/client/openapi.json` with the HTTP status or mutation status of each code. Clients switch on `code` alone.

- One code per case that a client must tell apart (`participant_taken` and `already_member` are both 409), never one generic code per status. A business rule that the server checks gets its own code, added to the catalogue and the contract in the same change.
- A mutation whose inputs break a rule of `core` (money, split or balance) is rejected with `invalid_mutation`, and `detail` carries the stable code of that rule (`split.amounts_sum_mismatch`…); a payload its schema refuses has a `null` `detail`. `detail` is a string, not an enum, so a rule added to `core` changes neither the contract nor the clients. As clients run the same `core` before sending, `invalid_mutation` means a client bug or a version skew.
- Technical errors have their codes too: `invalid_request` (400, the message lists each invalid field), `unauthenticated` (401), `forbidden` (403), `origin_not_allowed` (403, a write from a page at another address than those of the instance), `not_found` (404, also for a group the account may not know exists), `account_mismatch` (412, the session is not that of the account the request names), `payload_too_large` (413), `rate_limited` (429, with `retry-after`), `internal_error` (500, logged with its stack, a generic message to the client).
- An error raised by Hono or a middleware is answered with the code of its status when only one code has that status; any other status is an unexpected error, logged and answered 500. Server code throws its errors with their code.
- `/auth/*` answers better-auth's own error body for better-auth's errors, whose specific codes have no counterpart; spendid's own checks there (registration mode, sign-up fields, origin, rate limit, body size) answer `ErrorBody`. Everything under `/v1` answers `ErrorBody` only.

### Edge cases and guarantees

- Clock: the server never relies on the client's time for ordering (only `seq` counts); the outbox's `createdAt` is only used for display.
- Account: the local copy and the outbox belong to the account that read and wrote them. A client names that account in `x-spendid-account` with each request, and the server answers 412 `account_mismatch`, carrying nothing out, when the session belongs to another one ([ADR 0007](../decisions/0007-a-request-names-the-account-it-is-meant-for.md)). It removes what another account left without sending it. A page that still shows another account than that of the session writes and sends nothing: it opens the overview of the new account. Signing out removes the copy and the outbox of the account that signs out only. After a lost session, the same account finds its outbox and sends it.
- Order: a client's mutations are applied in sending order; between clients, the order is that of the group lock.
- Retention: the log is kept in full. The 90-day purge removes only the data of deleted entities (tombstones), `applied_mutations` and deleted groups; the `delete` row of a purged entity stays, without data, which is enough for a client to catch up, so the purge does not require `resetRequired`. `min_valid_seq` stays for the restore case and for a purge of old log rows if one is ever added: a client whose `since` is below it receives `resetRequired`.
- Recovery after a crash: any `inflight` state at startup goes back to `pending`.
- Size: batch of 50 mutations and 1 MiB at most; beyond that, the client splits. Photos go through a dedicated route under the expense, from a queue separate from the outbox: the client uploads them once the mutation that creates the expense is acknowledged, and retries each upload independently.
- Version: each request carries `x-spendid-client` (platform and version); the server answers 426 below the minimum supported version (see Operations), and leaves out of its responses the entity kinds and split methods that the version does not know (see [operations](operations.md#updates-and-compatibility)). A client decodes an unknown value of any other response enum without failing.
- Reference test: a shared scenario (JSON fixtures of multi-client sessions, network cuts, resends, conflicts) plays the protocol against a real server from the TS tests and from the Dart tests, and verifies that all clients converge to the same state.

### Pagination (from v1)

Principle: each device replicates the whole group, and we paginate the transfer and the display, never the data used to compute or search.

- Transfer: `/snapshot` is cursor-paginated on the identifier (`nextCursor`, the `seq` is read on the first page; later pages are read afterwards and the client catches up through `/changes?since=` of this `seq`) with progress on screen; `/changes` stays paginated by `seq`. The server serves 500 rows per page at most, and by default; a client asks for 100 with `limit`, in both, so that a slow mobile network carries a page within the time a request is given: a page that fails is asked again, the same.
- Local lists: expenses (cursor on date then id), activity feed (cursor on `seq`) and groups, in pages of 50 read from Dexie or Drift, with infinite scrolling.
- Search, filters, statistics and balances: computed locally on the whole group, hence correct offline; no server-side search.
- Server list routes (such as `GET /groups`): paginated by opaque cursor (`limit`, `cursor`), response `{items, nextCursor}`.
- Out of scope for v1: partial synchronization (only recent expenses), which would break offline search and force balances to be computed server-side.
