# 0032. Profile photo served to shared groups

- Status: accepted
- Date: 2026-12-02
- Issue: #164

## Context

[functional](../plan/functional.md#business-rules) makes the profile photo visible to the members of shared groups, and [security](../plan/security.md) serves media only through an authenticated route, with `Content-Disposition` and `X-Content-Type-Options: nosniff`. The contract ([openapi.yaml](../plan/openapi.yaml)) only had `PUT` and `DELETE /users/me/avatar`, which set and clear the photo: nothing served it, and `User.avatarUrl` stayed `null`.

Rejected options: a route under a group (`/groups/{groupId}/members/{userId}/avatar`), which serves the same file under one address per group, so a client downloads and caches it once per group; a public or signed address, which the security plan rules out; a key of the file in the address, which would expose a storage key that no response gives today.

## Decision

- `GET /v1/users/{userId}/avatar` serves the re-encoded webp file of the photo of an account to the account itself and to every account that is a member of a group it belongs to. A group that is deleted does not count, nor one that either account left or was removed from (its membership row is gone).
- Anyone else gets 404 `not_found`, as do an unknown account and an account without a photo. The access is checked before the photo is looked for, so that 404 tells a stranger nothing about the account.
- The file is served with `Content-Disposition: attachment` named after the account, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-cache` and an `ETag`: the address stays the same when the photo changes, so the client revalidates and gets 304 while the photo is unchanged.
- `User.avatarUrl` holds this path, under the versioned API, when the account has a photo, and `null` otherwise. The other accounts of a group are given by `Membership.userId`, from which a client builds the same path; a 404 there means initials.

## Consequences

- One address and one cached copy per account, whatever the number of groups it shares with the viewer.
- Each display of a photo costs a conditional request; a 304 carries no body.
- `Participant` and `Membership` carry no `avatarUrl`: a client learns that another account has no photo from the 404 of its path. If that costs too many requests, a field can be added to `Membership` later.
- Leaving a group, being removed or deleting the group stops the access at once, since every request reads the memberships again.
