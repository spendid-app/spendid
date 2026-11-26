# AGENTS.md

Single source of instructions for every agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot…) and for humans. `CLAUDE.md`, `GEMINI.md`, `.cursor/rules/agents.mdc` and `.github/copilot-instructions.md` are only pointers to this file: add nothing to them (CI fails otherwise).

## Overview

- spendid is a Tricount alternative: free, open source (AGPL-3.0-or-later), self-hostable.
- Same workflow: groups, expenses, balances, reimbursements. No bank integration.
- The server (Bun + Hono) is the source of truth; clients send intents.
- Clients: web (Vue 3, PWA) and mobile (Flutter, Android). Offline writes go through an outbox.
- One currency per group, amounts as integers (minor units), UUIDv7 identifiers created by the client.
- Databases: PostgreSQL or SQLite, through Kysely. Real time: one SSE stream per user.
- Monorepo: Bun for TypeScript (`packages/*`), pub workspaces for Dart.
- Non-goals: advertising, analytics, tracking, mandatory dependency on a third-party service.
- The design plan (`docs/dev/plan/`) is the reference; any deviation goes through an ADR.
- Tasks live in GitHub issues, nowhere else.

## Commands

Run from the repository root (Bun 1.4.5, see `packageManager` in `package.json`).

| Command                    | Purpose                                                                          |
| -------------------------- | -------------------------------------------------------------------------------- |
| `bun install`              | install dependencies (`--frozen-lockfile` in CI)                                 |
| `bun run lint`             | oxlint with type-aware rules, warnings fail                                      |
| `bun run format`           | format the whole repository with oxfmt                                           |
| `bun run format:check`     | check formatting without changing files                                          |
| `bun run typecheck`        | `tsc --noEmit` in every package, then in `scripts/`                              |
| `bun run knip`             | report unused files, exports and dependencies                                    |
| `bun run check:agents`     | check pointer files against this file, and that every playbook has its skill     |
| `bun run check:dart-docs`  | check Dart comments: one-line doc summary, no plan or ADR reference              |
| `bun run check:adrs`       | check ADR numbering (unique, sequential), fields and sections                    |
| `bun run test:scripts`     | test the repository scripts (`scripts/*.test.ts`)                                |
| `bun run test`             | run the `test` script of every package (`bun test`)                              |
| `bun run test:web`         | test the web client (Vitest in `packages/web`)                                   |
| `bun run site:dev`         | serve the VitePress site of `packages/site` with live reload                     |
| `bun run site:build`       | build the site into `packages/site/.vitepress/dist`; a dead link fails the build |
| `bun run test:server`      | test the server (`bun test` in `packages/server`)                                |
| `bun run smoke:sse-proxy`  | SSE stream through Caddy, nginx and Traefik, cut and resume (Docker, ~2 min)     |
| `bun run mutation`         | mutation tests of `core`, 100 % required (Linux, macOS or WSL)                   |
| `bun run fixtures:oracle`  | compare every fixture case with the oracle; `--write` rewrites those that differ |
| `bun run check:currencies` | compare the ISO 4217 table of `core` with the official list (network)            |
| `bun run check:audit`      | audit dependencies: any advisory in production, high and above in dev (network)  |
| `bun run db:test:up`       | start the test PostgreSQL of `docker/compose.test.yaml` and wait for it (Docker) |
| `bun run db:test:down`     | stop the test PostgreSQL and drop its data                                       |
| `bun run check`            | lint, format:check, typecheck, knip, check:agents, dart-docs, adrs               |

`bun run check` is the exit gate: the same script runs locally, in CI and for any agent. Test, generation and release commands are added here with the packages that introduce them. Step-by-step procedure: `docs/dev/playbooks/check.md`; adding a route, writing tests and adding a visible text have theirs (`new-endpoint`, `tests`, `i18n`).

Dart packages (`packages/client_dart`, `packages/core_dart`, `packages/mobile`) form a pub workspace (root `pubspec.yaml`, versioned `pubspec.lock`). The Flutter version is pinned in `.fvmrc`: run `fvm flutter pub get` at the root, then `fvm flutter analyze`, `fvm flutter test` and `fvm dart format --set-exit-if-changed .` in each package. They are not covered by oxlint or oxfmt.

## Conventions

- Everything committed or public is in English: code, identifiers, comments, documentation, commit messages, issues and pull requests.
- Conventional Commits, one commit per topic, body ending with `Refs #N`. Branches and PRs are named `type/number_name` (e.g. `feat/42_expense-form`); one PR per issue with `Closes #N`.
- Strict TypeScript. Named types rather than inline object types, never `any`, named functions with explicit return types.
- Comments:
  - A comment only explains what a senior developer could misread without it. It never restates what the code does.
  - Before writing a comment, make the code say it: a better name, a named constant or type, a small named function, a simpler structure. Comment only what is still unclear after that.
  - A comment that justifies a design decision comes last: first look for a better design, even one that takes more thought or work. If there is one, adopt it instead of explaining the current one.
  - Every exported entity is documented (JSDoc, DartDoc). The documentation describes the contract (what it does, its inputs, outputs and errors), not the implementation, and does not repeat the signature. A non-exported declaration has no doc comment unless it meets the first rule.
  - Comments never cite the plan or an ADR (path, file name, section or number): the code follows them, so a comment states the rule itself. Checked by `spendid/no-plan-reference` (oxlint, tooling that reads the plan exempted in `.oxlintrc.json`) and `bun run check:dart-docs`.
  - A JSDoc, DartDoc (`///`) or block comment starts with a summary: one sentence of at most 120 characters, ending with a period and alone on the first line; then a blank line, then the optional details. Checked by `spendid/comment-summary` (oxlint) and `bun run check:dart-docs`.
- Formatting width: 120 columns (oxfmt, `.editorconfig`, `dart format`). An object literal with two or more properties has one property per line, even when it would fit on one (`spendid/multiline-objects`; `bun run lint --fix` breaks the lines, `bun run format` indents them). Destructuring, imports and type literals are not concerned. In Dart, a trailing comma keeps a collection or an argument list expanded (`trailing_commas: preserve`).
- The repository's own lint rules live in `scripts/oxlint-plugin.ts`, their limits in `scripts/config.ts`.
- Every promise is awaited, returned or explicitly handled; `bun run lint` runs oxlint with `--type-aware` (`oxlint-tsgolint`) and fails on `no-floating-promises`, `no-misused-promises`, `await-thenable` and `switch-exhaustiveness-check`. In tests, `expect(...).rejects` is not awaited (its type is `void`): use `rejectionOf` (`packages/server/tests/rejection.ts`).
- Braces always; blank line before `return`, `if`, `for`, `switch`, `try`; log and error messages are full sentences ending with a period.
- No hard-coded configuration value (URL, limit, label): declare it in one central place and read it from there.
- Prefer platform APIs and libraries already in use over home-grown code (parsing, dates, escaping).
- All user-visible text goes through i18n (English complete, the other languages optional); only the source language is edited unless asked.
- Amounts: integers in minor units; the API is camelCase, the database snake_case.
- Rules specific to a package live in its own `AGENTS.md` (`packages/<name>/AGENTS.md`), without repeating this one.

## Definition of done

1. `bun run check` is green and its output has been read.
2. Tests added for every behavior; a bug-fix test fails without the fix.
3. Generated client up to date if the API changes.
4. i18n complete in English if visible text changes (the other languages optional: a missing key falls back to English).
5. Documentation updated if visible behavior changes.
6. ADR if a decision deviates from the plan.
7. PR linked to its issue with `Closes #N`.

## Review rules

- The checklist is `docs/dev/playbooks/review.md`.
- An agent never merges its own PR: the maintainer or another agent approves. Squash merge.
- A PR stays small and handles a single issue; a task that is too large or ambiguous is split or raised as an issue comment or a `question` issue, not guessed.
- Rebase and `git push --force-with-lease` are allowed on a task branch.

## Prohibited

- Writing directly to the main branch, rewriting its history or force-pushing to it. Never `--force` without a lease.
- Adding a dependency without an ADR and a license check (compatible with AGPL-3.0-or-later).
- Adding tracking, analytics or a third-party service.
- Editing an already published migration: add a new file.
- Changing shared fixtures without updating `core` in the same PR, and `core_dart` too from phase 5 (until then it only loads and validates them).
- Disabling or weakening a test to get to green.
- Hand-editing a generated file (client, OpenAPI export, Dart models): regenerate it.
- Committing a secret or personal data.
- Adding an attribution to an AI agent or tool (`Co-Authored-By`, "Generated with…") in a commit, PR or file.

## Documents to read

| File                               | For                                                |
| ---------------------------------- | -------------------------------------------------- |
| `docs/dev/plan/README.md`          | principles, field vocabulary, vision and decisions |
| `docs/dev/plan/governance.md`      | detailed working rules                             |
| `docs/dev/plan/roadmap.md`         | phases, gates and tasks of phases 0 and 1          |
| `docs/dev/plan/monorepo.md`        | layout and dependency rules                        |
| `docs/dev/plan/stack.md`           | technical choices per layer                        |
| `docs/dev/plan/functional.md`      | screens and business rules                         |
| `docs/dev/plan/data-api.md`        | data model and routes                              |
| `docs/dev/plan/synchronization.md` | offline synchronization protocol                   |
| `docs/dev/plan/tests.md`           | testing strategy                                   |
| `docs/dev/plan/security.md`        | threat model, authentication, privacy              |
| `docs/dev/glossary.md`             | fixed vocabulary                                   |
| `docs/dev/decisions/`              | ADRs: decisions and deviations from the plan       |
| `docs/dev/playbooks/`              | step-by-step procedures, each with its skill       |
| `CONTRIBUTING.md`, `SECURITY.md`   | contributing and vulnerability reporting           |

Before starting: read the issue (`gh issue view N`) and the plan files that concern the subject.
