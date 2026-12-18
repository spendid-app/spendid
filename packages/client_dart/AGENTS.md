# AGENTS.md of `client_dart`

Complements the root `AGENTS.md` without repeating it.

- Pure Dart, no Flutter: the HTTP client and the models of the API, used by `mobile`.
- `lib/src/generated/` is written by `swagger_parser`, versioned, and excluded from analysis, formatting and the comment checks. Its source is `packages/client/openapi.json`, exported from the routes of the server. Never edit it: change `swagger_parser.yaml` or the routes, run `bun run client:generate` at the root, then `fvm dart run swagger_parser` in this folder. `fvm dart run swagger_parser --check` fails when the generated files are stale.
- Responses are read openly: `swagger_parser.yaml` sets `unknown_enum_values: preserve`, so an unknown enum value decodes to its `…Unknown` variant (every enum, requests included), and `unmatched_union_values: preserve`, so an untagged state that matches no model (`ChangeData`, `MutationResultCurrent`) decodes to an unknown variant. Those matchers check lengths and ranges: decode the state of an entry by its entity kind with the model of that kind (`Expense.fromJson(change.data.toJson())`), never through `hasExpense` or `asExpense`. `test/response_evolution_test.dart` decodes responses of a later server.
- The authentication routes (`AuthenticationClient`) are served at the root of the instance, not under `/v1`, and `swagger_parser` only passes that server in `extra`, which Dio ignores: give them a Dio whose base URL is the origin of the instance, as `Api(originDio).authentication`, never the Dio of the other clients, which would post to `/v1/auth/…`.
- Single entry point: `lib/client_dart.dart`. Hand-written code and tests follow the root `analysis_options.yaml`.
- Verify with `fvm dart analyze --fatal-infos`, `fvm dart test` and `fvm dart format --set-exit-if-changed lib/client_dart.dart test` in this folder.
