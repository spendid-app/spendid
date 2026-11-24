# 0014. Ajv validates the shared fixtures against JSON Schema

- Status: accepted
- Date: 2026-11-24
- Issue: #17

## Context

The fixtures of `packages/fixtures/` are read by two implementations, `core` in TypeScript and `core_dart` in Dart (`docs/dev/plan/tests.md`). A malformed file (an amount written as a JSON number, a missing field, a misspelled key) can make a runner skip a check, or make the two runners read the same case differently. The format needs a contract that both languages can read, and a test that rejects a file that breaks it.

JSON Schema is that language-neutral contract. `bun test` cannot validate one by itself, and writing a validator would be home-grown code.

Rejected options:

- Zod schemas, which the server already uses, exported to JSON Schema with `z.toJSONSchema()`: the schema would then be a generated file to keep in sync, and the TypeScript code, not the language-neutral file, would become the source of truth.
- `z.fromJSONSchema()` of Zod, which reads a JSON Schema: the API is marked experimental, and Zod covers only part of the 2020-12 dialect.
- A validator written for this repository: home-grown code, and the rules of JSON Schema would drift from the standard.

## Decision

The fixture schemas are hand-written JSON Schema files (dialect 2020-12) in `packages/fixtures/schemas/`, one per data file. `packages/fixtures` becomes the private workspace package `@spendid/fixtures`, whose tests check every data file against its schema with Ajv and check that malformed cases are rejected.

- `ajv` is an exact-version dev dependency of `@spendid/fixtures` only, pinned to 8.20.0, the version the lockfile already holds through the dev tools. It is never a runtime dependency.
- License check: `ajv` is MIT, and so are its dependencies `fast-deep-equal`, `json-schema-traverse` and `require-from-string`; `fast-uri` is BSD-3-Clause. None is copyleft, so all are compatible with AGPL-3.0.
- Ajv runs in strict mode with every error reported, so that a schema with an unknown keyword fails, and so does a fixture with several faults.

## Consequences

- A new fixture file needs its schema: a test fails when a data file has no schema, or when a schema has no data file.
- The schemas check the shape of the files, not the business rules: the fixtures hold invalid inputs on purpose (weights out of range, negative amounts), and their expected errors are checked by the runners.
- `core_dart` can validate the same files with a Dart JSON Schema library, without a TypeScript step.
