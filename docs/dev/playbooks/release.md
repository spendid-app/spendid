# Playbook: publish a version

A version is published by its Git tag `vX.Y.Z`: `.github/workflows/publish-image.yml` then builds, tests and publishes the server image. The maintainer publishes; an agent creates no tag and no release without their explicit approval of that action. Commands run from the repository root, in Bash.

Publishing cannot be undone: the migrations that the version contains are never edited again (`AGENTS.md`), and a published version is never replaced.

## Steps

1. Choose the version: it follows semantic versioning, as `X.Y.Z` with no suffix.
2. On a branch, write it in the `version` of the root `package.json`, then everywhere this test lists a file with the former one (Compose files, README, site pages in both languages):

   ```sh
   bun test scripts/image-version.test.ts
   ```

   Verify (playbook `docs/dev/playbooks/check.md`) and have the PR merged.

3. Check that the workflows of that commit are green on `main`: the publication runs the tests of the image and of the installation pages, not the rest of the suite.
4. Push the tag on that commit, which starts the workflow "Publish image":

   ```sh
   git fetch origin
   git tag vX.Y.Z <commit>
   git push origin vX.Y.Z
   ```

5. Once the workflow is green, check that both architectures are published, for each variant:

   ```sh
   docker buildx imagetools inspect ghcr.io/spendid-app/spendid:X.Y.Z
   docker buildx imagetools inspect ghcr.io/spendid-app/spendid:X.Y.Z-distroless
   ```

6. For the first version only: if GitHub created the package as private, make it public in its settings; this cannot be undone. Then run `docker logout ghcr.io` and the commands of step 5 again: they must work without an account.
7. Publish the release, last, so that it never announces an image that does not exist. On GitHub, open "Releases", then "Draft a new release". Choose the existing tag `vX.Y.Z`, use the version as the title and generate the notes. Say in them whether the files of `docker/` that an instance copies changed (Compose files, env files, backup script), as the update page of the site tells users to look for it.

## When the workflow fails

The image has no tag until every test passed, so users see nothing of a failed run.

- **The job "The version can be published" fails**: its message gives the reason. If the registry did not answer, use "Re-run failed jobs" later. Otherwise the tag is wrong: while no image is published under it, delete the tag, fix the cause, then start again from step 4.
- **Another job fails for a passing reason** (network, registry): use "Re-run failed jobs". "Re-run all jobs" refuses a version whose image is already tagged.
- **The code is at fault**: fix it on `main`. While no image is published under the version, delete the tag, then publish the same version again. Otherwise publish the next patch version.

## Done when

- The workflow "Publish image" is green.
- `X.Y.Z`, `X.Y`, `X.Y.Z-distroless` and `X.Y-distroless` can be pulled without an account, for amd64 and arm64.
- The release says what changed.
