# 0048. A route serves the recent activity of an account

- Status: accepted
- Date: 2026-12-08
- Issue: #207

## Context

The overview of the [wireframes](../plan/wireframes/home.html) shows the recent activity of all the groups of the account next to the group list, each line naming its group. The plan only served the activity of one group ([ADR 0043](0043-activity-feed-route.md)) and the newest entry of each group in the list ([ADR 0044](0044-group-list-summaries.md)): a client without a local copy of every group would call the activity of each group and merge the pages itself.

The log numbers each group on its own, so only time orders entries across groups. The time of a row does not always grow with its number: a write reads the clock before it takes the group lock, and an import writes a block of rows with one time. The primary key `(group_id, seq)` therefore cannot give the rows of a group in the order of their time, and sorting each log in full would grow with its length.

Rejected options:

- Ordering each group by its numbers and merging the groups by time, with a cursor that holds a position per group: the cursor grows with the number of groups.
- One query with a `LATERAL` join on PostgreSQL and a correlated subquery on SQLite: repositories stay portable, and the correlated form made PostgreSQL scan each log through its primary key.
- One query whose join on the log compares each row with the start of its group, computed by a subquery: with many groups, PostgreSQL ran the subquery once per row of the log (1.6 s for 500 groups of 200 rows).
- Archived groups in the feed: archiving is how a member puts a group away for themselves, and the activity of the group still serves it.

## Decision

- `GET /v1/users/me/activity?before=&limit=` answers the entries of the activity of every group the account is a member of, newest first, at most `ACTIVITY_PAGE_SIZE` (50) before the opaque cursor `before`, with `nextBefore` for the next, older page and `null` once none remains.
- Each entry is that of the activity of its group, built by the same code, with `group: {id, title}`. Its rules are those of ADR 0043: actor and participants by name as they stand now, no account identifier, an account that left or was deleted shown as its participant, entries of an entity kind the app does not know left out (the route sits behind `x-spendid-client`, [ADR 0041](0041-responses-evolve-without-breaking-older-clients.md)).
- Only the groups the account is a member of at the time of the read count. A group it archived is left out, as are deleted groups and groups it left or was removed from: their entries disappear from the feed, earlier pages included.
- Entries are ordered by time, then number, then group identifier; the cursor is `<createdAt>:<seq>:<groupId>` of the last entry of the page. Every comparison and order runs in SQL, so that one database always orders group identifiers the same way.
- A new index `change_log_time` on `change_log (group_id, created_at, seq)`. A page costs a fixed number of queries whatever the number of groups:
  - for each group, the time of the row `limit + 1` rows before the cursor, through the index, its start;
  - the rows of every group from the latest of these starts on, through the same index: no row of the page is older than it, since a group whose start is later already holds more rows than the page before that time;
  - the actors and names of the entries, as for the newest entry of the group list.
- Exception to the rule on published migrations, for this index only and still before the first release, approved by the maintainer: it is written into `0001_init`, as [ADR 0035](0035-later-migrations-merged-into-0001-before-the-first-release.md), ADR 0043 and [ADR 0045](0045-account-deletion-unlinks-participants.md) did, rather than in a migration of its own. A later change of the schema is a new file.

## Consequences

- The overview shows the recent activity of all the groups with one request per page, and reuses the rendering of the activity of a group.
- The cost of a page grows with the number of groups of the account and the size of the page, never with the length of the logs or the depth of the page. Measured with the groups of the account written at interleaved times, the worst case for the start: 500 groups of 200 rows, about 20 ms per page on SQLite and 30 ms on PostgreSQL, the 21st page as fast as the first; 2,000 groups of 10 rows, 25 and 35 ms; 50 groups of 2,000 rows, 4 and 8 ms; one group of 20,000 rows, 1 and 4 ms.
- Rows written at the same time as the start of a group are all read: an import of many rows read at its time costs one read of the whole block.
- Archiving, leaving or deleting a group removes its entries from the feed at once; a client that pages through the feed meanwhile does not see them again.
- Every write of the log also updates the new index.
- A development database migrated before this change no longer starts: the fingerprint of `0001_init` differs. It is dropped and created again, as after ADR 0035; test databases are created for each run and are not concerned.
