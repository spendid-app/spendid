# 0049. The exported document and the migrations are the contract

- Status: accepted
- Date: 2026-12-08
- Issue: #262

## Context

The [plan](../plan/README.md) holds two hand-written copies of what the code defines: `openapi.yaml`, an API sketch written before the routes, and `schema.sql`, a reference schema from which migration 0001 was derived. The rule was that the contract is written first: a route that the sketch lacked, or that had to differ from it, went through an ADR that updated the sketch in the same change.

Since phase 1 the server exports its own document, `packages/client/openapi.json`, from which the clients are generated ([ADR 0034](0034-hey-api-generates-the-typescript-client.md)) and which the site publishes; tests fail while it is stale or while a route does not answer what it declares. The sketch repeats almost all of its routes. Nothing compares `schema.sql` with the migrations, so the two can drift without a test noticing.

Rejected options:

- Keeping the sketch for routes that are not written yet: a planned route is described by [data-api](../plan/data-api.md#routes) and its issue, and a second format for it has to be rewritten as zod schemas anyway.
- A test that compares `schema.sql` with the migrated database: it would hold in place a copy that nobody needs to read.

## Decision

- The API contract is the document that the server exports from its routes, `packages/client/openapi.json`. The database schema is the migrations, `packages/server/migrations/`.
- `docs/dev/plan/openapi.yaml` and `docs/dev/plan/schema.sql` are deleted, and the rule that the contract is written first is dropped.
- The plan keeps what neither file says: the data model, the usage and rules of each route, the portability rules and the way the API evolves ([data-api](../plan/data-api.md)). A route or a schema change that deviates from the plan still goes through an ADR, which updates the plan.
- This replaces the sentence of [ADR 0004](0004-two-databases-kysely.md) that makes `schema.sql` the reference schema, and that of [ADR 0034](0034-hey-api-generates-the-typescript-client.md) that keeps the sketch as the design document. Other earlier ADRs that name either file record what was true on their date.

## Consequences

- A route is written once, as zod schemas and `createRoute`, and reviewed in the diff of the exported document and the generated clients.
- The shape of the API is no longer fixed before the code: a design problem shows in the review of the pull request rather than in a prior change of the sketch.
- No single file shows the whole schema: it is read from the migrations, in order.
- The files and the tests that read them are removed by #263 to #266. Until then they are not a reference, and are edited only as far as a test that still compares with them requires.
