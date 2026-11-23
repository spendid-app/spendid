# AGENTS.md of `core_dart`

Complements the root `AGENTS.md` without repeating it.

- Pure Dart, no Flutter: the same algorithms as the TypeScript `core` package, both tested on `packages/fixtures/`.
- No runtime dependency without an ADR. Lint: `very_good_analysis`.
- Single entry point: `lib/core_dart.dart`. Every public entity is documented (`///`).
- Verify with `fvm dart analyze`, `fvm dart test` and `fvm dart format --set-exit-if-changed .` in this folder.
