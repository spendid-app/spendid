# AGENTS.md of `client_dart`

Complements the root `AGENTS.md` without repeating it.

- Pure Dart, no Flutter: the HTTP client and the models of the API, used by `mobile`.
- `lib/src/generated/` is written by `swagger_parser` (ADR 0016), versioned, and excluded from analysis, formatting and the comment checks. Never edit it: change `swagger_parser.yaml` or the OpenAPI document, then run `fvm dart run swagger_parser` in this folder. `fvm dart run swagger_parser --check` fails when the generated files are stale.
- Single entry point: `lib/client_dart.dart`. Hand-written code and tests follow the root `analysis_options.yaml`.
- Verify with `fvm dart analyze --fatal-infos`, `fvm dart test` and `fvm dart format --set-exit-if-changed lib/client_dart.dart test` in this folder.
