# 0033. Group import, account deletion and empty groups

- Status: accepted
- Date: 2026-12-03
- Issue: #39

## Context

[data-api](../plan/data-api.md#routes) lists `POST /v1/groups/import`, which "creates a new group with new identifiers", but says neither which participant the importing account is linked to nor how far an export is trusted; [openapi.yaml](../plan/openapi.yaml) took the export itself as the body. A group without a member account cannot exist, and the account that imports cannot be linked to a participant chosen by the server, since names say nothing of who is who.

The same plan has the deletion job anonymize the account [in one transaction per group](../plan/data-api.md#computation-and-retention-constraints), then delete the account. Between two of these transactions, a sign-in cancels the deletion: the account then survives, but it has already left some of its groups, renamed `former-…`. The plan also has a job delete "groups with no member account after 30 days" without saying whether the deletion is logical, nor from when the 30 days count.

Rejected options: linking the importer to the participant whose name matches its display name (a guess, and a name can be taken twice over time); a deletion job that commits group by group and resumes after a cancellation (it cannot give back what it already anonymized); a logical deletion of empty groups (no member is left to receive 410 `group_deleted`, and the rows would wait 90 more days for the purge); a migration adding an "empty since" column (the group log already dates the departure of the last member).

## Decision

- **Import body.** `POST /v1/groups/import` takes `{ export, participantId }` or `{ export, newParticipantName }`, exactly one of the two. `export` is a JSON group export; another `format` or `version` is refused with 400 `invalid_request`. `participantId` names an active participant of the export, which the account is linked to; `newParticipantName` adds a participant (409 `name_taken` when an active participant of the export already has the name). The account becomes the `owner` of the new group.
- **Import checks.** The export is untrusted input: the body is limited to 16 MiB (413), every field is validated as for a mutation, each identifier must be unique, the names of the active participants and of the categories unique, every reference must point into the export, and the group must fit the limits of the instance, with at most 1000 categories (`MAX_IMPORTED_CATEGORIES`, the same on every instance, since `category.upsert` has no limit) (409 `limit_reached`). The shares of each expense are computed again by `core` from the inputs of its split; the shares of the export are ignored, so the balances follow from the expenses alone.
- **Import rate limit.** Each import writes a whole group in one transaction, which holds back every other write on SQLite: it is limited like the joins, in memory, to 10 per hour per account and 30 per hour per client address (`DEFAULT_IMPORT_RATE_RULE`, `src/middlewares/account-rate-limit.ts`, next to the limits of the joins). A request beyond it is refused with 429 `rate_limited` and `retry-after`, a refused import counting too.
- **New identifiers.** Every row gets a new identifier, the group included, so importing a file twice makes two independent groups. The new identifiers of the participants and of the expenses are drawn in the same order as the exported ones: `core` gives the leftover cents of a split in the order of the participant identifiers, so the imported shares and balances equal the exported ones. The import writes one log row per row, as a creation does, in one transaction.
- **Account deletion.** A daily job deletes each account whose request is older than 30 days, in one transaction per account. The transaction locks the account row, checks again that the request is still there and due (a sign-in clears it under the same row lock, and the job then leaves the account alone), locks the groups of the account in the order of their identifiers so that two transactions never wait on each other, runs the anonymization in each of them with the log rows of a mutation, and deletes the account (its sessions, devices, payment methods and memberships cascade). The file of its profile photo is removed after the commit.
- **Empty groups.** A daily job deletes for good each group that is not deleted, has no membership, and whose last `membership` log row (its creation when it has none) is older than 30 days. Under the group lock, it checks again that nobody joined in the meantime; the files of the group are removed after the commit. A logically deleted group is left to the purge.

## Consequences

- A client offers the importing user the active participants of the file, or a name for a new one, before sending it.
- An exported shares value that was edited by hand has no effect; an inconsistent export is refused as a whole, and nothing is written.
- An account deletion either happens in full or not at all, whatever the number of groups: a crash or a sign-in never leaves an account half anonymized. The transaction holds the lock of every group of the account at once: writes to those groups wait for it, once per deleted account.
- Both jobs only act on what is still due when they hold the lock, so running them twice, or after a crash, gives the same result.
- An empty group disappears without a tombstone. It was invisible to every account already: none was a member of it.
