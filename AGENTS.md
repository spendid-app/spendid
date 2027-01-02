# AGENTS.md

Single source of instructions for every agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot…) and for humans. `CLAUDE.md`, `GEMINI.md`, `.cursor/rules/agents.mdc` and `.github/copilot-instructions.md` are only pointers to this file: add nothing to them (CI fails otherwise).

## Overview

- spendid is a Tricount alternative (groups, expenses, balances, reimbursements): free, AGPL-3.0-or-later, self-hostable. No bank integration, advertising, tracking or mandatory third-party service.
- The server (Bun + Hono, PostgreSQL or SQLite) is the source of truth; the web (Vue 3 PWA) and Android (Flutter) clients send intents, offline through an outbox.
- `docs/dev/plan/` is the reference; a deviation goes through an ADR (`docs/dev/decisions/`). The API contract is the exported `packages/client/openapi.json` and the database schema is the migrations: no copy of either is written first.
- Tasks live in GitHub issues, nowhere else.

## Commands

Run from the repository root; the other scripts are in `package.json`.

- `bun install --frozen-lockfile`, `bun run format`.
- `bun run check`: the exit gate, the same locally and in CI (lint, format, types, knip, repository checks).
- `bun run db:test:up` (Docker), then `bun run test:scripts` and `bun run test`.
- `bun run test:e2e`: the journeys of the web client in Chromium (`packages/e2e/AGENTS.md`), after `bun run db:test:up`.
- `bun run client:generate` after an API change.
- `bun run db:seed <server URL> [count]`: creates the development accounts on a running local server.
- Dart packages: `fvm flutter pub get` at the root, then `fvm flutter analyze`, `fvm flutter test` (`fvm dart test` without Flutter) and `fvm dart format --set-exit-if-changed .` in each. oxlint and oxfmt do not cover them. `.fvmrc` and `environment.flutter` of `pubspec.yaml` pin the same version.

Playbooks in `docs/dev/playbooks/`: `check`, `new-endpoint`, `tests`, `i18n`, `review`, `release`.

## Conventions

- Everything committed or public is in English: code, identifiers, comments, documentation, commit messages, issues and pull requests.
- Conventional Commits, one commit per topic, body ending with `Refs #N`. Branches and PRs are named `type/number_name` (e.g. `feat/42_expense-form`); one PR per issue with `Closes #N`. The translation pull requests that Weblate opens are the exception: its application names their branch, and they have no issue, hence neither `Closes #N` nor `Refs #N` (`docs/dev/playbooks/i18n.md`).
- Strict TypeScript. Named types rather than inline object types, named functions with explicit return types.
- Code quality (names, functions, comments, error handling, tests) follows the `clean-code` skill (`wondelai/skills@clean-code`).
- Formatting width: 120 columns. In Dart, a trailing comma keeps a collection or an argument list expanded.
- The repository's own lint rules live in `scripts/oxlint-plugin.ts`, their limits in `scripts/config.ts`.
- In tests, use `rejectionOf` (`packages/server/tests/support/rejection.ts`) to check a rejection, not `expect(...).rejects`.
- Blank line before `return`, `if`, `for`, `switch`, `try`; log and error messages are full sentences ending with a period.
- No hard-coded configuration value (URL, limit, label): declare it in one central place and read it from there.
- Prefer platform APIs and libraries already in use over home-grown code (parsing, dates, escaping).
- All user-visible text goes through i18n (English complete, the other languages optional); only the source language is edited unless asked.
- The pages of the documentation site (`packages/site/docs`) are not covered by the rule above: every page is written in English and in French, and a change to a page changes both. Code blocks are identical in the two (`bun run check:translations`).
- A database seeded for development or manual testing holds only the accounts `Dev N`, `dev-N@example.com`, password `spendid-dev-N` (N from 1): create them with `bun run db:seed`, never on a real instance. Automated tests keep their own accounts. Screenshots for the documentation are the exception: they show made-up people (such as `Alex`, `alex@example.com`), in a throwaway database.
- Amounts: integers in minor units; the API is camelCase, the database snake_case.
- Rules specific to a package live in its own `AGENTS.md` (`packages/<name>/AGENTS.md`), without repeating this one.

## Definition of done

1. `bun run check` is green and its output has been read.
2. Tests added for every behavior; a bug-fix test fails without the fix. A test catches a defect that a user would suffer, and that no other test catches: a wording, a color, an icon or a layout chosen for its looks gets none. Read `docs/dev/playbooks/tests.md` before writing one.
3. Generated client, i18n (English) and documentation up to date with the change (a site page in both English and French).
4. ADR if a decision deviates from the plan.
5. PR linked to its issue with `Closes #N`.

## Review rules

- The checklist is `docs/dev/playbooks/review.md`.
- An agent never merges its own PR: the maintainer or another agent approves. Squash merge.
- A PR stays small and handles a single issue; a task that is too large or ambiguous is split or raised as an issue comment or a `question` issue, not guessed.
- Rebase and `git push --force-with-lease` are allowed on a task branch.

## Prohibited

- Writing directly to the main branch, rewriting its history or force-pushing to it. Never `--force` without a lease.
- Adding a dependency without a license check (compatible with AGPL-3.0-or-later): the PR lists each package it brings into the lockfile with its license. A dependency is pinned to an exact version published at least 7 days earlier.
- Adding tracking, analytics or a third-party service.
- Editing an already published migration (one that a release contains): add a new file. Until the first release, a schema change edits `0001_init`.
- Changing shared fixtures without updating `core` in the same PR, and `core_dart` too from the Basic Android app phase (until then it only loads and validates them).
- Disabling or weakening a test to get to green.
- Hand-editing a generated file (client, OpenAPI export, Dart models): regenerate it.
- Committing a secret or personal data.
- Adding an attribution to an AI agent or tool (`Co-Authored-By`, "Generated with…") in a commit, PR or file.

## Documents to read

Before starting, read the issue (`gh issue view N`) and the plan files of its subject: `docs/dev/plan/README.md` (principles and vocabulary) indexes the others. Also `docs/dev/glossary.md` (fixed vocabulary), `CONTRIBUTING.md` and `SECURITY.md`.
