# Run the project

spendid is a monorepo: Bun workspaces for the TypeScript packages (`packages/*`) and a pub workspace for the Dart packages. Every command below runs from the repository root unless stated otherwise. The rules for contributors and agents are in `AGENTS.md`, `CONTRIBUTING.md` and the playbooks of `docs/dev/playbooks/`; this page only gets you started.

## Prerequisites

| Tool                | For                                                                          |
| ------------------- | ---------------------------------------------------------------------------- |
| Bun 1.4.5           | everything in TypeScript (version in the `packageManager` of `package.json`) |
| Docker              | the test PostgreSQL, the server image and the reverse proxy smoke test       |
| Flutter through FVM | the Dart packages only (version in `.fvmrc`)                                 |
| Linux, macOS or WSL | the mutation tests of `core` only                                            |

## Install

```sh
bun install
```

CI runs `bun install --frozen-lockfile`, which fails instead of changing `bun.lock`. For the Dart packages, run `fvm flutter pub get` once at the root.

## Check

```sh
bun run format
bun run check
```

`bun run format` rewrites the files with oxfmt. `bun run check` is the gate that CI runs too: type-aware lint (oxlint, a warning fails), formatting, types of every package, dead code (knip), agent pointer files, Dart doc comments and ADR numbering.

## Test

The server tests run on SQLite and on PostgreSQL. Start the test PostgreSQL first:

```sh
bun run db:test:up
bun run test:scripts
bun run test
bun run db:test:down
```

- `bun run db:test:up` starts PostgreSQL 19 on port 5433 with Docker and waits for it; it keeps running until `bun run db:test:down`, which also drops its data. Each test file creates its own database on it, so several runs can share it.
- To use another server, set `TEST_DATABASE_URL` (`postgres://user:password@host:port/<name>_test`, with a user allowed to create databases).
- `bun run test:scripts` tests the repository scripts and lint rules; `bun run test` runs the `test` script of every package.
- `bun run mutation` runs the mutation tests of `core` (about two minutes, every mutant must be killed). Run it after a change to `core`, `shared` or `fixtures`.

## Docker

The server image is built from `docker/Dockerfile`, with two targets: `runtime` (Bun slim) and `runtime-distroless` (smaller, no shell).

```sh
docker build --file docker/Dockerfile --target runtime --tag ghcr.io/spendid-app/spendid:0.1.0 .
```

`docker/compose.minimal.yaml` starts a single container with its data in SQLite, listening on port 3000. It reads the three required variables from `docker/minimal.env`: set `SECRET_KEY` there first (at least 32 bytes, for example `openssl rand -base64 48`). `docker/compose.yaml` runs the server with PostgreSQL and `docker/complete.env`, which lists every variable: see the [installation](../self-hosting/installation).

```sh
docker compose --file docker/compose.minimal.yaml up --detach --wait
curl http://localhost:3000/health
```

`bun run smoke:sse-proxy` (about two minutes) runs the real-time stream through Caddy, nginx and Traefik, cuts it and checks that clients resume, with the configurations of the [reverse proxy guide](../self-hosting/reverse-proxy).

## Per package

| Package                    | Commands                                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`                     | `bun run --filter @spendid/core test`, `bun run mutation`                                                                                       |
| `shared`, `fixtures`       | `bun run --filter @spendid/shared test`, `bun run --filter @spendid/fixtures test`                                                              |
| `server`                   | `bun run --filter @spendid/server dev` (port 3000, reloads on change, reads `packages/server/.env`: copy `.env.example`), `bun run test:server` |
| `web`                      | `bun run --filter @spendid/web dev`, `bun run --filter @spendid/web build`, `bun run test:web`                                                  |
| `site`                     | `bun run site:dev`, `bun run site:build` (fails on a dead link)                                                                                 |
| `core_dart`, `client_dart` | in the package folder: `fvm dart test`, `fvm flutter analyze`, `fvm dart format --set-exit-if-changed .`                                        |
| `mobile`                   | in `packages/mobile`: `fvm flutter test`, `fvm flutter analyze`, `fvm dart format --set-exit-if-changed .`                                      |

The development server of `web` (port 5173) forwards `/v1` and `/auth` to the server on `http://localhost:3000`, or to the one named by `SPENDID_API_URL`, so the page and the API share one origin and the session cookie travels. The server accepts writes from that page only when `WEB_URLS` lists `http://localhost:5173`, as `packages/server/.env.example` does.

Each package with rules of its own has an `AGENTS.md` next to its `package.json` or `pubspec.yaml`.
