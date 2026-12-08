# 0045. Deleting an account unlinks its participants

- Status: accepted
- Date: 2026-12-08
- Issue: #247

## Context

[ADR 0033](0033-group-import-account-deletion-and-empty-groups.md) and the [security plan](../plan/security.md#personal-data-and-gdpr) had the deletion job anonymize a deleted account in every group it still belonged to: its participant was renamed `former-` followed by four random characters, archived for good and flagged `anonymized`, and clients showed the flag as a translated "Former member". The flag went through the database (a column and a `CHECK` that kept such a participant archived), the participant, activity and export schemas, the import checks and the generated clients.

A participant is not the account: it is an entry of the group, created by a member, named by the group and paid or owed in its expenses, which an account may link to. Renaming and archiving it changed data of the group that the other members wrote, the balances of an archived participant stayed while nobody could take it over, and an account that left a group before its deletion kept its participant under its name anyway. The maintainer decided that deleting an account only removes that link, in every group.

Rejected option: keeping the flag without the renaming, so that clients still show "Former member". It keeps a column, a constraint, API and export fields and a client rule for a state that a participant without an account already describes.

## Decision

- Deleting an account, in each group it still belongs to and in the one transaction per account of ADR 0033, passes ownership to the oldest other member when the account was the owner, then removes its membership with the `membership` log rows of a job. Its participant keeps its name, its state and its revision, and the log gets no `participant` row.
- The participant becomes a participant without an account, like any other: a member may rename, archive or delete it under the usual rules, and an account that joins through the link may claim it.
- The rest of the deletion is unchanged: the expenses the account created forget their author in every group, and the account, its sessions, devices, payment methods and memberships are deleted. No account identifier or account data stays reachable.
- The `anonymized` flag is removed everywhere: the column and its `CHECK` constraint, the `Participant`, `ActivityParticipant` and `ExportedParticipant` schemas, the import checks, the generated clients and the `former-` names.
- A JSON export that still carries `anonymized` on a participant is refused with 400 `invalid_request`, as any export with an unknown field: no release ever wrote one, so only exports of development instances hold it, and removing the field from the file imports it.
- Exception to the rule on published migrations, for this change only and still before the first release, approved by the maintainer: the column and its constraint are removed from `0001_init`, as [ADR 0035](0035-later-migrations-merged-into-0001-before-the-first-release.md) and [ADR 0043](0043-activity-feed-route.md) did, rather than by a migration of their own. A later change of the schema is a new file.

## Consequences

- Balances and the activity of a group do not change when one of its accounts is deleted. The activity shows the entries of a deleted account under the participant it was linked to, with the name that participant has now, as it already did for an account that left; an account identifier is still never served.
- The name of a participant, which the group chose and which may be the name its account went by, stays in the group after the deletion of the account. The members of the group can rename the participant.
- Clients no longer have a "Former member" label or a rule that keeps a participant archived.
- A development database migrated before this change no longer starts: the fingerprint of `0001_init` differs. It is dropped and created again, as after ADR 0035; test databases are created for each run and are not concerned.
