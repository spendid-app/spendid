# Technical stack

Exact versions are frozen when the repository is initialized, on the latest stable releases. Choices marked "spike" or "to test" are validated in the Foundations phase.

Overview (dashed arrows are optional or asynchronous):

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

### Common to the monorepo

| Layer               | Choice                                                                                                                            | Note                                                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime and manager | Bun (workspaces `packages/*`)                                                                                                     |                                                                                                                                                                                                     |
| Language            | Strict TypeScript 7                                                                                                               | `web` and `client` declare TypeScript 6 for themselves: `vue-tsc` and hey-api need the JavaScript API of the compiler, which TypeScript 7 no longer ships. To drop once both work with TypeScript 7 |
| Lint, format        | oxlint with type-aware rules (`oxlint-tsgolint`), oxfmt                                                                           | a floating or misused promise fails the lint: a forgotten `await` runs a query outside its transaction                                                                                              |
| Dead code           | knip                                                                                                                              |                                                                                                                                                                                                     |
| Client generation   | hey-api (TypeScript) + swagger_parser (Dart), from `openapi.json` exported without a database                                     | see below                                                                                                                                                                                           |
| Dart workspace      | pub workspaces (Dart 3.6+)                                                                                                        | for `core_dart`, `client_dart` and `mobile`                                                                                                                                                         |
| CI                  | GitHub Actions: lint, format, typecheck, knip, client up to date, tests, mutation tests of `core`, dependency audit, Docker build | + Flutter (analysis, tests, APK)                                                                                                                                                                    |
| Dependency updates  | Dependabot, weekly, minor and patch grouped per ecosystem, 7-day cooldown                                                         | Bun, pub, GitHub Actions and the images of `docker/`                                                                                                                                                |

Generated clients:

- **TypeScript** (`packages/client`): hey-api with the `ofetch` client, the TypeScript types, zod schemas, an SDK that validates each request and response with them, and Pinia Colada query and mutation options over that SDK. `@spendid/client/schemas` exports the schemas alone, which is all the server imports (for its contract tests).
- **Dart** (`packages/client_dart`): swagger_parser with a `dio` client, plain serializers and presence records. The union of mutations is a `sealed class` whose `switch` the compiler checks for exhaustiveness, and an explicit `null` differs from an absent field, which partial updates need; openapi-generator's `dart-dio` has neither. Fallback if swagger_parser breaks: pin the last working version, then write the failing union by hand, then the whole client on `dio` with the same models.
- Every route declares an `operationId` and one tag, which name the functions and the Dart classes. Both clients read responses openly (see [operations](operations.md#updates-and-compatibility)).

### Server

| Layer             | Choice                                                                       | Note                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Framework         | Hono + `@hono/zod-openapi` (zod v4)                                          | routes → services → repositories                                                                                      |
| Database          | PostgreSQL 19 (`pg`) and SQLite (`bun:sqlite`), Kysely                       | Kysely's built-in SQLite dialect runs on `bun:sqlite`                                                                 |
| Migrations        | Kysely Migrator with checksum                                                |                                                                                                                       |
| Authentication    | better-auth, `bearer` plugin for the app                                     | cookie for the web, token for Flutter; its user table is the only one, extended through `additionalFields`            |
| Real time         | SSE via Hono's `streamSSE`, one stream per user                              | replaces WebSocket/Hocuspocus; proxy settings in [operations](operations.md#deployment)                               |
| Background jobs   | Job queue in the database (`jobs` table)                                     | e-mails, Web Push, cleanup; no Redis                                                                                  |
| E-mail            | nodemailer, SMTP configured by the admin, optional                           | plain-text e-mails in the language of the account                                                                     |
| Web Push          | `web-push` (VAPID), keys generated on first start                            | works under Bun; fallback: a sender on WebCrypto alone (RFC 8291 and 8292, about 100 lines) behind the same functions |
| Attachments       | local volume, type check by signature, re-encoding and thumbnails with sharp | S3-compatible later                                                                                                   |
| API documentation | Scalar, on a page of the site                                                | the server does not serve it: the document is the same on every instance                                              |
| Logs              | LogLayer over LogTape, field redaction by `@logtape/redaction`               |                                                                                                                       |
| Tests             | `bun test`, test Postgres (port 5433)                                        |                                                                                                                       |

### Web (PWA)

| Layer           | Choice                                                                                   | Note                                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework       | Vue 3 (composition), Vite                                                                |                                                                                                                                                                  |
| UI, CSS         | Nuxt UI, Tailwind CSS 4, Tabler icons                                                    |                                                                                                                                                                  |
| Routing, i18n   | vue-router, vue-i18n (ICU), en-US then fr-FR                                             |                                                                                                                                                                  |
| State           | Pinia + Pinia Colada                                                                     | reads and writes through the generated query and mutation options                                                                                                |
| HTTP            | ofetch + generated client                                                                | no automatic retry, so that an unreachable server is reported at once; `exactOptionalPropertyTypes` is off in `web`, as the generated runtime does not follow it |
| Browser state   | VueUse                                                                                   | window width, browser languages, choices kept in `localStorage`; the color mode shares Nuxt UI's storage key, and the two packages move to a new major together  |
| Offline storage | IndexedDB via Dexie: local copy, outbox, sync cursors                                    |                                                                                                                                                                  |
| PWA             | vite-plugin-pwa (Workbox): app cache, Web Push                                           |                                                                                                                                                                  |
| Charts          | vue-chartjs (Chart.js)                                                                   | stats by category and by month                                                                                                                                   |
| QR code         | `qrcode` for the invitation                                                              |                                                                                                                                                                  |
| Tests           | Vitest, Vue Test Utils, msw, fake-indexeddb, jsdom; Playwright for 3 end-to-end journeys | msw intercepts the `fetch` under the real generated client                                                                                                       |

### Mobile (Flutter, Android)

| Layer                     | Choice                                                                                                   | Note                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Framework                 | Flutter stable, Dart                                                                                     |                                                             |
| State                     | Riverpod with generator                                                                                  |                                                             |
| Navigation                | go\_router                                                                                               |                                                             |
| Local database and outbox | Drift (SQLite)                                                                                           |                                                             |
| HTTP                      | dio + client generated from the OpenAPI                                                                  |                                                             |
| Session token             | flutter\_secure\_storage                                                                                 |                                                             |
| SSE                       | HTTP stream with reconnection                                                                            |                                                             |
| Background sync           | workmanager + connectivity\_plus                                                                         |                                                             |
| i18n                      | slang                                                                                                    |                                                             |
| Charts, colors            | fl\_chart, dynamic\_color                                                                                |                                                             |
| Photos                    | image\_picker, compression before upload                                                                 |                                                             |
| Notifications             | flutter\_local\_notifications; `unifiedpush` (all variants); firebase\_messaging (`google` variant only) |                                                             |
| Android variants          | `google` and `foss`                                                                                      | F-Droid rejects Google libraries                            |
| Lint, tests               | flutter\_lints, made strict by the root `analysis_options.yaml`; flutter\_test, mocktail, golden tests   | the official rule set, with the project's strictness on top |

### Site and documentation

| Layer                | Choice                                                                                                                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Showcase site + docs | VitePress 2, a single site, custom home pages, local search, en/fr, Lucide icons inlined at build time                                                                                                                                              |
| Hosting              | Cloudflare Workers static assets, built by Cloudflare from the branch `published-docs` ([operations](operations.md#documentation-site))                                                                                                             |
| Diagrams             | Mermaid blocks rendered in the browser by vitepress-mermaid-renderer (zoom, pan, full screen, export), loaded on demand. Fallback if it stops following VitePress: a Markdown fence rule and a component that calls Mermaid, with the same Markdown |
| API reference        | Scalar on an explorer page of the site, from the exported OpenAPI document; nothing on it calls a third-party service                                                                                                                               |
