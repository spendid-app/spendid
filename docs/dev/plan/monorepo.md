# Monorepo layout

A single repository, two tools: Bun for all the TypeScript (`packages/*`) and Dart pub workspaces for the Dart packages. The two meet through the OpenAPI and shared JSON test sets.

This is the target layout: a folder appears with the first task that needs it, so some are still missing from the repository.

```text
spendid/
├─ .claude/                 hooks, skills (check, review, i18n, new-endpoint, tests)
├─ .github/workflows/       quality, apps, docs, currencies; later tests, build, release-android
├─ bruno/spendid/           request collection, kept up to date with the API
├─ docs/dev/               plan (the reference), architecture, ADRs, playbooks, glossary
├─ docker/                  Dockerfile, compose.yaml, compose.minimal.yaml, compose.test.yaml, minimal.env, complete.env
├─ AGENTS.md                instructions for agents and humans; CLAUDE.md, GEMINI.md and the others point to it
├─ package.json             Bun workspaces, lint/format/typecheck/knip scripts
├─ pubspec.yaml             Dart workspace (core_dart, client_dart, mobile)
├─ knip.json, .oxlintrc.json, .oxfmtrc.json
└─ packages/
   ├─ server/               API, auth, sync, real time, jobs
   │  ├─ migrations/        0001_init.ts, 0002_….ts (Kysely)
   │  ├─ src/
   │  │  ├─ routes/         groups, expenses, balances, sync, invitations, attachments, push, admin…
   │  │  ├─ services/       one per domain (groups, expenses, sync, settlement, push, mail…)
   │  │  ├─ repositories/   Kysely, portable queries only
   │  │  ├─ db/             Kysely instance; dialect/ holds the few PostgreSQL and SQLite differences (ADR 0009)
   │  │  ├─ models/         zod schemas
   │  │  ├─ middlewares/    authentication, group-member, require-group-role, route-logger
   │  │  ├─ realtime/       per-user SSE stream (multiplexes their groups)
   │  │  ├─ jobs/           database-backed queue: notifications, purge of tombstones and applied mutations, empty groups, deleted accounts
   │  │  ├─ push/           webpush, unifiedpush, fcm (via relay) providers
   │  │  ├─ storage/        attachments on disk
   │  │  ├─ utils/          vars.ts, errors.ts, openapi.ts, logger.ts
   │  │  └─ dev/            seed, export-openapi
   │  └─ tests/
   ├─ web/                  Vue 3 + Nuxt UI, PWA
   │  └─ src/
   │     ├─ components/     groups, expenses, balances, settle, stats, members, settings, auth
   │     ├─ composables/    useOnline, useSync, useCurrencyFormat…
   │     ├─ stores/         Pinia
   │     ├─ sync/           Dexie database, outbox, cursors, SSE
   │     ├─ router/, services/, locales/, assets/, __tests__/
   ├─ core/                 pure TypeScript, no third-party dependency, imported by the server and the web
   │  └─ src/
   │     ├─ money/          ISO 4217 currencies, exponents, formatting, rounding
   │     ├─ splits/         share computation (even, shares, amounts, percentages)
   │     └─ settlement/     balances and settlement plan
   ├─ shared/               constants and types shared by the server and the web
   │  └─ src/
   │     ├─ constants/      default limits (adjustable through `LIMIT_*`), field lengths, weight caps…
   │     ├─ errors/         business error codes
   │     └─ types/          types shared by the server and the web
   ├─ fixtures/             JSON test sets shared by TS and Dart (splits, balances, sync)
   ├─ client/               generated TypeScript client (openapi.json + src/)
   ├─ client_dart/          Dart client generated from the same openapi.json
   ├─ core_dart/            the same algorithms as core, in Dart, tested on fixtures/
   ├─ mobile/               Flutter application
   │  ├─ lib/
   │  │  ├─ core/           network, database (Drift), sync, auth, push, l10n
   │  │  ├─ features/       auth, groups, expenses, balances, settle, stats, join, settings
   │  │  └─ widgets/
   │  ├─ android/           google and foss variants
   │  └─ test/, integration_test/
   ├─ push-relay/           small optional Hono service that holds the FCM key (late phase)
   └─ site/                 VitePress: home, documentation, installation, references
      └─ docs/{en,fr}/
```

**Dependency rules**

- `shared` depends on nothing from the server, the web or `core`. `server` and `web` depend on `shared` and `client`; for `server` it is a development dependency, used by the contract tests, even though `client` is generated from the server's own `openapi.json`. `core` depends only on `shared`, for its limits and split methods (ADR 0011).
- Any API change regenerates `client` and `client_dart`; CI fails if either is out of date.
- `fixtures` is a development dependency of `core` and `server`: their tests read the shared cases through its typed readers rather than declaring the types again.
- `core` and `core_dart` are two intentional implementations (the mobile app computes offline, for display); they only agree through `fixtures/`: a case added there is tested on both sides. The server remains the source of truth for stored values.
- `push-relay` is deployed separately from the main image; the `spendid` image does not depend on it.

Dependencies between packages (dashed arrows are produced or shared files, not imports):

<!-- #region package-dependencies -->

```mermaid
flowchart TD
  shared --> core
  shared --> server
  shared --> web
  core --> server
  core --> web
  client --> web
  client --> server
  core_dart --> mobile
  client_dart --> mobile
  server -.->|"openapi.json"| client
  server -.->|"openapi.json"| client_dart
  fixtures -.->|"shared cases"| core
  fixtures -.->|"shared cases"| core_dart
  site["site (VitePress)"]
  relay["push-relay (deployed separately)"]
```

<!-- #endregion package-dependencies -->
