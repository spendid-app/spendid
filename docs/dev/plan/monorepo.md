# Monorepo layout

A single repository, two tools: Bun for all the TypeScript (`packages/*`) and Dart pub workspaces for the Dart packages. The two meet through the OpenAPI and shared JSON test sets.

This is the target layout: a folder appears with the first task that needs it, so some are still missing from the repository.

```text
spendid/
├─ .claude/                 hooks, skills (check, i18n, ide, new-endpoint, review, tests)
├─ .github/workflows/       quality, apps, audit, docker, docs, mutation, currencies, sse-proxy, web-push; later release-android
├─ bruno/spendid/           request collection, kept up to date with the API
├─ docs/dev/                plan (the reference), ADRs (deviations from the plan), playbooks, glossary
├─ docker/                  Dockerfile, compose.yaml, compose.minimal.yaml, compose.test.yaml, minimal.env, complete.env, backup.sh, backup.*.yaml
├─ AGENTS.md                instructions for agents and humans; CLAUDE.md, GEMINI.md and the others point to it
├─ package.json             Bun workspaces, lint/format/typecheck/knip scripts
├─ pubspec.yaml             Dart workspace (core_dart, client_dart, mobile)
├─ knip.json, .oxlintrc.json, .oxfmtrc.json
└─ packages/
   ├─ server/               API, auth, sync, real time, jobs
   │  ├─ migrations/        0001_init.ts, then one file per schema change (Kysely)
   │  ├─ src/
   │  │  ├─ routes/         one file per resource: zod-openapi route definitions
   │  │  ├─ services/       business rules, one folder per domain: accounts, activity, events, expenses, groups, jobs, media, payment-methods, server, sync
   │  │  ├─ repositories/   Kysely, portable queries only
   │  │  ├─ db/             Kysely instance, migrator; dialect/ holds the only PostgreSQL and SQLite differences
   │  │  ├─ models/         zod schemas of requests, responses and stored values
   │  │  ├─ middlewares/    session, origin, CORS, membership, rate limits, body limits, client version, security headers
   │  │  ├─ auth/           better-auth configuration
   │  │  ├─ images/         type check by signature and re-encoding with sharp
   │  │  ├─ mail/           SMTP sending
   │  │  ├─ push/           Web Push sending; later UnifiedPush and FCM (via relay)
   │  │  ├─ storage/        media files on disk
   │  │  ├─ commands/       administration commands run with bun: health check, SQLite backup, password reset, re-encryption
   │  │  ├─ payment-methods/ encryption of the payment method values, which the models, repositories and services share
   │  │  ├─ locales/        texts of the e-mails
   │  │  ├─ utils/          vars.ts, errors.ts, openapi.ts, logger.ts: helpers with no business rule
   │  │  └─ dev/            OpenAPI export over a database that never connects
   │  └─ tests/             the same suite on PostgreSQL and SQLite: one folder per domain, helpers in support/, database code in db/
   ├─ web/                  Vue 3 + Nuxt UI, PWA
   │  └─ src/
   │     ├─ components/     groups, expenses, balance (balances and settlement plan), stats, members, settings, auth
   │     ├─ domain/         rules of each domain without a component: form schemas, computations, lists, queries of an address
   │     ├─ composables/    one folder per domain (auth, expenses, groups, home, shell): useLayout, useLocalGroup…
   │     ├─ lib/            logic shared by the domains: money, dates, decimal input, memoization, row slots, icons
   │     ├─ stores/         Pinia
   │     ├─ sync/           Dexie database, outbox, cursors, SSE
   │     ├─ __tests__/      one folder per domain, as composables/, plus emoji/ and lib/; helpers in support/
   │     ├─ router/, services/, locales/, assets/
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
   ├─ e2e/                  journeys of the web client in a browser (Playwright), against real servers and PostgreSQL
   │  ├─ journeys/          the journeys and the accessibility of every screen, at desktop and phone widths
   │  ├─ rules/             validation, limits, failures, roles, concurrent changes, at desktop width
   │  ├─ setup/             servers, databases and mail server of a run
   │  └─ support/           API calls, screens, texts
   ├─ client/               generated TypeScript client (openapi.json + src/)
   ├─ client_dart/          Dart client generated from the same openapi.json
   ├─ core_dart/            the same algorithms as core, in Dart, tested on fixtures/
   ├─ mobile/               Flutter application
   │  ├─ lib/
   │  │  ├─ core/           network, database (Drift), sync, auth, push, l10n
   │  │  ├─ features/       auth, groups, expenses, balance, stats, join, settings
   │  │  └─ widgets/
   │  ├─ android/           google and foss variants
   │  └─ test/, integration_test/
   ├─ push-relay/           small optional Hono service that holds the FCM key (late phase)
   └─ site/                 VitePress: home, documentation, installation, references
      └─ docs/{en,fr}/
```

**Dependency rules**

- `shared` depends on nothing from the server, the web or `core`. `server` and `web` depend on `shared` and `client`; for `server` it is a development dependency, used by the contract tests, even though `client` is generated from the server's own `openapi.json`. `core` depends only on `shared`, for its limits and split methods: a limit is declared once. `core_dart` cannot import TypeScript and reads the same values from `fixtures/bounds.json`, which a test of `shared` keeps equal to the constants.
- Any API change regenerates `client` and `client_dart`; CI fails if either is out of date.
- `fixtures` is a development dependency of `core` and `server`: their tests read the shared cases through its typed readers rather than declaring the types again.
- `e2e` imports no code of `server` or `web`: it starts the server as a process and opens the built web client. It reads the source texts of `web` (`en-US.json`), and prepares its data with the schemas of `client` and the constants of `shared`.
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
  client --> e2e
  shared --> e2e
  server -.->|"process"| e2e
  web -.->|"build, texts"| e2e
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
