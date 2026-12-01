# 0022. Complete error code catalogue and invalid mutations

- Status: accepted
- Date: 2026-11-26
- Issue: #104

## Context

[ADR 0010](0010-http-error-codes.md) gave every HTTP error the body `ErrorBody` with a code of the closed `ErrorCode` enum, but the catalogue stops at 400, 404, 410, 426 and 500. Phase 1 needs more cases: authentication (401), owner-only actions (403), joining a group (409), body limits (413), rate limiting (429), and the business rules of [functional](../plan/functional.md) and [synchronization](../plan/synchronization.md) that reject a mutation (currency, participant deletion). A mutation can also break a rule of `core` (a split whose amounts do not sum to the total, an amount over the cap), and `core` has about twenty stable codes for these rules (`split.amounts_sum_mismatch`, `money.amount_overflow`…).

The global error handler also turned every `HTTPException` other than 400 into a logged 500: the `bodyLimit` middleware of Hono answered `500 internal_error` instead of 413.

Rejected options: one generic code per HTTP status (clients could not tell `participant_taken` from `already_member`, both 409); copying every code of `core` into `ErrorCode` (the enum would follow each change of `core`, and the generated clients with it); sending the code of `core` in `code` (the enum would no longer be closed).

## Decision

`ErrorCode` gains one code per case, declared in `ERROR_CODES` of `@spendid/shared` with the HTTP status or the mutation status that carries it, and added to the contract ([openapi.yaml](../plan/openapi.yaml)) in the same change:

| Code                          | Carried by                           | Cause                                                                                                                                                 |
| ----------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unauthenticated`             | HTTP 401                             | No valid session or token                                                                                                                             |
| `forbidden`                   | HTTP 403                             | The role of the account does not allow the action (owner-only actions)                                                                                |
| `participant_taken`           | HTTP 409                             | The participant claimed through an invitation is already linked to another account                                                                    |
| `already_member`              | HTTP 409                             | The account joining through an invitation is already a member of the group                                                                            |
| `ownership_transfer_required` | HTTP 409                             | The owner leaves the group before transferring ownership, and is not the last member                                                                  |
| `payload_too_large`           | HTTP 413                             | The request body is larger than the limit of its route                                                                                                |
| `name_taken`                  | HTTP 409, mutation result `rejected` | A participant or category name is already used in the group: a mutation, or a participant created by joining                                          |
| `limit_reached`               | HTTP 409, mutation result `rejected` | A limit would be exceeded: one photo too many on an expense, a participant created by joining beyond the limit of the group, or a limit of a mutation |
| `rate_limited`                | HTTP 429                             | Too many requests in the window of the rate limit                                                                                                     |
| `currency_mismatch`           | mutation result `rejected`           | The currency of an expense is not the currency of its group                                                                                           |
| `currency_locked`             | mutation result `rejected`           | The currency of a group changes while the group has an expense, deleted ones included                                                                 |
| `participant_in_use`          | mutation result `rejected`           | The participant to delete is used by an expense or linked to a member's account                                                                       |
| `invalid_mutation`            | mutation result `rejected`           | The mutation breaks a rule of `core`; `detail` carries the code of that rule                                                                          |

`limit_reached` is carried both by a rejected mutation result and by HTTP 409: the photos of an expense are uploaded with a plain HTTP route, which answers 409 `limit_reached` when the expense already has the maximum number of photos, and 413 `payload_too_large` for a photo that is too large.

`name_taken` and `limit_reached` are also carried by HTTP 409 on `POST /invitations/{token}/join`: joining a group can create a participant outside any mutation, and that participant follows the rules of a created one. The route answers 409 `name_taken` when the new name is already used in the group (case-insensitive), and 409 `limit_reached` when the group already has the maximum number of participants.

Errors of `core` map to a mutation result by one rule: when the inputs of a mutation make a function of `core` raise one of its errors (a money, split or balance error, each carrying a stable `code`), the mutation is `rejected` with `code` `invalid_mutation` and `detail` set to the `code` of that error, for example `split.amounts_sum_mismatch`. `MutationResult.detail` is null for every other code. The server checks its own rules first (references, names, limits, currency) and answers them with their dedicated codes, so `detail` only ever carries a code of `core`. `detail` is a string, not an enum: the generated clients stay stable when `core` adds a rule, and a client that does not know a `detail` still handles `invalid_mutation`.

The global error handler maps the status of an `HTTPException` (raised by Hono or a middleware) to the code declared with that status, when that code is the only one with it: 400 `invalid_request`, 401 `unauthenticated`, 403 `forbidden`, 404 `not_found`, 413 `payload_too_large`, 429 `rate_limited`. The response keeps the headers of the exception (`www-authenticate`, `retry-after`) and is not logged. Any other status, including 409, 410 and 426 whose codes need the business context, stays an unexpected error: logged, answered with 500 `internal_error`. Code of the server throws an `ApiError` with its code instead of an `HTTPException`.

## Consequences

- Clients switch on a closed `code` for every error and every rejected mutation; `detail` refines the message of an invalid mutation without growing the enum.
- Since the clients run the same `core` before sending, `invalid_mutation` means a client bug or a version skew; clients show a generic message and keep `detail` for the logs.
- A rule added to `core` needs no change of the contract. A business rule checked by the server gets its own code, in `ERROR_CODES` and the contract together; the tests of `shared` check that every code appears in the contract with its status.
- A middleware that answers an error status outside the table above becomes a logged 500 until its code is added.
