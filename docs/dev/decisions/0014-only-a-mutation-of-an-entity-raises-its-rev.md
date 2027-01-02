# 0014. Only a mutation of an entity raises its rev

- Status: accepted
- Date: 2027-01-02
- Issue: #694

## Context

A client sends a change with the `rev` of the entity it edited, and the server answers `conflict` when the entity has
another one ([conflicts](../plan/synchronization.md#conflicts)). Deleting a category also raised the `rev` of each of its
expenses, with a log row for each. A change of such an expense made offline after the deletion, or by another member
before they knew of it, was then sent on the former `rev`: it conflicted and was lost, although nobody had edited the
expense.

Rejected:

- Ending a batch after a `category.delete`, to send the following changes on the new `rev`: a client cannot tell the
  raise that its own deletion made from the change of another member, which it would overwrite.
- Merging on the server a change whose fields nobody else touched: the plan has
  [no automatic merge](../plan/synchronization.md#conflicts) in v1, and every client would have to follow it.
- Reading any category that the group lacks as none: an expense would silently lose the category that a faulty client
  names, or whose creation the server refused.

## Decision

The `rev` of an entity rises only when a mutation of that entity is applied. What the write of another entity changes in
it, the clients derive from the log rows of that other entity, since they ignore a state whose `rev` they already hold.

Deleting a category therefore writes its own log row alone. Its expenses lose it on the server with their `rev` and
`updatedAt` unchanged, and a client takes the category out of the expenses of its copy when it applies that row.

An expense sent with a category that the log of the group says was deleted is applied without a category, whether the
mutation creates or changes the expense. A category that the group never had is still `invalid_reference`.

## Consequences

- Changes made offline to the expenses of a deleted category are applied, whoever deleted it, and so are the expenses
  created in it meanwhile, which were rejected.
- A category deletion writes one log row instead of one more per expense.
- The activity feed no longer shows an entry for each expense of a deleted category, and the member who deleted it is no
  longer the last editor of these expenses. The deletion itself stays in the log.
- Every client must take the category out of its expenses itself. Hiding a category that the copy lacks is not enough:
  one created again under the same identifier would bring them back into it, only on the devices that already held them.
- Reading a deleted category as none relies on the log being kept in full. Purging old log rows would bring
  `invalid_reference` back for the categories deleted in them.
- Renewing the invitation link still raises the `rev` of the group, against this rule (#632). No other entity holds the
  link, and a client ignores a group whose `rev` it already holds: #632 must also decide how the clients take a new link.
