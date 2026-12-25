# 0006. A member may be none of the participants of a group

- Status: accepted
- Date: 2026-12-23
- Issue: #439

## Context

A member of a group is always linked to exactly one of its participants ([plan](../plan/data-api.md),
[glossary](../glossary.md)). Someone who keeps the accounts of a group without paying or owing anything in it has to
keep a participant that stands for them, which is then offered as a payer and concerned by every new expense.

A hidden or flagged participant for such a member was rejected: every list, split, balance and limit would have to
leave it out. A role without a participant was rejected too: the role says what a member may do, not who they are.

## Decision

The link between a member and a participant is optional. A member without one has the same role and rights as any other.
A participant is still linked to one account at most, and an account to one participant of a group at most.

**Contract.** `memberships.participant_id` is nullable, and `participantId` is `null` in `Group`, `Membership`,
`MemberProfile` and the membership of an account export. Creating, joining and importing a group take
`withoutParticipant: true`; a join and an import give exactly one of `participantId`, `newParticipantName` and
`withoutParticipant`. A `null` `participantId` in a request was rejected: the generated Dart client leaves a null field
out, so it could not tell that choice from a missing one. A creation holds every participant of the group and gives
exactly one of `participantId`, one of them, and `withoutParticipant` (#532, before the first release: a creation used
to create the participant of the creator itself, named after their account, and the others came as mutations).

**Changing the link.** `PUT /v1/groups/:id/members/me/participant` links the account to an active participant without an
account, in place of the one it was linked to if any; `DELETE` unlinks it, whatever the balance of the participant,
which stays in the group unchanged. Both run under the group lock and need the network, as a join does, because two
accounts may claim the same participant. Each writes one `membership` log row, whose summary has
`fields: ["participant"]`, the new `participantId` (or `null`) and the `previousParticipantId`.

The owner also unlinks another member, with `DELETE /v1/groups/:id/members/:userId/participant`: the account stays a
member, which removing it would not. The owner cannot link another account to a participant: who a member is stays
their choice.

**Reading "me".** `Group` also carries the `userId` of the member who reads it. A client finds its own membership by
it, and takes its role and its participant from there: a link changed on another device writes no `group` row, so the
copy of `Group.participantId` goes stale.

**Without a participant**, each read of "my participant" gives:

| Read                             | Behavior                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| My balance in the list of groups | `balanceMinor` is `null`, shown as a dash; no balance filter but "all" keeps the group          |
| Totals of the overview           | the group counts in none of them                                                                |
| Default payer, reimbursement     | no payer is chosen: the user picks one, and the form refuses to be sent without it              |
| My reimbursements (Balance tab)  | the choice between all and mine is not shown                                                    |
| Actor of an activity entry       | the display name of the account as long as it exists, then no one                               |
| Author of an expense             | same as the actor                                                                               |
| Payment methods                  | the member owes nobody, so reads none (404 `not_found`); nobody owes them, so none reads theirs |
| Group export (JSON, CSV)         | unchanged: it never held a membership                                                           |
| Account export                   | `participantId` is `null`                                                                       |
| Import                           | the account becomes the owner, linked to no participant                                         |

**Activity.** `actor` is `{id, name}` with a `null` `id` for an account without a participant at the time of the write.
An entry about a membership also carries `member`, of the same shape, and its `entityId` is `null` when the account had
no participant. The name is read with the page, never written in the log, so that deleting the account still erases it.
Two accounts without a participant may have the same name, so `bySomeoneElse` says whether another account than the
member's changed the membership, without any account identifier: it tells a removal from a leaving.

**Members without a participant** are listed under the participants, by display name, for every member; the owner
removes their account or transfers the ownership to them there and in the settings, as for any member.

**Limits.** Until now, the limit of participants also bounded the members of a group. A group takes at most as many
members as participants (`LIMIT_PARTICIPANTS`); a join beyond answers `limit_reached`.

**Empty groups.** A group may have no participant at all. The expense form then asks to add one first.

## Consequences

- The [security](../plan/security.md) rule that the activity never names an account gets one exception: an account that
  acted without a participant shows under its display name, to the members of the group, after it left too, until it is
  deleted.
- An account that changes its link keeps the name of its former participant on its earlier entries.
- Linking oneself to a participant gives access to the payment methods of whom that participant owes, one after the
  other. Leaving and joining again already allowed it, and each read stays in the access log of the owner.
- `0001_init` changes, as no release contains it: development databases are created again.
