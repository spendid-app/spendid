# 0017. The Docker image runs the sources on the distroless Bun image

- Status: accepted
- Date: 2026-11-24
- Issue: #22

## Context

The server is distributed as a Docker image built for amd64 and arm64, started by `docker/compose.minimal.yaml` with SQLite (`docs/dev/plan/roadmap.md`, `docs/dev/plan/data-api.md`). Images are pinned by version and digest (`docs/dev/plan/security.md`). At runtime the server needs Bun itself (`bun:sqlite` is built in), its JavaScript dependencies (`pg`, `kysely`, `hono`, `zod`) and the sources of `@spendid/server` and `@spendid/shared`; later dependencies such as sharp ship native binaries.

Rejected options:

- `bun build --compile` into a single executable: smallest image, but native modules and files read at runtime (migrations, native binaries) do not fit in the executable.
- `bun build` into one JavaScript bundle: same limit for native modules, and a build step whose output differs from the code the tests run.
- A Node.js image: the server uses Bun APIs (`Bun.serve`, `bun:sqlite`).

## Decision

`docker/Dockerfile` has two stages, both on the official images of the Bun version pinned in `package.json`:

- `build`, on `oven/bun:<version>-slim`, installs the production dependencies of `@spendid/server` from the frozen lockfile and copies the sources of `server` and `shared`, without a build step.
- `runtime`, on `oven/bun:<version>-distroless`, receives that tree, runs as the unprivileged user 65532, stores its data in the `/data` volume and checks its liveness with `src/healthcheck.ts`, since the image has neither a shell nor curl.

Both images are pinned by digest. License check: Bun and its images are MIT; the distroless base comes from Google's distroless project, Apache-2.0, with Debian packages under their free licenses. All are compatible with AGPL-3.0, and none is linked into the code of spendid.

The compose files only name the image, `ghcr.io/spendid-app/spendid:<x.y.z>`, pinned to a version. The CI builds it on native amd64 and arm64 runners, without publishing it, tags it as the compose file expects, and starts the minimal compose to request `/health`.

## Consequences

- The image runs exactly the sources that the tests run, and a native dependency only needs its platform binary installed by `bun install`.
- The image holds no shell: debugging goes through `docker run --entrypoint bun` or a temporary slim image.
- A Bun upgrade changes three places: `packageManager` and the two image tags and digests of the Dockerfile.
- Until the first release is published, the compose file cannot pull its image: the CI and a local build tag the image under the expected name. Publishing is a separate task.
