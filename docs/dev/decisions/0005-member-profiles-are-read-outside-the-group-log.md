# 0005. The profiles of the members are read outside the group log

- Status: proposed
- Date: 2026-12-22
- Issue: #449

## Context

The participants screen should show who is behind a participant linked to an account: the display name and the photo
of that account. The photo is already served to the members of a shared group (`GET /v1/users/:uid/avatar`), the
display name is not: a `Membership` holds `userId`, `participantId` and `role` only. The
[plan](../plan/functional.md) edits the display name and the photo outside any group log, so the synchronization does
not carry a change of either to the other members.

Writing a `membership` row in the log of every group of the account at each change of its display name was rejected: it
locks every group of the account for a change that is not about any of them, and each row becomes the latest activity of
its group, which then moves to the top of the list of every member. Adding the display name to the synchronized
`Membership` alone was rejected too: it would go stale at the first change, with nothing to refresh it.

## Decision

`GET /v1/groups/:id/members` serves, to the members of the group only, each member account with the participant it is
linked to, its display name and the path of its photo (`null` without one). The path carries a version that changes
with the photo, so that a client showing the former photo loads the new one. It is a read outside the synchronization:
a change of display name or photo still writes no row of any group log.

A client reads it when it shows the participants, and again when an account joins or leaves the group; the web client
also reads it again when its window comes back and when its user changes their own name or photo. Without the server, a
client shows the participants with the profiles it read last, or with colored initials and no account name.

## Consequences

A change of display name or photo reaches another member at its next read, not at once, and a client that never read
the route offline shows no account name. The synchronization, the log and the activity stay as the plan describes them.
The route is one query whatever the size of the group, and adds a request each time the participants show.
