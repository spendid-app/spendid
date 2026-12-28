# Playbook: review a PR

For the maintainer or for an agent that did not write the PR. An agent never merges its own PR.

## Steps

1. Read the PR and its linked issue:

   ```sh
   gh pr view <number>
   gh issue view <issue number>
   ```

2. Check the frame: the PR contains `Closes #N`, handles a single issue, the branch is named `type/number_name`, and the assignee, labels, milestone and Project match the issue. A translation pull request of Weblate (`chore(l10n): update translations`) has no issue, so none of this applies to it, nor `Refs #N` to its commits: check instead that it changes only locale files other than `en-US.json`, and merge it as the `i18n` playbook says.
3. Check out the branch in a clean folder and replay the verification (playbook `docs/dev/playbooks/check.md`):

   ```sh
   gh pr checkout <number>
   bun install --frozen-lockfile
   bun run check
   bun run test:scripts
   bun run test
   ```

4. Read the diff commit by commit:

   ```sh
   gh pr diff <number>
   ```

5. Apply the checklist:
   - The change meets the acceptance criteria of the issue, nothing more.
   - Tests cover every added behavior; a bug-fix test fails without the fix.
   - No test disabled or weakened, no lint rule ignored without a written reason.
   - Each web test catches a defect that a user would suffer, and not only a text, a style or a layout (rules of the `tests` playbook).
   - Every dependency added is pinned to an exact version published at least 7 days earlier, and the PR lists each package it brings into the lockfile with a license compatible with AGPL-3.0-or-later.
   - No generated file edited by hand, no published migration edited.
   - No secret, no personal data, no tracking or third-party service.
   - No attribution to an AI tool in commits, the PR or files.
   - Commits follow Conventional Commits, one per topic, with `Refs #N`.
   - The code follows the conventions of `AGENTS.md`: named types, named typed functions, no hard-coded configuration.
   - Visible text goes through i18n; documentation and changelog follow when visible behavior changes; a changed page of the site is changed in both English and French, and the two say the same thing; an ADR exists for any deviation from the plan.
   - Workflow actions stay pinned by SHA and limited to the allowed actions.
   - Everything committed or public is in English.

6. Give the verdict: precise comments on the relevant lines, then approval or a request for changes.

   ```sh
   gh pr review <number> --approve
   gh pr review <number> --request-changes --body "<reasons>"
   ```

7. Do not merge if you are the author. The maintainer squash-merges once CI is green.

## Done when

- Every checklist item is ticked or commented in the PR.
- `bun run check`, `bun run test:scripts` and `bun run test` were replayed on the branch and their output read.
- A verdict (approval or requested changes) is posted.
