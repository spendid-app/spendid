# 0015. A copy of the group follows its changeSeq

- Status: accepted
- Date: 2027-01-02
- Issue: #632

## Context

Renewing the invitation link, which removing a member does too, raised the `rev` of the group. A change of its settings
made offline before that conflicted and was lost, although nobody had edited them. [ADR 0014](0014-only-a-mutation-of-an-entity-raises-its-rev.md)
forbids this raise, but a client ignores a state whose `rev` it already holds: it would keep the revoked link.

Rejected:

- Taking a group of the same `rev` too: when two tabs synchronize at once, over plain HTTP, the answer to a conflict may
  arrive after a later catch-up and bring the revoked link back, until the next log row of the group.
- Making the link an entity of its own, or reading it from a route of its own: a new kind of entity in the log, the
  snapshot and every client, for the same result.
- Merging on the server a change whose fields nobody else touched: the plan has
  [no automatic merge](../plan/synchronization.md#conflicts) in v1.

## Decision

Renewing the invitation link writes its `group` log row and leaves the `rev` of the group unchanged.

A client compares two states of the group on `changeSeq`, the number of the last log row when the state was read, and
ignores the one it receives unless its `changeSeq` is greater than that of its copy. Every other entity is still
compared on `rev`. The `baseRev` of a `group.update` is still the `rev` of the group, which now counts only the changes
of its settings.

## Consequences

- A change of the settings made offline is applied when only the link changed meanwhile, or when a member was removed.
- Two changes of the settings still conflict, even when they touch different fields.
- The API keeps its shape: the group already carries `changeSeq`.
- Every client must follow this rule for the group: one that compares `rev` shows a revoked link. The shared
  synchronization scenarios do not check it, since they know neither the settings of the group nor its link.
- Anything added to the group as its members read it reaches the copies once its write logs a `group` row, without
  raising `rev`.
