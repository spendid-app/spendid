# 0043. A route serves the activity feed

- Status: accepted
- Date: 2026-12-08
- Issue: #203

## Context

The plan derives the activity feed from the group log ([data model](../plan/data-api.md#sql-schema), [functional](../plan/functional.md#business-rules)) but gives it no route of its own: a client could only read it by replaying `GET /changes` from 0, where every entry carries the full current state of its entity. The review of phase 1 (#199, finding A2) measured a group of 30 participants and 2,000 expenses: 4.8 MiB of snapshot, then 5.3 MiB of changes from 0, of which 0.6 MiB is the feed. A device would download the group about twice, and a client without a local copy (the overview of #207, the group list of #209) could not show the feed at all. The stored author and dates of an expense were not served either, although the expense screen shows them ([wireframes](../plan/wireframes/expenses.html)).

A log row names its actor by account, and its summary names participants by identifier only, never by name, so that anonymizing an account leaves nothing of it in the log. A line of the wireframes needs names: who added, who reimbursed whom, who joined, and the amount before an edit.

Rejected options:

- An `include=summary` option on `/changes` without the states: the page would still run forward from 0, and the client would still need the participants and memberships of the group to name anyone.
- Bare participant identifiers in each entry, which the client resolves with its participant list: a client without a local copy, such as the overview across groups, would read the participants of every group first.
- A page-level list of the participants named by the page: identifiers are unique within a group only, so an entry reused in a list across groups (#207, #209) would need its own copy anyway.
- Naming the actor by its account and the display name of the account: the name of a deleted account would be gone, and the identifier of the account would outlive its deletion in every entry.
- Masking `createdBy` at read time with a join on the accounts: every read of an expense would pay for it, and the stored row would keep the identifier.

## Decision

- `GET /v1/groups/{groupId}/activity?before=&limit=` answers the log of the group newest first, at most `ACTIVITY_PAGE_SIZE` (50) entries before `before`, back to the creation of the group, to every member whenever they joined, with `nextBefore` for the next, older page and `null` at the creation. It reads backwards through the primary key `(group_id, seq)` of the log, on both databases, in one read transaction with the membership check.
- An entry is `{seq, entity, entityId, op, actor, participants, summary, at}`, without the state of its entity:
  - `actor` is the participant that the account behind the write was linked to at the time of the entry, read from the `membership` rows of the log through the index `change_log_entity`, so that it outlives leaving and anonymization; `null` for a job.
  - `participants` lists the participants that the summary names (`participantId`, `payerId`, `payeeId`), and the participant of a participant entry.
  - Both carry `{id, name, anonymized}` as the participant stands at the time of the read: a deleted account shows as its anonymized participant, which clients show as "Former member", in the groups it had left too, unless another account has linked that participant since ([ADR 0033](0033-group-import-account-deletion-and-empty-groups.md)).
  - No account identifier is served: a membership entry names the participant of its account in `entityId`.
  - A page costs a fixed number of queries, whatever the number of its entries and actors.
- The summary of an expense row also holds its `type`, `previousAmountMinor` when an edit changed the amount, and the `payerId` and `payeeId` of a reimbursement. A row written before lacks them, and clients read it without them.
- The route sits with the synchronization routes behind `x-spendid-client` (ADR 0041): an entry of an entity kind that the app does not know is left out, and `ActivityEntry.entity` is gated by the same table as `Change.entity`.
- An expense carries `createdBy`, `createdAt` and `updatedAt`. The deletion of an account sets `created_by` to null on the expenses it created, in every group, those it had left and deleted expenses included, through the index `expenses_created_by`, without a new revision or a log row.
- Exception to the rule on published migrations, for this index only and still before the first release: it is written into `0001_init`, as [ADR 0035](0035-later-migrations-merged-into-0001-before-the-first-release.md) did, rather than in a migration of its own. A later change of the schema is a new file.

## Consequences

- A new device reads the feed page by page, without the states, and a client without a local copy shows each line with one request; #207 and #209 reuse the entry as it is.
- Names are those of today: a renamed participant shows its new name on older entries, as the participants screen does.
- A participant deleted since an entry leaves `actor` null or drops out of `participants`; a client shows such a line without a name.
- A client that held an expense of a deleted account keeps its former `createdBy`, which names no account any more, until the expense changes: no log row announces the change, so that the deletion of an account with many expenses writes no more rows than before.
- A new kind of summary field that names a participant joins the list of the route, or the client gets its identifier without its name.
- A development database migrated before this change no longer starts: the fingerprint of `0001_init` differs. It is dropped and created again, as after ADR 0035; test databases are created for each run and are not concerned.
