# 0010. Error codes for invalid requests, unknown routes and server errors

- Status: accepted
- Date: 2026-11-23
- Issue: #74

## Context

The API contract ([openapi.yaml](../plan/openapi.yaml)) answers every HTTP error with `ErrorBody` (`code`, `message`), and `code` must be one of the `ErrorCode` enum. That enum only lists business codes: `group_deleted` and `client_too_old` for HTTP, the others for mutation results. Yet the contract already documents 404 responses with an `ErrorBody` (unknown group, not a member), and every route can also fail validation or crash. Without a code for these cases, the server either sends a body outside the contract or a different shape for each case (plain text for an unknown route, the raw zod shape for a validation error).

Rejected options: a second body shape for technical errors (clients would parse two formats), and an optional `code` (clients could no longer switch on it).

## Decision

`ErrorCode` gains three HTTP codes, declared in `@spendid/shared` like the others and added to the contract:

- `invalid_request` (400): the parameters, query, headers or body do not match the schema of the route, or the body is not valid JSON. The message lists each invalid field and its problem.
- `not_found` (404): the route or the resource does not exist, or the account may not know that it exists (non-members of a group).
- `internal_error` (500): any unexpected error. The server logs it with its stack; the client only receives a generic message.

The server answers all of them through one global error handler. Business errors are thrown as `ApiError` with their code, and the handler sends the HTTP status declared for that code in `ERROR_CODES`.

## Consequences

- Clients handle every error with a single shape and switch on `code`.
- A new HTTP error case adds its code to `ERROR_CODES` and to the contract in the same change; the tests of `shared` and `server` fail if the two diverge.
- Validation messages are meant for developers; the clients validate input themselves before sending it and show their own translated messages.
