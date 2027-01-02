# Playbook: add an API route

Follow it for every route of the versioned API (`/v1`) of `packages/server`. The layering and transaction rules it applies are in `packages/server/AGENTS.md` (section "Layering and transactions"); commands run from the repository root.

A write to a group's data (expense, reimbursement, participant, category, group settings) is not a route: it is a mutation type of `POST /groups/{groupId}/mutations`, applied by the batch of the synchronization protocol (`docs/dev/plan/synchronization.md`). This playbook covers the other routes: accounts, invitations, media, push subscriptions, payment methods.

## Steps

1. Read the issue, then the route in `docs/dev/plan/data-api.md` ("Routes"), its business rules in `docs/dev/plan/functional.md` and its access rules in `docs/dev/plan/security.md`. A route that is missing from the plan or must differ from it goes through an ADR that updates the plan in the same change. The API contract is the document exported from the routes (`packages/client/openapi.json`): it is not written beforehand, but comes out of the schemas and the route written below.

2. List the errors the route can answer. Each one is a code of `ERROR_CODES` (`packages/shared/src/errors/codes.ts`) with the status declared for it: `invalid_request` (400) for an invalid input, `unauthenticated` (401), `forbidden` (403) for an owner-only action, `not_found` (404) for a resource the caller may not see, `group_deleted` (410), `participant_taken`, `already_member` or `ownership_transfer_required` (409), `payload_too_large` (413), `rate_limited` (429). `defineRoute` adds the 401, 403, 404, 410, 412, 413, 426 and 429 that the policy of step 6 implies (the server refuses any body over 1 MiB, and a route that needs more gets a rule in `packages/server/src/body-limits.ts`), so the route declares only the other errors and those whose description differs. A new business rule gets a new code: add it to `ERROR_CODES` with its status, from which the `ErrorCode` schema of the exported document is built.

3. Write the zod schemas in `packages/server/src/models/<resource>.ts`: path parameters, query, request body and response body, in camelCase, each named with `.openapi("<Name>")`, its name in the exported document and the generated clients, with its type exported through `z.infer`. Limits and lengths come from the constants of `@spendid/shared`, never from a literal. Every object of a request body is a `z.strictObject()`, which `packages/server/tests/http/request-bodies.test.ts` checks, so a schema that a response holds too gets a request version of its own (`PayerInput` for `Payer`); a field added after the first release is optional and its absence changes nothing (`docs/dev/plan/synchronization.md`, "Evolution of the protocol"). Every list of a request body has a `.max()`, right after `z.array()` or its `.min()`, so that a longer one is refused before its elements are validated; it gets its row in `packages/server/tests/http/request-lists.test.ts`. Identifiers are `z.uuid()`, amounts integers in minor units.

4. Write the repository functions in `packages/server/src/repositories/<table>.ts`. Each takes an `Executor` (`src/db/schema.ts`) as its first parameter, writes portable Kysely queries only, calls a function of `src/db/dialect/` for the rare difference, and maps rows (snake_case) to the types of `models/` (camelCase). A new table or column comes with a new migration in `packages/server/migrations/` and the matching change of the `Database` type; never edit a published migration.

5. Write the service function in `packages/server/src/services/<domain>/<resource>.ts`. It checks the business rules, throws `ApiError` (`src/utils/errors.ts`) with the code of step 2 and a full sentence that reveals no internal detail, opens the transaction with `writeTransaction` when it writes and passes it to every repository call, and runs the effects outside the database (SSE signal, push, job worker wake-up) after the commit.

6. Declare the route in `packages/server/src/routes/<resource>.ts` with `defineRoute` (`src/routes/route-policy.ts`): first its policy (`access`, and `bodyLimit`, `rate` or `versioned` when it needs one), then the configuration of `createRoute`, with an `operationId` in camel case (`createGroup`), which names its function in the generated clients and its Bruno request, the schemas of step 3 under `request`, and under `responses` the success status and the errors of step 2 that the policy does not imply, each built with `errorResponse` (`src/routes/responses.ts`, the `ErrorBody` schema of `src/models/error.ts`); declare the policy instead of listing the 401, 403, 404, 410, 412, 413, 426 and 429. Create its router with `createRouter()` (`src/utils/router.ts`), never `new OpenAPIHono()`. The handler reads `c.req.valid(...)`, calls the service and answers with `c.json(body, status)`; it holds no rule and no query.

7. Mount the router on the versioned API in `createApi` (`packages/server/src/app.ts`) with `api.route("/", <resource>Router)`, never on the root application, so the route is served under `/v1` and written in the OpenAPI document of `/v1/doc`.

8. Write the tests in `packages/server/tests/<domain>/<resource>.test.ts` (playbook `docs/dev/playbooks/tests.md`, section "Server"): through `app.request`, on both databases (`describe.each(DATABASE_KINDS)` with `openEmptyDatabase(kind)` in `beforeAll` and `destroy()` in `afterAll`), with:
   - the success case, whose body is parsed by the response schema of step 3 (`schema.parse(await response.json())`), so the served shape is the declared one;
   - one test per business rule and per error code of step 2, checking the status and `code` of the error body;
   - the input refused with 400 `invalid_request` (one invalid field is enough: the schema is tested by the validation hook);
   - the route in the document: `GET /v1/doc` lists its path and method.

9. Add the route to the authorization matrix (`docs/dev/plan/tests.md`, "Authorization"): a route under `/groups/{groupId}` gets its row in `GROUP_ROUTE_ROWS` of `packages/server/tests/support/authorization-rows.ts` (method, path as the OpenAPI document writes it, `ownerOnly`, the status of success and the request an allowed account sends). The shared test walks every row with every role, on both databases: without a session 401 `unauthenticated`, a non-member, a participant of another group, the holder of a revoked link and a removed member 404 `not_found`, a former member of a deleted group 410 `group_deleted`, a member 403 `forbidden` on an owner-only route; the owner and, on the other routes, a member succeed, each on a group of its own. It fails while a route of the document of `/v1/doc` has no row, so the route's own test file does not repeat these cases. An owner-only route declares `middleware: [requireOwner]` (`src/middlewares/membership.ts`) in its `createRoute`. A route outside the groups that requires an account still tests its 401 in its own file.

10. Add a request for the route to the Bruno collection `bruno/spendid/` (one `.bru` file per route, in a folder per resource), named after its `operationId` in kebab case (`create-group.bru`), with an example body that the server accepts; a write (any method but `GET`) has a `headers { Origin: {{baseUrl}} }` block, since the server refuses a write that carries the session cookie, which Bruno keeps after `sign-in`, without an `Origin`. `packages/server/tests/http/bruno-collection.test.ts` fails while a route has no request, or while its method, its path or its body differ from the exported document.

11. Regenerate the clients, never edit them by hand: `bun run client:generate` exports `packages/client/openapi.json` and generates the TypeScript client, then `fvm dart run swagger_parser` in `packages/client_dart` generates the Dart client. Add the case of the route to the contract test `packages/server/tests/http/api-contract.test.ts` (`CASES_BY_OPERATION`; a route of a group uses its row of step 9), which calls it with success and parses its body with the schema of the generated client; it fails while a route of the document has no case.

12. Verify (playbook `docs/dev/playbooks/check.md`):

    ```sh
    bun run format
    bun run check
    bun run test:server
    bun run test
    ```

    `bun run test:server` needs the test PostgreSQL: `bun run db:test:up` once, or `TEST_DATABASE_URL` pointing to another server whose database name ends in `_test`.

## Done when

- The route is declared with `defineRoute` on the `/v1` application and matches the plan, or an ADR updates the plan.
- Every error it answers uses a code of `ERROR_CODES` with its declared status.
- The route holds no rule and no query, the service opens the only transaction, the repositories take an `Executor` and stay portable.
- The tests cover the success case, each business rule, each error code and the authorization cases, on SQLite and PostgreSQL.
- The Bruno request exists, the contract test has its case, and `openapi.json` and both generated clients are up to date.
- `bun run check`, `bun run test:scripts` and `bun run test` exit with code 0 and their output was read.
