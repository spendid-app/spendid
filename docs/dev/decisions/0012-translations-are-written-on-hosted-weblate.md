# 0012. Translations are written on Hosted Weblate

- Status: accepted
- Date: 2026-12-28
- Issue: #578

## Context

The [plan](../plan/README.md) kept the translations in the files of the repository, with "a tool such as Crowdin when a
third language arrives". The second language, French, has more than 600 texts to write, and the maintainer wants a tool
for it now.

`AGENTS.md` prohibits adding a third-party service, and the plan rules out a mandatory dependency on one. Both protect
the people who use or host spendid.

Rejected:

- Editing the JSON files by hand: nothing shows which texts are missing, or which ones changed in English.
- Crowdin: its software is proprietary, while Weblate is free software that can also be self-hosted.
- A self-hosted Weblate: one more server to run and to keep up to date, for one translator.

## Decision

The texts of the web client and of the server are translated on [Hosted Weblate](https://hosted.weblate.org/projects/spendid/),
in the components `web` and `server`.

- Weblate is a tool of the development, like GitHub. The application never contacts it, and it receives only the public
  files of the repository, never the data of a user or of an instance.
- The files of the repository stay the source of truth. English is written there only, and Weblate cannot change it.
- Weblate reads and writes the repository through its GitHub App, installed on this repository alone. The App may write
  contents and pull requests; the rules of `main` still require a pull request and its checks.
- The translations come back as one pull request, titled `chore(l10n): update translations`. It belongs to no issue: its
  branch is named by the App, and it has neither `Closes #N` nor `Refs #N`.
- A new language is added by a change of the code first, then on Weblate.

## Consequences

Anyone can translate without Git, and a missing text is visible. Leaving Weblate costs nothing but the tool: every merged
translation is in the repository.

Weblate advises against squash merges, the only ones `main` accepts: Git may no longer recognize the commits of Weblate,
which then reports a conflict. The [`i18n` playbook](../playbooks/i18n.md) says how to merge and how to recover.

The texts are ICU messages, as the plan says, and Weblate shows a plural as one text. The components must carry the check
`icu-message-format` for Weblate to read that syntax and to accept a correct plural. `bun run check:locales` checks every
text again in CI.

The project starts on a trial that ends on 2027-01-11. The gratis Libre plan asks for three months of active development,
which spendid reaches on 2027-02-22. If the project is removed in between, the translation goes on in the files.
