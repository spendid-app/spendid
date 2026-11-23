# AGENTS.md of `@spendid/server`

Complements the root `AGENTS.md` without repeating it.

- Bun + Hono + `@hono/zod-openapi` (zod v4). Layers: `routes/` → `services/` → `repositories/`; zod schemas in `models/`, cross-cutting code in `middlewares/` and `utils/`. SQL specific to PostgreSQL or SQLite lives only in `db/dialect/`; repositories stay portable (ADR 0009). A folder is created with its first file.
- Every API route is declared with `createRoute` on the `/v1` application, so it appears in the OpenAPI document served at `/v1/doc`. `/health` stays outside `/v1`.
- Environment variables are read and validated only in `src/utils/vars.ts`.
- Every router is created with `createRouter` (`src/utils/router.ts`), so validation errors use the error body. Errors are answered only by the global handler of `src/middlewares/errors.ts`: throw an `ApiError` with a shared error code for a business error; anything else becomes a logged 500 `internal_error`.
- Tests use `bun test` and call the application through `app.request`, never a listening port.
- Verify with `bun run --filter @spendid/server test` and `bun run --filter @spendid/server typecheck`, then `bun run check` at the root.
