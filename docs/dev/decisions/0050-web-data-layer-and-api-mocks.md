# 0050. Data layer of the web client and mocked API in its tests

- Status: accepted
- Date: 2026-12-09
- Issue: #228

## Context

The [stack](../plan/stack.md) names Pinia and Pinia Colada for the state of the web client, and msw for its tests, without fixing their versions. The web client now calls the API through the generated client of `packages/client` ([ADR 0034](0034-hey-api-generates-the-typescript-client.md)), which ships its `ofetch` runtime and its Pinia Colada options as TypeScript sources: a package that imports it type-checks those files with its own options, and the generated runtime does not follow `exactOptionalPropertyTypes`.

Rejected options: importing only the types and schemas of the client and writing a request wrapper by hand (a second runtime to keep in step with the generated one); a per-folder override of the compiler option (TypeScript has none); compiling the client to declaration files (a build step for a private workspace package).

## Decision

- Dependencies of `@spendid/web`, at exact versions, each at least seven days old when added (the cooldown of Dependabot, [ADR 0018](0018-dependency-audit-and-updates.md)): `pinia` 4.1.0 (MIT), `@pinia/colada` 2.0.0 (MIT), both runtime and the same versions as in `packages/client`, and `msw` 3.0.8 (MIT), development only. They bring `@mswjs/interceptors`, `@msw/url`, `@open-draft/until`, `cookie`, `headers-polyfill`, `is-node-process`, `outvariant`, `rettime`, `until-async`, `yargs` and its helpers, all MIT except `cliui`, `get-caller-file`, `y18n` and `yargs-parser` (ISC); the others they need were already in the tree. None is copyleft, so all are compatible with AGPL-3.0.
- `packages/web/tsconfig.json` turns `exactOptionalPropertyTypes` off, for the whole package, so that it type-checks the generated runtime it imports. Every other strict option of `tsconfig.base.json` stays.
- The web client reads through the generated query and mutation options, and configures the client with `retry: 0`: `ofetch` would otherwise send a request without a body a second time after a network failure, which delays the report of an unreachable server.
- `@spendid/client` also exports the default instance of the generated client (`client`), which the web client configures once at startup, and its `openapi.json`, from which a test of the web client reads the error catalogue.

## Consequences

- An optional property of the web client accepts an explicit `undefined`; code that must tell a missing property from an undefined one checks `in`.
- msw intercepts the `fetch` under `ofetch` in the tests of the web client, which call the real generated client as the application does.
- A new major version of one of these packages is a deliberate change, checked against the tests of the web client.
