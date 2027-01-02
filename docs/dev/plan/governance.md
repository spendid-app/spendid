# Repository governance (valid for any AI agent)

Goal: that any agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot…) or a human can pick up the work without prior context. The truth lives in the repository's Markdown files and in GitHub issues; tool-specific files are only pointers.

## Instructions and procedures

- `AGENTS.md` at the root: single source of instructions for agents. Content: 10-line presentation, commands (install, lint, format, typecheck, test, generate), per-package conventions, review rules, prohibitions, list of documents to read. Short `AGENTS.md` files in the packages that have their own rules (`client`, `client_dart`, `core`, `core_dart`, `mobile`, `server`, `shared`, `site`, `web`), without repeating the root.
- `CLAUDE.md`, `GEMINI.md`, `.cursor/rules`, `.github/copilot-instructions.md`: a pointer to `AGENTS.md`, no content of their own. A CI test checks that they do not diverge.
- Repetitive procedures (check, add an endpoint, add an i18n string, write tests, set up an IDE, review a PR, publish a version) are plain Markdown in `docs/dev/playbooks/*.md`: numbered steps, exact commands, completion criteria. For Claude Code, `.claude/skills/<name>/SKILL.md` only contains a title, a description and "follow `docs/dev/playbooks/<name>.md`".
- Verification commands are scripts of the repository (`bun run check` and the other `bun run` scripts of `package.json`): the same script runs locally, in CI and with any agent.

## Context, decisions and tasks

- The plan (`docs/dev/plan/`) is the reference. Any deviation goes through a short ADR in `docs/dev/decisions/NNNN-title.md` (context, decision, consequences) that follows `0000-template.md`; `bun run check:adrs` checks their numbering and sections. A tool's own memory is never the only trace of a decision.
- The site describes what exists, in text, and takes no diagram from the plan (ADR 0010). Its architecture page lists every direct dependency, which a test of `scripts/` compares with the manifests.
- `docs/dev/glossary.md`: fixed vocabulary (group, participant, member, expense, reimbursement, balance, settlement plan, log, outbox).
- Tasks live only in GitHub: one issue per task ("task" template: acceptance criteria, required tests, dependencies through issue relations), one milestone per released version, which holds what the version ships (none while that is not decided), an issue type, a priority and an effort (S/M/L/XL) on each issue (issue type and issue fields of the organization), a GitHub Project that tracks their status, and a parent issue per phase or per large task to track progress. No file in the repository holds task state.
- An agent reads the issue with `gh` or the GitHub tool, takes the first open issue whose dependencies are closed, and closes it with `Closes #N` in its PR. Open questions are issues labeled `question`.

## Workflow and safeguards

1. One branch and one PR per issue, named `type/number_name` (Conventional Commits type, issue number, short name in kebab-case and in English, e.g. `feat/42_expense-form`). The PR is small, contains `Closes #42` and follows the PR template: linked issue, what changes, how to verify, screenshots for the interface, checkboxes of the definition of done.
2. Definition of done (in `AGENTS.md`): `check` green, tests added for any behavior, generated client up to date, complete i18n in English (the other languages optional, falling back to English), documentation updated if visible behavior changes (a page of the site in both English and French), ADR if a decision deviates from the plan, issue linked with `Closes`.
3. Mandatory CI: format, lint, types, knip, tests, generated-files check, dependency audit, and the mutation tests of `core` when `core`, `shared` or `fixtures` change. Squash merge. An agent does not merge its own PR: the maintainer or another agent (checklist `docs/dev/playbooks/review.md`) approves.
4. Commits follow Conventional Commits. No attribution to an AI agent or tool (`Co-Authored-By`, "Generated with…") in a commit, a PR or a file, as `AGENTS.md` prohibits.

Safeguards:

- No direct write to the main branch, no `force push` or history rewrite on it (GitHub branch protection as soon as the repository is public).
- On a task branch, rebase and `git push --force-with-lease` are allowed, never an unguarded `--force`.
- Prohibited: adding a dependency without checking its license (AGPL-3.0-or-later compatible), adding tracking or a third-party service, editing an already published migration, editing the shared fixtures without updating `core` in the same PR (and `core_dart` too from the Basic Android app phase: until then it only loads and validates them), disabling or loosening a test to turn it green, writing a secret or personal data in the repository.
- Generated files (client, OpenAPI export, Dart models) are never edited by hand: regenerate.
- A migration is published once a release contains it. Until the first release no instance exists: a schema change edits `0001_init`, and development databases are created again. From the first release on, every schema change is a new migration file.
- A dependency is added at an exact version published at least 7 days earlier (the cooldown Dependabot applies to updates). The PR lists each package it brings into the lockfile with its license, all compatible with AGPL-3.0-or-later. A dependency that replaces a choice of [stack](stack.md) is a deviation from the plan.
- A task that is too large or ambiguous is split or raised in an issue comment or in a `question` issue, not guessed.

## Contribution and license

- `LICENSE` (AGPL-3.0-or-later), `CONTRIBUTING.md` (which restates the definition of done), `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue and PR templates, `CODEOWNERS`.
- No CLA. No `THIRD_PARTY_LICENSES` file is committed: the licenses of the dependencies are checked when a dependency is added, and `bun.lock` and `pubspec.lock` pin the exact versions that anyone can audit.
- Changelog generated from Conventional Commits, published with each release.
