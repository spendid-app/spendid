# Playbook: publish a version

A version is published by its Git tag `vX.Y.Z`: `.github/workflows/publish-image.yml` then builds, tests and publishes the server image, and moves the documentation site to that version. The maintainer publishes; an agent creates no tag and no release without their explicit approval of that action. Commands run from the repository root, in Bash.

Publishing cannot be undone: the migrations that the version contains are never edited again (`AGENTS.md`), and a published version is never replaced.

## Once, before the first version: put the site online

Until this is done, the links to <https://docs.spendid.maelchiotti.dev> of the README and of the web app lead nowhere. The maintainer does it, or approves each action.

1. Create the branch that Cloudflare publishes, from `main`:

   ```sh
   git fetch origin
   git push origin origin/main:refs/heads/published-docs
   ```

2. In the Cloudflare dashboard, "Workers & Pages", create a Worker from the GitHub repository, with access to this repository only:

   | Setting           | Value                 |
   | ----------------- | --------------------- |
   | Name              | `spendid-docs`        |
   | Production branch | `published-docs`      |
   | Build command     | `bun run site:build`  |
   | Deploy command    | `bun run site:deploy` |
   | Root directory    | `/`                   |
   | API token         | a new one             |

3. In its settings, "Build", "Branch control", check that the production branch is `published-docs`, as Cloudflare takes the default branch of the repository otherwise, and turn "Enable Preview Builds" off.
4. Check the site before the first tag: it opens in English and in French, this page has `no-transform` in its `Cache-Control`, and it holds no `cloudflareinsights` and no `/cdn-cgi/`, the scripts that Cloudflare adds. Check the header too: Cloudflare leaves its analytics out for visitors in Europe, so their absence alone proves nothing there.

   ```sh
   curl --fail --silent --show-error --include https://docs.spendid.maelchiotti.dev/self-hosting/configuration | grep --extended-regexp --ignore-case --only-matching '^cache-control:.*|cloudflareinsights|/cdn-cgi/'
   ```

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
7. Check that the site shows the version, a few minutes later. This prints `blob/vX.Y.Z/` only:

   ```sh
   curl --fail --silent --show-error https://docs.spendid.maelchiotti.dev/self-hosting/quick-start | grep --only-matching 'blob/v[0-9.]*/' | sort --unique
   ```

   If it does not, see "When the site does not follow".

8. Publish the release, last, so that it never announces an image or a page that does not exist. On GitHub, open "Releases", then "Draft a new release". Choose the existing tag `vX.Y.Z`, use the version as the title and generate the notes. Say in them whether the files of `docker/` that an instance copies changed (Compose files, env files, backup script), as the update page of the site tells users to look for it.

## When the workflow fails

The image has no tag until every test passed, so users see nothing of a failed run.

- **The job "The version can be published" fails**: its message gives the reason. If the registry did not answer, use "Re-run failed jobs" later. Otherwise the tag is wrong: while no image is published under it, delete the tag, fix the cause, then start again from step 4.
- **Another job fails for a passing reason** (network, registry): use "Re-run failed jobs". "Re-run all jobs" refuses a version whose image is already tagged.
- **The code is at fault**: fix it on `main`. While no image is published under the version, delete the tag, then publish the same version again. Otherwise publish the next patch version.

## When the site does not follow

- **The job "The documentation site follows the greatest version" fails**: the images are published all the same. GitHub may refuse that a workflow pushes a commit that changes workflow files. Move the branch by hand, for the greatest version only:

  ```sh
  git fetch origin
  git push --force-with-lease origin "vX.Y.Z^{commit}:refs/heads/published-docs"
  ```

- **The branch is on the tag, but the site is not**: read the build history of `spendid-docs` in the Cloudflare dashboard, and retry the build that failed. If none started, check that the GitHub app of Cloudflare still has access to the repository.
- **A page must be corrected between two versions**: fix it on `main`, then cherry-pick the commit onto `published-docs`. The next version replaces the branch.

## Done when

- The workflow "Publish image" is green.
- `X.Y.Z`, `X.Y`, `X.Y.Z-distroless` and `X.Y-distroless` can be pulled without an account, for amd64 and arm64.
- The site shows `X.Y.Z`, if it is the greatest version.
- The release says what changed.
