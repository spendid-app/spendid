# 0044. The list of the groups summarizes each group

- Status: accepted
- Date: 2026-12-08
- Issue: #209

## Context

The group list of the [functional specification](../plan/functional.md#screens) shows my balance and the last activity of each group, and the overview of the [wireframes](../plan/wireframes/home.html) adds the total spent and the participants. `GET /v1/groups` served none of them: a client without a local copy of every group, such as the web client before it synchronizes, would call the balances, the participants and the activity of each group, one request per group and per value.

Rejected options:

- Adding the values to the group entity: every expense would then change the group, which the log and the clients would carry along with each write, and the synchronized group would hold values that the server computes rather than settings.
- A route of its own for the summaries: a client would still send a second request for each page of the list, and keep both in step.
- Computing each summary in a loop, with the queries of the balances, participants and activity routes: the cost of a page would grow with the number of its groups.
- An index on the participant of the payers and shares: on 50 groups of 1,000 expenses, it brought the balances of a page from 260 to 170 ms on SQLite and slowed PostgreSQL from 210 to 410 ms, for a larger write on every expense.

## Decision

- Each group of `GET /v1/groups` carries a `summary`, which `GET /v1/groups/{groupId}`, the snapshot and the changes never hold:
  - `balanceMinor`: the balance of the participant of the member, summed from the same payers and shares of the live expenses as `GET /v1/groups/{groupId}/balances`, `0` without any;
  - `totalSpentMinor`: the sum of the live expenses, reimbursements left out;
  - `activeParticipantCount` and `activeParticipants`: the participants that are not archived, of which the first `GROUP_SUMMARY_PARTICIPANT_NAMES` (5) by identifier, as `{id, name}`;
  - `latestActivity`: the newest entry of the activity in the shape of [ADR 0043](0043-activity-feed-route.md), `null` when there is none.
- Amounts are decimal strings, aggregated in SQL and read exactly beyond 2^53 on both databases (`TotalMinorUnits`, `SignedAggregateMinorUnits`). No expense is loaded in memory.
- A page reads its groups and their summaries in one read transaction, in a fixed number of queries whatever the number of its groups, each through an index: the balances start from the memberships of the account and reach only the payers and shares of its participants, the totals read the index of the live expenses, the participants the index of the active names, and the newest entry reads each log backwards through its primary key and stops at the first entry of a kind the app knows.
- The list joins the routes behind `x-spendid-client` ([ADR 0041](0041-responses-evolve-without-breaking-older-clients.md)): the newest entry is the newest of an entity kind that the app knows, and an app below `MIN_CLIENT_VERSION` gets 426 on `/v1/groups`, its creation included.

## Consequences

- A client shows the list and the overview with one request per page, and reuses the rendering of the activity for the last activity of each group.
- The cost of a page still grows with the payers and shares of the participants of the member in its groups and with the expenses of its groups. Measured with 50 groups of 1,000 expenses of 10 shares each, all of them listed: about 260 ms per page on SQLite and 200 ms on PostgreSQL; a single group of 10,000 expenses shared by 30 participants takes about 90 and 65 ms, and 500 groups without expenses about 15 and 28 ms. A client that pages by fewer groups pays less.
- A synchronizing client keeps computing these values from its local copy; the summary is for the list of a client without one, and it is never applied to the group.
- The order of the named participants is that of their identifiers, the order of their creation for the identifiers of version 7 that clients create, not that of their names, which the databases collate differently.
