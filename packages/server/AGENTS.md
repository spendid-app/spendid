# AGENTS.md of `@spendid/server`

Complements the root `AGENTS.md` without repeating it.

- Bun + Hono + `@hono/zod-openapi` (zod v4). Layers: `routes/` → `services/` → `repositories/`; zod schemas in `models/`, cross-cutting code in `middlewares/` and `utils/`. SQL specific to PostgreSQL or SQLite lives only in `db/dialect/`; repositories stay portable (ADR 0009). A folder is created with its first file.
- Every API route is declared with `createRoute` on the `/v1` application, so it appears in the OpenAPI document served at `/v1/doc`. `/health` stays outside `/v1`.
- Environment variables are read and validated only in `src/utils/vars.ts`.
- Every router is created with `createRouter` (`src/utils/router.ts`), so validation errors use the error body. Errors are answered only by the global handler of `src/middlewares/errors.ts`: throw an `ApiError` with a shared error code for a business error. An `HTTPException` of Hono or a middleware gets the code of its status (400, 401, 403, 404, 413, 429); anything else becomes a logged 500 `internal_error`.
- Tests use `bun test` and call the application through `app.request`, never a listening port.
- Database code goes through `openDatabase` (`src/db/database.ts`); on SQLite, a process opens each file once and shares that Kysely instance. Database tests run on both engines: a temporary SQLite file, and the PostgreSQL of `TEST_DATABASE_URL` (default `postgres://spendid:spendid@localhost:5433/spendid_test`, whose `public` schema the tests drop). `bun run db:test:up` at the root starts that database from `docker/compose.test.yaml`.
- `spikes/` holds the code of the spikes, outside `src/` and out of the image; its tests live in `tests/spikes/`.
- Web Push goes through `src/push/webpush.ts`, which wraps `web-push`; `src/push/web-push.d.ts` declares the part of the package that it calls. `tests/push/webpush.test.ts` checks the request offline (VAPID token, aes128gcm body decrypted in WebCrypto). `tests/push/browser.test.ts` subscribes a headless Chromium through Playwright and needs Google's push service: it is skipped unless `PUSH_BROWSER_TEST` is true (`bunx playwright install --no-shell chromium` first). It serves its page on a listening port, since a browser cannot reach `app.request`. Test VAPID keys are generated at run time, never committed.
- Verify with `bun run --filter @spendid/server test` and `bun run --filter @spendid/server typecheck`, then `bun run check` at the root.
