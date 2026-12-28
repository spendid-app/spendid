# Contributing to spendid

Thank you for your interest. The detailed instructions, shared by humans and agents, are in [AGENTS.md](AGENTS.md); the design plan is in `docs/dev/plan/`. The [code of conduct](CODE_OF_CONDUCT.md) applies to every exchange.

Everything committed or public (code, documentation, commits, issues, pull requests) is written in English.

## Workflow

Set up your editor once with the playbook `docs/dev/playbooks/ide.md` (VS Code, WebStorm, Android Studio).

1. Pick or open an issue. Tasks live only in GitHub issues; take one whose dependencies are closed.
2. Create a branch `type/number_name` from `main`: a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) type, the issue number, a short kebab-case name in English (e.g. `feat/42_expense-form`).
3. Make Conventional Commits, one per topic.
4. Before pushing: `bun install --frozen-lockfile`, `bun run format`, `bun run check`, `bun run test:scripts` and `bun run test` (playbook `docs/dev/playbooks/check.md`).
5. Open a small PR linked to its issue with `Closes #N`, following the PR template. It is squash-merged after the maintainer approves; the author does not merge their own PR.

Rebase and `git push --force-with-lease` are allowed on your branch, never on `main`.

## Translating

The application is translated on [Hosted Weblate](https://hosted.weblate.org/projects/spendid/), without Git: create an account, choose a language and translate. The rules on parameters and plural forms are in the playbook `docs/dev/playbooks/i18n.md`. To ask for a new language, open an issue. English is changed in the repository, and so are the pages of the documentation site.

## Definition of done

- `bun run check` is green and its output was read.
- Tests added for every behavior; a bug-fix test fails without the fix.
- Generated client up to date if the API changes.
- i18n complete in English if visible text changes (the other languages optional: a missing key falls back to English).
- Documentation up to date if visible behavior changes. Every page of the documentation site (`packages/site/docs`) is written in English and in French: change both.
- ADR (`docs/dev/decisions/`) if a decision deviates from the plan.
- A new dependency is pinned to an exact version published at least 7 days earlier, and the PR lists each package it brings into the lockfile with its license, compatible with AGPL-3.0-or-later.
- PR linked to its issue with `Closes #N`.

## License

By contributing, you agree that your contribution is distributed under the [AGPL-3.0-or-later](LICENSE) license, that is the GNU Affero General Public License, either version 3 of the License, or (at your option) any later version.

## Security

Do not report a vulnerability in a public issue: follow [SECURITY.md](SECURITY.md).
