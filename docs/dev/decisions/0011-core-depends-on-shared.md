# 0011. `core` imports its limits from `shared`

- Status: accepted
- Date: 2026-11-23
- Issue: #74

## Context

The plan ([monorepo](../plan/monorepo.md)) describes `core` as dependency-free, and its dependency graph has no edge from `shared` to `core`. Yet `core` validates splits and amounts against the same limits that `shared` declares for the server and the web client: the largest amount, the bounds of weights and basis points, the basis points total and the list of split methods. Both packages declared them, and nothing compared the two copies, so one could change without the other.

Rejected option: keeping both copies with a test that compares them. The duplicates stay, and the rule that a configuration value is declared in one place is broken.

## Decision

`core` depends on `@spendid/shared` as a workspace dependency and imports these constants and the `Bounds` type from it; its own copies are deleted. "Dependency-free" now means no third-party runtime dependency: `shared` is part of the repository and has no dependency itself. `shared` freezes the constants that `core` reads, as `core` did.

`core_dart` cannot import TypeScript: when it implements the same algorithms it reads these values from `packages/fixtures/bounds.json`, the JSON copy of the constants. A `shared` test fails when the file and the TypeScript constants differ.

## Consequences

- A limit changes in `shared` only, and `core`, the server and the web client follow; a `core` test checks the boundaries against the values of `shared`.
- `shared` must never depend on `core`, or the two would form a cycle.
- `core` no longer exports `MAX_AMOUNT_MINOR_UNITS`, `SPLIT_METHODS` or `SplitMethod`: consumers import `MAX_AMOUNT_MINOR`, `SPLIT_METHODS` and `SplitMethod` from `@spendid/shared`.
