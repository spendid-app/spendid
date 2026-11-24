# 0013. Mutation testing of `core` in CI

- Status: accepted
- Date: 2026-11-24
- Issue: #78

## Context

`core` holds the rules that decide what people owe: splits, balances and the settlement plan. Line coverage cannot tell a test that asserts from a test that only runs the code. Mutation testing changes the code (a comparison, a dropped call, a removed branch) and checks that a test fails each time; a mutant that survives is an assertion that is missing, or code that nothing depends on.

A throwaway run with StrykerJS on `core` first listed 29 mutants that survived. The real gaps were closed by #77, which also removed code that no behavior depended on; the mutants that no test can tell apart carry a one-line reason where they stand.

Measured on the same code (850 mutants, string literals excluded, `inPlace`):

| Runner                               | Duration | Score |
| ------------------------------------ | -------- | ----- |
| `command` (`bun test --bail`)        | 14 min   | 100 % |
| `@hughescr/stryker-bun-runner` 1.6.0 | 2 min    | 100 % |

Rejected options:

- The `command` runner, which is part of StrykerJS and has no extra dependency: it reruns the whole suite for every mutant, which is seven times slower here. It stays the fallback if the community runner is abandoned.
- `stryker-mutator-bun-runner`: one release in July 2025 and no update since.
- A threshold below 100 %: the survivors left are all equivalent mutants, and each one is accounted for in the code, so a lower bar would only hide a new gap.
- Running it in `bun run check`: two minutes is too long for the local loop; it runs in CI, on the changes that can affect `core`.

## Decision

`core` is tested by mutation on every pull request and every push to `main` that touches `packages/core`, `packages/shared` or `packages/fixtures`, and CI fails below 100 %.

- Two dev dependencies of `packages/core`, pinned: `@stryker-mutator/core` and `@hughescr/stryker-bun-runner`. Both are Apache-2.0. The other packages they add are MIT, ISC, BSD, Apache-2.0 and BlueOak; the data package `caniuse-lite` (CC-BY-4.0) comes with the browserslist data and is not code. None is copyleft, so all are compatible with AGPL-3.0.
- `packages/core/stryker.config.json` and `bun run mutation` (from the root or from the package). String literal mutants (error messages) are excluded: tests assert the stable `code` of an error, not its text.
- `inPlace` is on: StrykerJS 10 reads `tsconfig.json` with the `typescript` package, and TypeScript 7 no longer offers that API. Stryker then mutates the files where they are and restores them, so it runs in a clean checkout, never on a working tree with uncommitted changes.
- A mutant that no test can tell apart from the original is removed by simplifying the code; when it cannot be, a `Stryker disable next-line` comment on that line gives the mutator and the reason. There is no exclusion of a file or of a whole mutator beyond string literals.

## Consequences

- A change to `core` that leaves a behavior without an assertion fails CI, with the surviving mutant and the line.
- The runner needs a POSIX system (it reads `process.getuid`): Linux and macOS, or WSL on Windows. It does not start natively on Windows.
- The runner declares a peer dependency on `typescript` below 7 while the repository uses TypeScript 7, so `bun install` prints a peer dependency warning. It works because of `inPlace`.
- The runner has a single maintainer. If it is abandoned, switch the config to the `command` runner (`bun test --bail`, 14 minutes) and drop the dependency.
- Static mutants (module-level code) are mutated too, as `ignoreStatic` would lower what the score proves.
