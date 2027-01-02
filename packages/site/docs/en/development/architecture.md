---
pageClass: architecture-page
---

# Architecture

This page describes what the repository holds today. Where the project is going is written in the
[design plan](https://github.com/spendid-app/spendid/tree/main/docs/dev/plan).

## Overview

spendid is one server and its clients. The server is the source of truth: a client sends what the user wants to do, the
server checks it, and records every write in a log numbered per group.

One process, and one container image, serves the API and the web app. It stores the data in PostgreSQL or SQLite and the
photos in a folder. It needs no third-party service: an SMTP server is optional, for the e-mails.

The web app is the only usable client. The Android app is a skeleton that shows its name.

## Packages

The repository is a monorepo: the TypeScript packages form a Bun workspace, the Dart packages a pub workspace.

| Package       | What it holds                                                                          |
| ------------- | -------------------------------------------------------------------------------------- |
| `shared`      | Constants, limits, error codes and types that the server and the clients share         |
| `core`        | Business rules without input or output: money, splits, balances and settlement plan    |
| `fixtures`    | Cases that the TypeScript and Dart implementations of the business rules must both fit |
| `server`      | The API, the storage, the background jobs, and the serving of the web app              |
| `client`      | TypeScript client of the API, generated from its OpenAPI document                      |
| `web`         | The web app                                                                            |
| `e2e`         | Journeys of the web app in a browser, against a running server                         |
| `site`        | This documentation site                                                                |
| `core_dart`   | Dart counterpart of `core`, not written yet: it only loads and checks the fixtures     |
| `client_dart` | Dart client of the API, generated from its OpenAPI document                            |
| `mobile`      | The Android app, a skeleton                                                            |

`core` depends on `shared` only. The server and the web app both use `core`, so that they compute the same shares and
balances.

## Server

The server runs on Bun, with Hono. A request goes down three layers: a route declares who may call it and what it
accepts, a service applies the business rules and opens the transaction, a repository runs the queries. The SQL that
differs between PostgreSQL and SQLite is kept apart, and the database migrates when the server starts.

The routes are described with zod schemas, which validate the requests and give the OpenAPI document. Both API clients
are generated from that document: see the [API reference](../api/reference).

- **Accounts**: e-mail address and password, with better-auth. A browser holds its session in a cookie.
- **Photos** are recognized by their content, then encoded again in WebP, without their metadata.
- **Payment methods** are encrypted in the database.
- **Live events**: `GET /events` tells a connected client that a group changed (Server-Sent Events). The streams are
  held in memory, so this works with one instance of the server.
- **Background jobs** wait in a table of the database. Every day, they purge old data, delete the files that nothing
  uses any more, the accounts whose deletion delay has passed and the groups left empty.

The API covers more than the web app shows: receipt photos and payment methods have no screen yet.
The exports of a group and of an account, and the import of a group, come in a later version.

## Data

A group has participants, categories and expenses. A participant needs no account: a membership links an account to a
group, and to one of its participants or to none.

An expense, or a reimbursement, has payers and shares, among participants. It is split evenly, by shares, by amounts or
by percentages. Amounts are integers in minor units, such as cents.

Every write of a group adds an entry to the log of that group, with the next number. That log is what the clients catch
up from, and what the activity of a group shows.

## Web app

The web app is a Vue single-page application that the server serves. It keeps a copy of each group it opens in the
browser (IndexedDB, through Dexie). The group screens read that copy only, and compute the balances and the settlement
plan themselves, with `core`.

A change is first written in a queue of the browser, the outbox, and shows at once, whether the server can be reached
or not. The application itself is not installable, and the server is needed to load it.

## Synchronization

A group is synchronized when it opens, when the window gets the focus back and after each change:

1. The changes that wait in the outbox are sent in batches. The server answers each one: `applied`, `conflict` when
   another member changed the same thing, or `rejected` when it breaks a rule. A change sent twice is applied once.
2. The copy then catches up: a full snapshot of the group when the browser has none, then the entries of the log after
   the last number it holds. It does so even when the server fails a whole batch, whose changes stay in the outbox.

A change that is refused or that conflicts is reported, and the version of the server is shown. The changes that wait in
any group are also sent when the application opens, when the network comes back and when the window shows again.
Signing out removes the copy, and asks first when changes would be lost with it.

The web app does not listen to the live events yet: the changes of another member appear at the next synchronization.

## Direct dependencies

The packages that the `package.json` and `pubspec.yaml` files of the repository name. Their exact versions are in those
files.

### Runtimes and databases

| Name       | What it does here                                                         | Links                                                     |
| ---------- | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| Bun        | Runs the server, the scripts and the tests, and installs the packages     | [Site](https://bun.sh)                                    |
| Node.js    | Runs the mutation tests of `core`                                         | [Site](https://nodejs.org)                                |
| PostgreSQL | Database of the server, the recommended one                               | [Site](https://www.postgresql.org)                        |
| SQLite     | Database of the server for a small instance, through the driver of Bun    | [Site](https://sqlite.org)                                |
| Flutter    | Framework of the Android app, with the Dart language of the Dart packages | [Flutter](https://flutter.dev) · [Dart](https://dart.dev) |

### Server

| Name                          | What it does here                                   | Links                                                                                                   |
| ----------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `hono`                        | HTTP framework                                      | [Site](https://hono.dev) · [npm](https://www.npmjs.com/package/hono)                                    |
| `@hono/bun`                   | Runs Hono on Bun                                    | [Site](https://hono.dev) · [npm](https://www.npmjs.com/package/@hono/bun)                               |
| `@hono/zod-openapi`           | Routes described by zod schemas, and OpenAPI        | [GitHub](https://github.com/honojs/middleware) · [npm](https://www.npmjs.com/package/@hono/zod-openapi) |
| `zod`                         | Validation of data, also in the web app and clients | [Site](https://zod.dev) · [npm](https://www.npmjs.com/package/zod)                                      |
| `better-auth`                 | Accounts and sessions                               | [Site](https://better-auth.com) · [npm](https://www.npmjs.com/package/better-auth)                      |
| `@better-auth/core`           | Internals of better-auth, to normalize IP addresses | [Site](https://better-auth.com) · [npm](https://www.npmjs.com/package/@better-auth/core)                |
| `kysely`                      | Typed SQL queries and migrations                    | [Site](https://kysely.dev) · [npm](https://www.npmjs.com/package/kysely)                                |
| `pg`                          | PostgreSQL driver                                   | [GitHub](https://github.com/brianc/node-postgres) · [npm](https://www.npmjs.com/package/pg)             |
| `sharp`                       | Encodes the uploaded photos again                   | [Site](https://sharp.pixelplumbing.com) · [npm](https://www.npmjs.com/package/sharp)                    |
| `nodemailer`                  | Sends the e-mails                                   | [Site](https://nodemailer.com) · [npm](https://www.npmjs.com/package/nodemailer)                        |
| `web-push`                    | Web Push, prepared: no notification is sent yet     | [GitHub](https://github.com/web-push-libs/web-push) · [npm](https://www.npmjs.com/package/web-push)     |
| `loglayer`                    | Logging interface                                   | [Site](https://loglayer.dev) · [npm](https://www.npmjs.com/package/loglayer)                            |
| `@logtape/logtape`            | Writes the logs                                     | [Site](https://logtape.org) · [npm](https://www.npmjs.com/package/@logtape/logtape)                     |
| `@logtape/redaction`          | Masks sensitive fields in the logs                  | [Site](https://logtape.org) · [npm](https://www.npmjs.com/package/@logtape/redaction)                   |
| `@loglayer/transport-logtape` | Connects loglayer to LogTape                        | [Site](https://loglayer.dev) · [npm](https://www.npmjs.com/package/@loglayer/transport-logtape)         |

### Web app

| Name                          | What it does here                          | Links                                                                                                                              |
| ----------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `vue`                         | Interface framework, also of this site     | [Site](https://vuejs.org) · [npm](https://www.npmjs.com/package/vue)                                                               |
| `vue-router`                  | Pages and addresses                        | [Site](https://router.vuejs.org) · [npm](https://www.npmjs.com/package/vue-router)                                                 |
| `vue-i18n`                    | Translations                               | [GitHub](https://github.com/intlify/vue-i18n) · [npm](https://www.npmjs.com/package/vue-i18n)                                      |
| `intl-messageformat`          | Reads the ICU messages of the translations | [Site](https://formatjs.github.io) · [npm](https://www.npmjs.com/package/intl-messageformat)                                       |
| `pinia`                       | State shared between screens               | [Site](https://pinia.vuejs.org) · [npm](https://www.npmjs.com/package/pinia)                                                       |
| `@pinia/colada`               | Requests to the server and their cache     | [Site](https://pinia-colada.esm.dev) · [npm](https://www.npmjs.com/package/@pinia/colada)                                          |
| `@nuxt/ui`                    | Interface components                       | [Site](https://ui.nuxt.com) · [npm](https://www.npmjs.com/package/@nuxt/ui)                                                        |
| `@internationalized/date`     | Days of the date field and its calendar    | [GitHub](https://github.com/adobe/react-spectrum) · [npm](https://www.npmjs.com/package/@internationalized/date)                   |
| `tailwindcss`                 | Styles                                     | [Site](https://tailwindcss.com) · [npm](https://www.npmjs.com/package/tailwindcss)                                                 |
| `@iconify/vue`                | Draws the icons                            | [Site](https://iconify.design) · [npm](https://www.npmjs.com/package/@iconify/vue)                                                 |
| `@iconify-json/tabler`        | Tabler icons                               | [Site](https://icon-sets.iconify.design/tabler/) · [npm](https://www.npmjs.com/package/@iconify-json/tabler)                       |
| `dexie`                       | Local copy and outbox, in IndexedDB        | [Site](https://dexie.org) · [npm](https://www.npmjs.com/package/dexie)                                                             |
| `uuid`                        | Identifiers created in the browser         | [GitHub](https://github.com/uuidjs/uuid) · [npm](https://www.npmjs.com/package/uuid)                                               |
| `@tanstack/vue-virtual`       | Draws only the visible rows of long lists  | [Site](https://tanstack.com/virtual) · [npm](https://www.npmjs.com/package/@tanstack/vue-virtual)                                  |
| `@vueuse/core`                | Utilities for Vue                          | [GitHub](https://github.com/vueuse/vueuse) · [npm](https://www.npmjs.com/package/@vueuse/core)                                     |
| `es-toolkit`                  | Utilities for JavaScript                   | [Site](https://es-toolkit.dev) · [npm](https://www.npmjs.com/package/es-toolkit)                                                   |
| `emojibase-data`              | Emojis of the emoji picker                 | [GitHub](https://github.com/milesj/emojibase) · [npm](https://www.npmjs.com/package/emojibase-data)                                |
| `country-flag-emoji-polyfill` | Flag emojis where the system has none      | [GitHub](https://github.com/talkjs/country-flag-emoji-polyfill) · [npm](https://www.npmjs.com/package/country-flag-emoji-polyfill) |
| `qrcode`                      | QR code of an invitation link              | [GitHub](https://github.com/soldair/node-qrcode) · [npm](https://www.npmjs.com/package/qrcode)                                     |

### API clients

| Name                  | What it does here                      | Links                                                                                  |
| --------------------- | -------------------------------------- | -------------------------------------------------------------------------------------- |
| `ofetch`              | HTTP requests of the TypeScript client | [GitHub](https://github.com/unjs/ofetch) · [npm](https://www.npmjs.com/package/ofetch) |
| `@hey-api/openapi-ts` | Generates the TypeScript client        | [Site](https://heyapi.dev) · [npm](https://www.npmjs.com/package/@hey-api/openapi-ts)  |
| `dio`                 | HTTP requests of the Dart client       | [pub.dev](https://pub.dev/packages/dio)                                                |
| `swagger_parser`      | Generates the Dart client              | [pub.dev](https://pub.dev/packages/swagger_parser)                                     |

### Build and code quality

| Name                                 | What it does here                                   | Links                                                                                                             |
| ------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `typescript`                         | Language and type check                             | [Site](https://www.typescriptlang.org) · [npm](https://www.npmjs.com/package/typescript)                          |
| `vite`                               | Builds the web app                                  | [Site](https://vite.dev) · [npm](https://www.npmjs.com/package/vite)                                              |
| `@vitejs/plugin-vue`                 | Vue files in Vite                                   | [GitHub](https://github.com/vitejs/vite-plugin-vue) · [npm](https://www.npmjs.com/package/@vitejs/plugin-vue)     |
| `vue-tsc`                            | Type check of the Vue files                         | [GitHub](https://github.com/vuejs/language-tools) · [npm](https://www.npmjs.com/package/vue-tsc)                  |
| `oxlint`                             | Lint                                                | [Site](https://oxc.rs/docs/guide/usage/linter) · [npm](https://www.npmjs.com/package/oxlint)                      |
| `oxlint-tsgolint`                    | Lint rules that need the types                      | [GitHub](https://github.com/oxc-project/tsgolint) · [npm](https://www.npmjs.com/package/oxlint-tsgolint)          |
| `oxfmt`                              | Formatting                                          | [Site](https://oxc.rs/docs/guide/usage/formatter) · [npm](https://www.npmjs.com/package/oxfmt)                    |
| `flutter_lints`                      | Lint rules of the Dart packages                     | [pub.dev](https://pub.dev/packages/flutter_lints)                                                                 |
| `knip`                               | Finds unused files, exports and dependencies        | [Site](https://knip.dev) · [npm](https://www.npmjs.com/package/knip)                                              |
| `marked`                             | Reads Markdown in the checks of the repository      | [Site](https://marked.js.org) · [npm](https://www.npmjs.com/package/marked)                                       |
| `@formatjs/icu-messageformat-parser` | Parses the messages in the checks of the repository | [Site](https://formatjs.github.io) · [npm](https://www.npmjs.com/package/@formatjs/icu-messageformat-parser)      |
| `github-slugger`                     | Computes the anchors of headings, to check links    | [GitHub](https://github.com/Flet/github-slugger) · [npm](https://www.npmjs.com/package/github-slugger)            |
| `@types/bun`                         | Types of Bun                                        | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/bun)    |
| `@types/node`                        | Types of Node.js                                    | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/node)   |
| `@types/pg`                          | Types of `pg`                                       | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/pg)     |
| `@types/qrcode`                      | Types of `qrcode`                                   | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/qrcode) |

### Tests

The server and `core` use the test runner of Bun.

| Name                           | What it does here                                           | Links                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `vitest`                       | Test runner of the web app                                  | [Site](https://vitest.dev) · [npm](https://www.npmjs.com/package/vitest)                                                     |
| `@vue/test-utils`              | Mounts Vue components in tests                              | [GitHub](https://github.com/vuejs/test-utils) · [npm](https://www.npmjs.com/package/@vue/test-utils)                         |
| `jsdom`                        | Browser environment of the web tests                        | [GitHub](https://github.com/jsdom/jsdom) · [npm](https://www.npmjs.com/package/jsdom)                                        |
| `fake-indexeddb`               | IndexedDB in memory                                         | [GitHub](https://github.com/dumbmatter/fakeIndexedDB) · [npm](https://www.npmjs.com/package/fake-indexeddb)                  |
| `msw`                          | Fake API of the web tests                                   | [Site](https://mswjs.io) · [npm](https://www.npmjs.com/package/msw)                                                          |
| `playwright`                   | Drives the browser of the journeys and of some server tests | [Site](https://playwright.dev) · [npm](https://www.npmjs.com/package/playwright)                                             |
| `@axe-core/playwright`         | Accessibility checks of the journeys                        | [GitHub](https://github.com/dequelabs/axe-core-npm) · [npm](https://www.npmjs.com/package/@axe-core/playwright)              |
| `fast-check`                   | Tests of properties with generated values                   | [Site](https://fast-check.dev) · [npm](https://www.npmjs.com/package/fast-check)                                             |
| `ajv`                          | Checks the fixtures against their JSON schemas              | [Site](https://ajv.js.org) · [npm](https://www.npmjs.com/package/ajv)                                                        |
| `@stryker-mutator/core`        | Mutation tests of `core`                                    | [Site](https://stryker-mutator.io) · [npm](https://www.npmjs.com/package/@stryker-mutator/core)                              |
| `@hughescr/stryker-bun-runner` | Runs the mutation tests with Bun                            | [GitHub](https://github.com/hughescr/stryker-bun-runner) · [npm](https://www.npmjs.com/package/@hughescr/stryker-bun-runner) |
| `test`                         | Test runner of the Dart packages                            | [pub.dev](https://pub.dev/packages/test)                                                                                     |

### Documentation site

| Name                    | What it does here | Links                                                                                                        |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `vitepress`             | Builds this site  | [Site](https://vitepress.dev) · [npm](https://www.npmjs.com/package/vitepress)                               |
| `@scalar/api-reference` | API explorer      | [GitHub](https://github.com/scalar/scalar) · [npm](https://www.npmjs.com/package/@scalar/api-reference)      |
| `@iconify-json/lucide`  | Lucide icons      | [Site](https://icon-sets.iconify.design/lucide/) · [npm](https://www.npmjs.com/package/@iconify-json/lucide) |

### Container images

| Name       | What it does here                       | Links                                           |
| ---------- | --------------------------------------- | ----------------------------------------------- |
| `oven/bun` | Base of the image of spendid            | [Docker Hub](https://hub.docker.com/r/oven/bun) |
| `postgres` | Database of the PostgreSQL Compose file | [Docker Hub](https://hub.docker.com/_/postgres) |
| `caddy`    | Test of the live events behind Caddy    | [Docker Hub](https://hub.docker.com/_/caddy)    |
| `nginx`    | Test of the live events behind nginx    | [Docker Hub](https://hub.docker.com/_/nginx)    |
| `traefik`  | Test of the live events behind Traefik  | [Docker Hub](https://hub.docker.com/_/traefik)  |

### GitHub Actions

| Name                      | What it does here        | Links                                                |
| ------------------------- | ------------------------ | ---------------------------------------------------- |
| `actions/checkout`        | Fetches the repository   | [GitHub](https://github.com/actions/checkout)        |
| `actions/cache`           | Keeps files between runs | [GitHub](https://github.com/actions/cache)           |
| `actions/upload-artifact` | Keeps the files of a run | [GitHub](https://github.com/actions/upload-artifact) |
| `actions/setup-node`      | Installs Node.js         | [GitHub](https://github.com/actions/setup-node)      |
| `oven-sh/setup-bun`       | Installs Bun             | [GitHub](https://github.com/oven-sh/setup-bun)       |
