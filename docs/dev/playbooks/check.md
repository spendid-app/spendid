# Playbook: verify a change

Follow it before declaring a change done, and before opening or updating a PR. Commands run from the repository root; the same script runs in CI.

## Steps

1. Go to the repository root and install dependencies from the frozen lockfile:

   ```sh
   bun install --frozen-lockfile
   ```

2. Format the whole repository (this modifies files):

   ```sh
   bun run format
   ```

3. Run the full check (lint, format, types, dead code, agent pointers, Dart doc comments, ADRs, translations of the site, translated texts, Markdown links):

   ```sh
   bun run check
   ```

4. Start the test PostgreSQL (Docker; it keeps running until `bun run db:test:down`), then run the tests of the repository scripts and of every package (each with its own runner):

   ```sh
   bun run db:test:up
   bun run test:scripts
   bun run test
   ```

   Each database test file creates its own PostgreSQL database (random name ending in `_test`) on that server and drops it at the end, so several test runs, in any worktree, may share the server at the same time. A crashed run leaves its databases behind: they bother nobody, and `bun run db:test:down` drops them with the server.

5. Read the output of every command in full. A warning is a failure (`oxlint --deny-warnings`). The lint is type-aware (`--type-aware`): a forgotten `await`, a promise used as a condition or in a callback that expects a value, an `await` of a value that is not a promise and a `switch` that misses a case fail it. Fix the code; do not add an `await` on a non-promise or disable the rule. A one-line object with several properties is fixed by `bun run lint --fix`, then `bun run format`.
6. On failure, fix the cause, then restart from step 2. Never disable, weaken or ignore a rule or a test to get to green.
7. If CI fails while the local run passes, reproduce on a clean clone with `bun install --frozen-lockfile`.

## Mutation tests of `core`

When you change `packages/core`, `packages/shared` or `packages/fixtures`, also run the mutation tests (about two minutes, Linux, macOS or WSL; CI runs them too):

```sh
bun run mutation
```

A surviving mutant is listed with its line: add the missing test, or simplify the code if no behavior depends on it. See `packages/core/AGENTS.md`.

## Commands by topic

| Failure           | Command                      |
| ----------------- | ---------------------------- |
| Lint              | `bun run lint`               |
| Formatting        | `bun run format:check`       |
| Types             | `bun run typecheck`          |
| Dead code         | `bun run knip`               |
| Agent pointers    | `bun run check:agents`       |
| Dart doc comments | `bun run check:dart-docs`    |
| ADRs              | `bun run check:adrs`         |
| Site translations | `bun run check:translations` |
| Translated texts  | `bun run check:locales`      |
| Markdown links    | `bun run check:links`        |
| Script tests      | `bun run test:scripts`       |
| Package tests     | `bun run test`               |
| Dependency audit  | `bun run check:audit`        |

## Done when

- `bun install --frozen-lockfile` finishes without modifying `bun.lock`.
- `bun run check` exits with code 0.
- `bun run test:scripts` and `bun run test` exit with code 0.
- `git status` shows no file modified by `bun run format` that is not committed.
- The output was read, not only the exit code.
