# 0025. LogLayer over LogTape, with field redaction

- Status: accepted
- Date: 2026-11-26
- Issue: #28

## Context

The plan logs JSON on stdout through LogLayer and LogTape, without personal data or amounts, with a list of masked fields ([stack](../plan/stack.md), [operations](../plan/operations.md), [security](../plan/security.md)). Until now `logError` wrote the message and the stack to stderr, with no masking. The masking must hold at any depth of a logged object, including the fields and the cause of an error.

Options for the masking:

- `@loglayer/plugin-redaction` runs `fast-redact` on paths: a wildcard covers one level, so "any depth" needs a path per level, and it brings `fast-redact`.
- `@logtape/redaction` wraps the LogTape sink and masks the fields whose name matches a pattern, at any depth of the properties (up to 20 levels, then `[truncated]`), and in the placeholders of the message. It treats an `Error` as opaque: its own fields and its cause would pass unmasked.
- A hand-written walker in a LogLayer plugin: the same work as `@logtape/redaction`, to maintain here.

## Decision

- `src/utils/logger.ts` is the only module that logs. It builds one LogLayer instance on the LogTape transport; `configureLogging(level, write?)` sends the `spendid` category, from `LOG_LEVEL` up, to a sink that formats JSON lines (`getJsonLinesFormatter`) and writes them to stdout. `logInfo`, `logWarning` and `logError` are the functions the code calls; nothing else writes to stdout or stderr.
- The masking is `@logtape/redaction`'s `redactByField` around that sink, with the patterns of `MASKED_FIELDS` and `[masked]` as the replacement value. LogLayer's error serializer turns an error into a plain object (name, message, stack, own fields, cause, recursively), so that the masking walks through it.
- Masking works on field names. The message and the stack of an error are free text and are logged as they are: the code never puts a secret in an error message.
- Tests capture the lines by passing their own writer to `configureLogging`.

### Dependencies

| Package                       | Version | Kind                            | License |
| ----------------------------- | ------- | ------------------------------- | ------- |
| `loglayer`                    | 9.4.0   | dependency of `@spendid/server` | MIT     |
| `@loglayer/transport-logtape` | 2.3.0   | dependency of `@spendid/server` | MIT     |
| `@logtape/logtape`            | 2.3.13  | dependency of `@spendid/server` | MIT     |
| `@logtape/redaction`          | 2.3.13  | dependency of `@spendid/server` | MIT     |

License check of the packages they bring: `@loglayer/context-manager`, `@loglayer/log-level-manager`, `@loglayer/plugin`, `@loglayer/shared` and `@loglayer/transport` (MIT). LogTape and its redaction package have no dependency. All are compatible with AGPL-3.0. `@logtape/logtape` 2.3.14 was published the day of this decision: 2.3.13 (October 2026) is pinned, and Dependabot proposes the next one after its cooldown.

## Consequences

- A new sensitive field is masked by adding its pattern to `MASKED_FIELDS`; a field whose name matches no pattern is logged.
- An `Error` nested in a plain object of logged data stays opaque to the masking: errors are logged through `logError`, whose error is serialized first.
- Changing the backend (another sink, a pretty format for development) changes `configureLogging` only.
