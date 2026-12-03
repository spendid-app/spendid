# 0033. hey-api generates the TypeScript client from the exported document

- Status: accepted
- Date: 2026-12-03
- Issue: #40

## Context

Until now the API contract was the sketch `docs/dev/plan/openapi.yaml`. The plan makes the routes of the server the contract: their document, served at `/v1/doc`, is exported to `packages/client/openapi.json` without a database, the TypeScript client (`packages/client`) and the Dart client (`packages/client_dart`, [ADR 0016](0016-swagger-parser-for-the-dart-client.md)) are generated from it, and CI fails when one of them is stale ([monorepo](../plan/monorepo.md), [tests](../plan/tests.md)). The [stack](../plan/stack.md) names hey-api for the TypeScript client without fixing its version, its plugins or how it runs in this repository.

Three constraints shape the choice. The repository type-checks with TypeScript 7, which no longer ships the JavaScript API of the compiler ([ADR 0007](0007-typescript-6-for-vue-typecheck.md)), and hey-api builds its output with that API. Packages of the repository export their TypeScript sources, so a consumer type-checks the files it imports with its own strict options. And the application declares the routes of an account only when it has a database.

Rejected options: `openapi-typescript` with `openapi-fetch` (types only, no schemas to validate a response with, a second runtime package); openapi-generator `typescript-fetch` (needs Java, classes rather than plain types); exporting the document from a running server or a test database (CI and contributors would need PostgreSQL or a migrated SQLite file to regenerate a client).

## Decision

- `bun run openapi:export` builds the application over a database that never connects (a Kysely `DummyDriver`, `src/dev/offline-database.ts`), requests `/v1/doc` and writes `packages/client/openapi.json`: no database, no environment variable. `bun run client:generate` exports, then generates the TypeScript client; the Dart client is regenerated with `fvm dart run swagger_parser` in `packages/client_dart`, whose `schema_path` is now `openapi.json`.
- Every route declares an `operationId`, the camel case of the name of its Bruno request (`createGroup` for `create-group.bru`), which names its function in both clients. The exported `ErrorCode` describes each code of `ERROR_CODES` with its HTTP status and its mutation status.
- `@hey-api/openapi-ts` 0.99.0 (development only) generates `packages/client/src/generated/` with the plugins `@hey-api/client-fetch` (the fetch client, copied into the output, no runtime package), `@hey-api/typescript` (types), `zod` (a schema per component, request and response) and `@hey-api/sdk` with `validator: true` (one function per operation, which validates its request and its response with those schemas). `src/index.ts` exports the whole client; `@spendid/client/schemas` exports the schemas alone.
- `packages/client` declares `typescript` 6.0.3 as its own development dependency, as `web` does, so that hey-api finds the compiler API; its `tsconfig.json` adds the `dom` library and turns off `exactOptionalPropertyTypes`, which the generated fetch runtime does not follow. Every other option stays the strict one of `tsconfig.base.json`. `zod` 4.6.7, the version of the server, is its only runtime dependency.
- The generated files and `openapi.json` are versioned, marked as generated in `.gitattributes`, and excluded from oxlint, oxfmt and knip. Three checks fail CI when one is stale: a server test compares `openapi.json` with the export of the routes, a test of `packages/client` regenerates the client into a temporary folder and compares every file, and the mobile job runs `dart run swagger_parser --check`, now also on a change of `openapi.json`.
- The server uses `@spendid/client` as a development dependency, through `@spendid/client/schemas` only: a contract test sends a request that succeeds to every operation of the exported document, on both databases, and parses each JSON body with the generated response schema; a test fails while an operation has no case. Another test checks that each operation has its Bruno request, with its method, its path and a body that the generated body schema accepts.
- Dependencies, at exact versions: `@hey-api/openapi-ts` 0.99.0 (MIT), which brings `@hey-api/codegen-core`, `@hey-api/shared`, `@hey-api/spec-types`, `@hey-api/types`, `@hey-api/json-schema-ref-parser`, `c12`, `commander`, `get-tsconfig`, `js-yaml`, `open` and their own dependencies, all MIT except `color-support` and `semver` (ISC), `dotenv` (BSD-2-Clause) and `argparse` (Python-2.0, permissive); `typescript` 6.0.3 (Apache-2.0), already in the tree for `web`; `zod` 4.6.7 (MIT), already a dependency of the server. None is copyleft, so all are compatible with AGPL-3.0.

## Consequences

- A route change that is not exported and regenerated fails CI; a new route also fails the contract and Bruno tests until it has its case and its request.
- The sketch `openapi.yaml` stays the design document that the tests of `shared` and of the server compare with; the exported document is the contract that the clients follow. Where they differ in form, the clients follow the export: identifiers are plain strings (`format: uuid`) and not a `Uuid` component, and an untagged union such as `MutationResult.current` is an `anyOf`, which the Dart client decodes with `hasCategory` and `asCategory` accessors.
- A package that imports the whole client type-checks the generated fetch runtime with its own options: with `exactOptionalPropertyTypes`, it reports errors there. The web client, when it adopts the client, either imports the types and schemas only or relaxes that option for the generated folder; the plan's `ofetch` is one more plugin of the same generator (`@hey-api/client-ofetch`).
- hey-api is in 0.x and releases often: an upgrade is a deliberate change of the exact version, reviewed with the regenerated diff. To revisit when it no longer needs the JavaScript API of TypeScript.
