# Contributing to spendid

Thank you for your interest. The detailed instructions, shared by humans and agents, are in [AGENTS.md](AGENTS.md); the design plan is in `docs/dev/plan/`. The [code of conduct](CODE_OF_CONDUCT.md) applies to every exchange.

Everything committed or public (code, documentation, commits, issues, pull requests) is written in English.

## Workflow

Set up your editor once with the playbook `docs/dev/playbooks/ide.md` (VS Code, WebStorm, Android Studio).

1. Pick or open an issue. Tasks live only in GitHub issues; take one whose dependencies are closed.
2. Create a branch `type/number_name` from `main`: a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) type, the issue number, a short kebab-case name in English (e.g. `feat/42_expense-form`).
3. Make Conventional Commits, one per topic, each with a `Signed-off-by` line (see below).
4. Before pushing: `bun install --frozen-lockfile`, `bun run format`, `bun run check`, `bun run test:scripts` and `bun run test` (playbook `docs/dev/playbooks/check.md`).
5. Open a small PR linked to its issue with `Closes #N`, following the PR template. It is squash-merged after the maintainer approves; the author does not merge their own PR.

Rebase and `git push --force-with-lease` are allowed on your branch, never on `main`.

## Definition of done

- `bun run check` is green and its output was read.
- Tests added for every behavior; a bug-fix test fails without the fix.
- Generated client up to date if the API changes.
- i18n complete (en and fr) if visible text changes.
- Documentation up to date if visible behavior changes.
- ADR (`docs/dev/decisions/`) if a decision deviates from the plan.
- PR linked to its issue with `Closes #N`.

## Developer Certificate of Origin (DCO)

The project does not require a CLA, but every commit must carry a `Signed-off-by` line certifying that you have the right to submit the code under the project license (AGPL-3.0), per the [Developer Certificate of Origin](https://developercertificate.org/). Add it with:

```sh
git commit -s
```

It looks like `Signed-off-by: Jane Doe <jane@example.org>`.

## License

By contributing, you agree that your contribution is distributed under the [AGPL-3.0](LICENSE) license.

## Security

Do not report a vulnerability in a public issue: follow [SECURITY.md](SECURITY.md).
