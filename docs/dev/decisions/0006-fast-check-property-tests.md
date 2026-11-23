# 0006. fast-check for property tests in TypeScript

- Status: accepted
- Date: 2026-11-23
- Issue: #14

## Context

The plan asks for property tests on the TypeScript algorithms of `core` (`docs/dev/plan/tests.md`): money laws, then splits and settlement. Writing a generator and shrinker by hand would be home-grown code; `bun test` has no property testing of its own.

## Decision

`fast-check` is the property testing library for TypeScript, added as an exact-version development dependency of the packages that use it, starting with `@spendid/core`. License MIT, compatible with AGPL-3.0; its only dependency, `pure-rand`, is MIT too. It is never a runtime dependency.

## Consequences

- Properties run with `bun test`, next to the unit tests, in CI through `bun run test`.
- A failing property prints a shrunk counterexample and a seed to replay it.
- The Dart side uses Glados for the same properties (`docs/dev/plan/tests.md`); both stay aligned through `fixtures/`.
