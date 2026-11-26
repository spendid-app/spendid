# 0023. Type-aware lint rules for async code

- Status: accepted
- Date: 2026-11-26
- Issue: #109

## Context

oxlint ran without type information. The transactional code of phase 1 depends on every promise being awaited: a forgotten `await` runs a query outside its transaction or after the commit, with no visible error. Four rules catch this class of mistake and all need types: `no-floating-promises`, `no-misused-promises`, `await-thenable` and `switch-exhaustiveness-check`.

oxlint runs them through `oxlint --type-aware`, which delegates to `tsgolint`, a linter built on the native TypeScript compiler (typescript-go). The repository already uses TypeScript 7.

## Decision

- Add `oxlint-tsgolint` as a dev dependency of the root package, pinned to an exact version, and run `oxlint --type-aware --deny-warnings` in `bun run lint`, so the rules cover every TypeScript package and `scripts/`.
- Enable the four rules in `.oxlintrc.json` at `error`.
- `--type-aware` also enables the type-aware rules that belong to the categories already on (`correctness`, `suspicious`, `perf`): they stay on, and the code they flagged was fixed (`consistent-return`, `no-unnecessary-type-conversion`, `no-unsafe-type-assertion`).
- `typescript/no-unsafe-type-assertion` flagged about 30 assertions, mostly in tests and in scripts that read JSON. Each is replaced by a type guard, a schema parse (zod in the server, Ajv in `fixtures`) or a better type, never by another assertion: a test that feeds a function a value its signature rejects goes through `callUnchecked` (`packages/core/tests/unchecked.ts`), which calls it with `Reflect.apply`.
- `expect(...).rejects.toThrow()` is typed to return `void` by `bun-types`, although it returns a promise at run time: awaiting it is flagged by `await-thenable`, and not awaiting it lets the test end before the check. The server tests use `rejectionOf` (`packages/server/tests/rejection.ts`), which awaits the promise and fails if it resolves.
- A test in `scripts/type-aware-lint.test.ts` lints a scratch file with the real configuration and checks that each of the four rules reports its mistake and that correct code is accepted.
- Fallback: if `tsgolint` proves too immature (false positives or negatives that cannot be worked around, or no support for the TypeScript version in use), replace it with typescript-eslint for these four rules only, run by ESLint on top of oxlint. That costs a second linter and a dependency on `typescript-eslint` and `eslint`, and needs its own decision. It is not needed today.

### Dependencies

| Package                     | Version  | Kind           | License |
| --------------------------- | -------- | -------------- | ------- |
| `oxlint-tsgolint`           | 7.0.2008 | dev dependency | MIT     |
| `@oxlint-tsgolint/<os-cpu>` | 7.0.2008 | dev dependency | MIT     |

The second row stands for the six platform packages that `oxlint-tsgolint` installs as optional dependencies (`darwin-arm64`, `darwin-x64`, `linux-arm64`, `linux-x64`, `win32-arm64`, `win32-x64`): only the one of the host is downloaded, and none is shipped. MIT is compatible with AGPL-3.0-or-later. `oxlint` 1.94.0 requires `oxlint-tsgolint` 7.0.2007 or later.

## Consequences

- `bun run lint` takes about 1.5 s with the type pass; `bun run check` takes about 10 s on a development machine, under the 30 s target.
- A change that adds a floating or misused promise, an `await` on a non-promise or a switch that misses a case fails the lint.
- `tsgolint` follows the TypeScript version of the repository through typescript-go: an upgrade of TypeScript may need an upgrade of `oxlint-tsgolint`.
- A narrowing `as` is a lint error: read untrusted data through a guard or a schema.
