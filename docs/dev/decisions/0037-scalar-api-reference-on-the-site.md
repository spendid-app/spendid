# 0037. Scalar shows the API reference on a page of the site

- Status: accepted
- Date: 2026-12-03
- Issue: #192

## Context

The plan has the server serve the API reference with Scalar at `/v1/reference`, linked from the documentation (`docs/dev/plan/stack.md`). The site's API reference page only describes the basics and authentication: it lists no route.

Serving Scalar from the server would make every instance ship and expose a large page for a document that is the same everywhere, and the reader of the documentation would need a running instance to see it. The site already holds the exported document, `packages/client/openapi.json`, which a test keeps equal to what the routes produce.

The document was also hard to read once rendered: 5 of the 38 operations had a tag, so there were no categories, and many summaries were whole paragraphs.

Options rejected:

- Generating Markdown pages from the document at build time: a second renderer to write and maintain, for what Scalar already does.
- Loading Scalar from a CDN: the site calls no third party.
- Redoc or Swagger UI: Scalar is the tool the plan names, and its Vue component fits a VitePress site.

## Decision

- The site has an explorer page, `/api/explorer`, that shows the exported document with the Vue component of `@scalar/api-reference`. The API reference page opens it with a button, and pages link to an operation (`explorer#tag/<tag>/<METHOD><path>`) or a schema (`explorer#models/<name>`).
- Scalar is loaded by that page only, its style included: the other pages load neither.
- Nothing on the page reaches a service: telemetry, the AI agent, MCP, the developer tools, the default fonts, the test request button and the client button are off. Checked in a browser on the built site: every request goes to the site's own origin.
- The server does not serve `/v1/reference` for now. It may later, from the same document.
- Every operation has one tag from a central list, `API_TAGS` in `packages/server/src/utils/openapi.ts`, with a description; its summary is a short title and the longer text is its `description`. A test of the server checks both.

### Dependencies

| Package                 | Version | Kind                       | License |
| ----------------------- | ------- | -------------------------- | ------- |
| `@scalar/api-reference` | 1.85.0  | dev dependency of the site | MIT     |

Version 1.85.0 is the latest one older than the 7-day cooldown that Dependabot applies to updates.

It brings 190 packages into `bun.lock`: 176 under MIT (the 28 `@scalar/*` packages among them), 9 under Apache-2.0 (the Vercel AI SDK, `ai` and `@ai-sdk/*`, pulled by the agent chat that the page disables, `@vercel/oidc`, `@workflow/serde`, `cva`, `swrv`), 2 under ISC (`flatted`, `proto-parser`), `js-base64` under BSD-3-Clause, `json-schema` under AFL-2.1 or BSD-3-Clause, and `type-fest` under MIT or CC0-1.0. All are compatible with AGPL-3.0-or-later (BSD-3-Clause is taken for `json-schema`).

## Consequences

- The reference of the routes is always that of the exported document, and needs no running instance to read.
- The built site grows by about 4.7 MB (about 1.4 MB compressed), all of it in chunks that only the explorer page loads.
- A link to an operation depends on Scalar's fragment format and on the tag of the operation; a test of the site checks that each link names an operation or a schema of the document.
- An upgrade of Scalar may add a feature that calls a service: check the network requests of the explorer page on each upgrade.
- Tags name the clients generated per category: the Dart client has one class per tag instead of one for the whole API.
