# 0018. Dependency audit and updates

- Status: accepted
- Date: 2026-11-24
- Issue: #20

## Context

The plan requires a dependency audit in CI ([governance](../plan/governance.md)) with `bun audit`, `osv-scanner` and Dependabot ([security](../plan/security.md#supply-chain-and-secrets)), without saying what fails the build. Three facts shape the answer:

- `bun audit` (built into Bun 1.4.5) reports 6 moderate advisories in `bun.lock`, all in dev tooling (`glob`, `minimatch` and `qs`, through `@stryker-mutator/core` and `@vue/test-utils`). `bun audit fix` fixes none of them: each is blocked by the range of the package that depends on it. The production dependencies have none.
- `pubspec.lock` has no audit command in the Dart SDK, and `osv-scanner` has no severity threshold: anything it finds fails.
- The repository is private without GitHub Advanced Security, so a SARIF report cannot be uploaded to code scanning.

Rejected options:

- Failing on every advisory with an ignore list: the 6 current advisories would be ignored by hand and revisited as upstream releases come, for packages that never reach a user.
- `osv-scanner` on `bun.lock` too: without a threshold, it would need its own ignore list repeating the `bun audit` policy.
- The reusable workflow of `google/osv-scanner-action`: it fails a PR only on the advisories that the PR adds, but its main output is a SARIF upload, unavailable here, and its steps are outside the repository.

## Decision

An `Audit` workflow runs on every PR, on `main` and every Monday, so that an advisory published without a code change still shows up.

- `bun run check:audit` runs `bun audit --production`, which fails on an advisory of any severity in a package the server or the web app ships, then `bun audit --audit-level=high`, which fails on a high or critical advisory in any package, dev tooling included.
- `osv-scanner` scans `pubspec.lock` only and fails on any advisory: Dart has no other audit, and `bun.lock` stays under the `bun audit` threshold. The workflow downloads release 2.7.1 of the Linux binary and checks its SHA-256 before running it; the version and checksum are set once, in the workflow.
- Dependabot (`.github/dependabot.yml`) proposes updates every week for Bun, pub, GitHub Actions and the images of `docker/`, with minor and patch updates grouped per ecosystem and a 7-day cooldown before a new release is proposed. Its commits follow Conventional Commits (`build(deps)`, `ci(deps)`).

### Dependencies

| Tool          | Version | Kind                           | License    |
| ------------- | ------- | ------------------------------ | ---------- |
| `osv-scanner` | 2.7.1   | CI binary, not a package       | Apache-2.0 |
| `bun audit`   | 1.4.5   | built into Bun, already in use | MIT        |
| Dependabot    | -       | GitHub service, already in use | -          |

`osv-scanner` is a single static Go binary run in CI only; it adds nothing to the lockfiles and is not shipped. Apache-2.0 is compatible with AGPL-3.0.

## Consequences

- A moderate or low advisory in a dev-only package does not fail CI and is only counted by the audit (`6 below --audit-level=high` today); `bun audit` without options lists it, and Dependabot alerts, once enabled in the repository settings, list every advisory.
- The Monday run can fail without any change to the repository: the fix is an update or, if none exists, a decision recorded in the PR that ignores the advisory with `--ignore` or an `osv-scanner.toml`.
- Dependabot cannot update the `osv-scanner` binary: its version and checksum are bumped by hand, from the `osv-scanner_SHA256SUMS` file of the release.
- Dependabot PRs are not linked to an issue and do not follow the branch naming of the repository; they are reviewed like any PR, and a major update that changes a decision still needs an ADR.
