# 0038. GET /v1/server also serves the oldest accepted client version

- Status: accepted
- Date: 2026-12-04
- Issue: #191

## Context

The contract (`docs/dev/plan/openapi.yaml`, `ServerInfo`) has the public `GET /v1/server` serve the version, the registration mode, the push providers and the effective limits. A mobile app too old for the instance learns it today only from a 426 `client_too_old` on a synchronization route ([operations](../plan/operations.md#updates-and-compatibility)), so after it signed in and started to synchronize.

Rejected: a separate route for the minimum version, which would be a second public description of the same instance.

## Decision

- `ServerInfo` gains a required `minClientVersion`: the value of `MIN_CLIENT_VERSION` (`major.minor.patch`), `null` when every version is accepted.
- `GET /v1/server` needs no session and stays outside the client version check, so that a client too old for the synchronization routes still reads it.
- The `version` it serves is the `version` of the root `package.json`, the only place where it is written; a test of the repository scripts checks that the image tags of the Compose files, the README and the site name the same one.

## Consequences

- The app can tell its user to update before it signs in or synchronizes.
- The version of an instance and its minimum client version are public, like the rest of `ServerInfo`.
