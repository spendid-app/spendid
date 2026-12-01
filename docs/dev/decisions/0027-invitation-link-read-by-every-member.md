# 0027. Invitation link read by every member

- Status: accepted
- Date: 2026-12-01
- Issue: #31

## Context

The Invitation screen of [functional](../plan/functional.md#screens) shows the link of a group and its QR code, to copy and share, and offers to regenerate it. The contract ([openapi.yaml](../plan/openapi.yaml)) gave no way to read that link: `Group` carried no token, and only `POST /groups/{groupId}/invitation/regenerate`, which is owner-only, returned one. A member could not share the link, and the owner could get it only by revoking the previous one.

Rejected options: a separate read route for the token (one more request and one more row of the authorization matrix for a field every member may read anyway); keeping the token out of the group log and having clients read the group online whenever they open the screen (every member's local copy of the group would keep a revoked link after a regeneration, since clients ignore a group state whose `rev` is not above theirs).

## Decision

- `Group` carries `invitationToken`, the token of the current invitation link, for every member: the read of one group, the list of the groups, and the group answered by the creation and by the join. Only members read a group, so a non-member never gets the token; the preview of a link (`InvitationPreview`) does not repeat it.
- The regeneration stays owner-only and online only. It runs under the group lock and checks under it that the caller is still the owner; it raises the `rev` of the group and writes one `group` log row whose summary names the field (`{"fields": ["invitationToken"]}`). `/changes` and the signal of the group then bring the new link to every member, like any other change of the group.
- The token value never appears in a log row or its summary, nor in the server logs: the request log writes the route pattern, and a log field whose name holds `token` is masked.

## Consequences

- Every member can show, copy and share the current link, online or from the local copy of the group, which follows the log.
- A regeneration takes one number of the group log, and a `group.update` pending on another device at that moment gets a `conflict` on its `baseRev`, which the user resolves as for any concurrent change of the group.
- A leaked link is revoked for every member at once, and each of them sees the new one at its next synchronization.
