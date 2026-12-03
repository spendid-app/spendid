# spendid

Free, open source and self-hostable app to share expenses in a group: who paid what, who owes whom, and how to settle up.

> **Status: early development.** The design is written and the foundations of the repository are in place, but spendid is
> not usable yet. Nothing here is a release.

## What it is

spendid follows the workflow of apps like Tricount: you create a group, add expenses, see the balances and settle up.

- **Free and open source**, under the [AGPL-3.0-or-later](LICENSE).
- **Self-hostable**: one server, with PostgreSQL or SQLite.
- **No advertising, no analytics, no tracking**, and no mandatory third-party service.
- **The server is the source of truth.** Clients send what the user entered; the server computes and stores the result.

## Planned features

- Groups with participants, including people without an account who can claim their name later.
- Expenses with several payers, split equally, by shares, by amounts or by percentages.
- Balances and a settlement plan, and reimbursements recorded as expenses.
- One currency per group, amounts stored as integers in minor units.
- Writing offline, with an outbox and synchronization when the network returns.
- Activity feed, optional e-mail, Web Push, then UnifiedPush and FCM through an optional relay.
- Receipt photos, CSV and JSON exports.
- A web app (installable as a PWA) and an Android app.

The full list of decisions, and what is left out, is in the [design plan](docs/dev/plan/README.md).

## Repository

A monorepo: Bun workspaces for TypeScript and pub workspaces for Dart.

| Package                                    | Content                                                      |
| ------------------------------------------ | ------------------------------------------------------------ |
| [`packages/server`](packages/server)       | API server (Bun, Hono)                                       |
| [`packages/web`](packages/web)             | web client (Vue 3, Nuxt UI)                                  |
| [`packages/mobile`](packages/mobile)       | Android client (Flutter)                                     |
| [`packages/core`](packages/core)           | money and expense split algorithms, shared by server and web |
| [`packages/core_dart`](packages/core_dart) | Dart twin of `core` for the mobile app (still a stub)        |
| [`packages/shared`](packages/shared)       | constants and types shared by server and web                 |
| [`packages/fixtures`](packages/fixtures)   | JSON test cases that `core` and `core_dart` must both pass   |

## Development

You need [Bun](https://bun.sh) (the version is in `packageManager` in [`package.json`](package.json)) and, for the
mobile app, [fvm](https://fvm.app) (the Flutter version is pinned in [`.fvmrc`](.fvmrc)).

```sh
bun install
bun run check        # lint, format, typecheck, unused code, agent files, Dart doc comments, ADRs
bun run db:test:up   # test PostgreSQL (Docker), needed by the server tests
bun run test         # tests of every package
```

`bun run mutation` (mutation tests of `core`) does not run on native Windows: use WSL, Linux or macOS.

`bun run check` is the same gate locally and in CI. The other commands, the Dart workflow and the conventions are
described in [AGENTS.md](AGENTS.md); the step-by-step procedure is in the [check playbook](docs/dev/playbooks/check.md).

## Running with Docker

The minimal Compose file starts the server alone, with its data in SQLite on a Docker volume. It reads its three
required variables from `docker/minimal.env`: set `SECRET_KEY` there first (`openssl rand -base64 48`). The
[installation page](packages/site/docs/en/self-hosting/installation.md) also covers `docker/compose.yaml`, with PostgreSQL.

```sh
docker compose --file docker/compose.minimal.yaml up --detach --wait
curl http://localhost:3000/health
```

Until the first release is published, build the image under the name the Compose file expects:

```sh
docker build --file docker/Dockerfile --tag ghcr.io/spendid-app/spendid:0.1.0 .
```

The image is `ghcr.io/spendid-app/spendid`, built from [`docker/Dockerfile`](docker/Dockerfile) for amd64 and arm64. Its `-distroless` variant (`SPENDID_TAG=0.1.0-distroless`) is smaller, with no shell.

## Documentation

- [Design plan](docs/dev/plan/README.md): vision, stack, data model, synchronization protocol, security, roadmap.
- [Architecture decision records](docs/dev/decisions): why each important choice was made.
- [Glossary](docs/dev/glossary.md): the fixed vocabulary of the project.

## Contributing

Every change starts from a GitHub issue. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and follow the
[code of conduct](CODE_OF_CONDUCT.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

spendid is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

SPDX identifier: `AGPL-3.0-or-later`.
