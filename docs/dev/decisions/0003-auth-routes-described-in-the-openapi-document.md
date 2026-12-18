# 0003. The authentication routes of the clients are described in the OpenAPI document

- Status: accepted
- Date: 2026-12-18
- Issue: #425

## Context

The [routes of the plan](../plan/data-api.md#routes) leave `/auth/*` to better-auth, "documented separately", so the generated TypeScript and Dart clients did not cover it and each client called it by hand. better-auth's `openAPI()` plugin generates a schema of its routes, but that schema does not describe what spendid serves: every route, sign-in included, requires a bearer token; errors are `{ message }` without the `code` that the clients read; the sign-up has no `registrationCode` and offers `image`, which spendid refuses; no field has the bounds of `@spendid/shared`; and the refusals of spendid's own checks (registration, origin, body size, rate limits) are missing. Declaring Hono routes that hand the request to better-auth would describe them well, but would put spendid's validation in front of better-auth on the running server and change how its refusals are answered.

## Decision

The server describes the authentication routes the clients call or will call (sign-up, sign-in, sign-out, password reset request and reset, password change, verification e-mail, list and revocation of the sessions) with its own zod schemas, in a router that is never mounted: the OpenAPI document of `/v1/doc` and its export join them to the routes of the versioned API, and better-auth keeps serving them unchanged. Their paths carry `/auth`, and each declares the root of the instance as its server, since they are outside `/v1`. Their errors are an `AuthErrorBody` whose code is one of `ErrorCode` or of better-auth's catalogue, `AuthErrorCode`. The plugin is not used. The other routes of better-auth stay documented separately.

## Consequences

- The generated clients call the authentication routes with typed requests and responses; a client passes the origin of the instance as their base URL.
- A description can drift from better-auth, which the descriptions do not drive: the contract test calls every described route on the real server and parses its answer with the generated client, and the authentication tests check that its refusals have a declared status and parse as an `AuthErrorBody`.
- A route that a screen needs beyond these is added to the descriptions, with its contract case.
