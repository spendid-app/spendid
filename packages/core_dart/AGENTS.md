# AGENTS.md of `core_dart`

Complements the root `AGENTS.md` without repeating it.

- Pure Dart, no Flutter: the same algorithms as the TypeScript `core` package, both tested on `packages/fixtures/`. Until the Basic Android app phase the test only loads and validates every file of `packages/fixtures/` and skips their cases; the currency table and the bounds are read from `currencies.json` and `bounds.json`, never copied.
- No third-party runtime dependency, as for `core`. Lint: `flutter_lints`, strict rules from the root `analysis_options.yaml`.
- Single entry point: `lib/core_dart.dart`. Every public entity is documented (`///`).
- Verify with `fvm dart analyze`, `fvm dart test` and `fvm dart format --set-exit-if-changed .` in this folder.
