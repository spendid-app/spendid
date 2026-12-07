# Technical stack

Exact versions are frozen when the repository is initialized, on the latest stable releases. Choices marked "spike" or "to test" are validated in phase 0.

Overview (dashed arrows are optional or asynchronous):

<!-- #region architecture-overview -->

```mermaid
flowchart LR
  subgraph Clients
    W["Web PWA<br/>Vue, Dexie"]
    M["Mobile Flutter<br/>Drift"]
  end
  subgraph Server["Bun + Hono server"]
    API["API /v1 + OpenAPI"]
    AUTH["better-auth"]
    SSE["SSE stream"]
    JOBS["Job queue"]
  end
  DB[("PostgreSQL or SQLite")]
  FS[("Media on disk")]
  RELAY["FCM relay<br/>optional"]
  SMTP["SMTP<br/>optional"]
  W -->|"mutations, changes, snapshot"| API
  M -->|"mutations, changes, snapshot"| API
  SSE -.->|"group changed"| W
  SSE -.->|"group changed"| M
  API --> DB
  API --> FS
  AUTH --> DB
  JOBS --> DB
  JOBS -.->|"Web Push"| W
  JOBS -.->|"UnifiedPush"| M
  JOBS -.-> RELAY
  RELAY -.->|"FCM"| M
  JOBS -.-> SMTP
```

<!-- #endregion architecture-overview -->

### Common to the monorepo

| Layer               | Choice                                                                                | Note                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Runtime and manager | Bun (workspaces `packages/*`)                                                         |                                                                                                                                 |
| Language            | Strict TypeScript                                                                     | the web client type-checks its `.vue` files with TypeScript 6 ([ADR 0007](../decisions/0007-typescript-6-for-vue-typecheck.md)) |
| Lint, format        | oxlint, oxfmt                                                                         |                                                                                                                                 |
| Dead code           | knip                                                                                  |                                                                                                                                 |
| Client generation   | hey-api (TypeScript) + swagger_parser (Dart)                                          | [ADR 0016](../decisions/0016-swagger-parser-for-the-dart-client.md): dio client, sealed union of mutations                      |
| Dart workspace      | pub workspaces (Dart 3.6+)                                                            | for `core_dart`, `client_dart` and `mobile`                                                                                     |
| CI                  | GitHub Actions: lint, format, typecheck, knip, client up to date, tests, Docker build | + Flutter (analysis, tests, APK)                                                                                                |
| Dependency updates  | Dependabot                                                                            |                                                                                                                                 |

### Server

| Layer             | Choice                                                       | Note                                                                                                       |
| ----------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Framework         | Hono + `@hono/zod-openapi` (zod v4)                          | routes → services → repositories                                                                           |
| Database          | PostgreSQL 19 (`pg`) and SQLite (`bun:sqlite`), Kysely       |                                                                                                            |
| Migrations        | Kysely Migrator with checksum                                |                                                                                                            |
| Authentication    | better-auth, `bearer` plugin for the app                     | cookie for the web, token for Flutter; its user table is the only one, extended through `additionalFields` |
| Real time         | SSE via Hono's `streamSSE`, one stream per user              | replaces WebSocket/Hocuspocus; unbuffered proxy setting to document                                        |
| Background jobs   | Job queue in the database (`jobs` table)                     | e-mails, Web Push, cleanup; no Redis                                                                       |
| E-mail            | nodemailer, SMTP configured by the admin, optional           |                                                                                                            |
| Web Push          | `web-push` (VAPID), keys generated on first start            | validated under Bun, fallback described ([ADR 0020](../decisions/0020-web-push-under-bun.md))              |
| Attachments       | local volume, type check by signature, thumbnails with sharp | S3-compatible later                                                                                        |
| API documentation | Scalar at `/v1/reference`                                    | shown on the site for now, not served ([ADR 0037](../decisions/0037-scalar-api-reference-on-the-site.md))  |
| Logs              | LogLayer + LogTape, redaction                                |                                                                                                            |
| Tests             | `bun test`, test Postgres (port 5433)                        |                                                                                                            |

### Web (PWA)

| Layer           | Choice                                                                                   | Note                           |
| --------------- | ---------------------------------------------------------------------------------------- | ------------------------------ |
| Framework       | Vue 3 (composition), Vite                                                                |                                |
| UI, CSS         | Nuxt UI, Tailwind CSS 4, Tabler icons                                                    |                                |
| Routing, i18n   | vue-router, vue-i18n (ICU), en-US then fr-FR                                             |                                |
| State           | Pinia + Pinia Colada                                                                     |                                |
| HTTP            | ofetch + generated client                                                                |                                |
| Offline storage | IndexedDB via Dexie: local copy, outbox, sync cursors                                    |                                |
| PWA             | vite-plugin-pwa (Workbox): app cache, Web Push                                           |                                |
| Charts          | vue-chartjs (Chart.js)                                                                   | stats by category and by month |
| QR code         | `qrcode` for the invitation                                                              |                                |
| Tests           | Vitest, Vue Test Utils, msw, fake-indexeddb, jsdom; Playwright for 3 end-to-end journeys |                                |

### Mobile (Flutter, Android)

| Layer                     | Choice                                                                                                   | Note                                                              |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Framework                 | Flutter stable, Dart                                                                                     |                                                                   |
| State                     | Riverpod with generator                                                                                  |                                                                   |
| Navigation                | go\_router                                                                                               |                                                                   |
| Local database and outbox | Drift (SQLite)                                                                                           |                                                                   |
| HTTP                      | dio + client generated from the OpenAPI                                                                  |                                                                   |
| Session token             | flutter\_secure\_storage                                                                                 |                                                                   |
| SSE                       | HTTP stream with reconnection                                                                            |                                                                   |
| Background sync           | workmanager + connectivity\_plus                                                                         |                                                                   |
| i18n                      | slang                                                                                                    |                                                                   |
| Charts, colors            | fl\_chart, dynamic\_color                                                                                |                                                                   |
| Photos                    | image\_picker, compression before upload                                                                 |                                                                   |
| Notifications             | flutter\_local\_notifications; `unifiedpush` (all variants); firebase\_messaging (`google` variant only) |                                                                   |
| Android variants          | `google` and `foss`                                                                                      | F-Droid rejects Google libraries                                  |
| Lint, tests               | flutter\_lints (strict), flutter\_test, mocktail, golden tests                                           | [ADR 0008](../decisions/0008-flutter-lints-and-no-ios-project.md) |

### Site and documentation

| Layer                | Choice                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Showcase site + docs | VitePress, a single site, custom home pages, local search, en/fr, Mermaid diagrams (vitepress-mermaid-renderer, [ADR 0024](../decisions/0024-vitepress-site-and-mermaid-renderer.md)) |
| API reference        | Scalar on a page of the site, from the exported OpenAPI document ([ADR 0037](../decisions/0037-scalar-api-reference-on-the-site.md))                                                  |
