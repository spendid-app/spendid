# 0017. The Docker image runs the sources on the Bun slim image

- Status: accepted
- Date: 2026-11-24
- Issue: #22

## Context

The server is distributed as a Docker image built for amd64 and arm64, started by `docker/compose.minimal.yaml` with SQLite (`docs/dev/plan/roadmap.md`, `docs/dev/plan/data-api.md`). Images are pinned by version and digest (`docs/dev/plan/security.md`). At runtime the server needs Bun itself (`bun:sqlite` is built in), its JavaScript dependencies (`pg`, `kysely`, `hono`, `zod`) and the sources of `@spendid/server`, `@spendid/core` and `@spendid/shared`; later dependencies such as sharp ship native binaries.

Rejected options:

- `bun build --compile` into a single executable: smallest image, but native modules and files read at runtime (migrations, native binaries) do not fit in the executable.
- `bun build` into one JavaScript bundle: same limit for native modules, and a build step whose output differs from the code the tests run.
- A Node.js image: the server uses Bun APIs (`Bun.serve`, `bun:sqlite`).

## Decision

`docker/Dockerfile` has three stages, all on the official images of the Bun version pinned in `package.json`:

- `build`, on `oven/bun:<version>-slim`, installs the production dependencies of `@spendid/server` from the frozen lockfile and copies the sources of `server`, `shared` and `core` and the server migrations, without a build step.
- `runtime`, the last stage and so the default target, continues from `build`: the Debian slim base keeps a shell and a package manager, which self-hosters use to debug in or to install tools. It runs as the unprivileged user 65532 and stores its data in the `/data` volume.
- `runtime-distroless`, on `oven/bun:<version>-distroless`, receives the same tree: smaller (about 58 MB compressed against 81 MB), with no shell and no package manager. It is published with the `-distroless` tag suffix, for example `0.1.0-distroless`.

Both runtime stages check their liveness with `src/healthcheck.ts`, since the distroless image has no curl. Both bases are pinned by digest. License check: Bun and its images are MIT; the distroless base comes from Google's distroless project, Apache-2.0, with Debian packages under their free licenses. All are compatible with AGPL-3.0, and none is linked into the code of spendid.

The compose files only name the image, `ghcr.io/spendid-app/spendid:<x.y.z>`, pinned to a version; `SPENDID_TAG` picks another tag such as `0.1.0-distroless`. The CI builds both variants on native amd64 and arm64 runners, without publishing them, tags each one as the compose file expects, and starts the minimal compose to request `/health`.

## Consequences

- The image runs exactly the sources that the tests run, and a native dependency only needs its platform binary installed by `bun install`.
- Most similar self-hosted applications ship a Debian or Alpine base, so the default image favors support over size; the distroless variant stays available for those who want the smallest surface.
- A Bun upgrade changes three places: `packageManager` and the two image tags and digests of the Dockerfile.
- Until the first release is published, the compose file cannot pull its image: the CI and a local build tag the image under the expected name. Publishing is a separate task.
