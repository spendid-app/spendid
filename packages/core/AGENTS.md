# AGENTS.md of `@spendid/core`

Complements the root `AGENTS.md` without repeating it.

- Content: pure business algorithms imported by the server and the web client. For now `src/money/` (ISO 4217 currencies, `Money`, operations, neutral formatting, errors); splits and settlement come next.
- Pure TypeScript, no runtime dependency, no I/O, no `Intl`: localized formatting belongs to the clients.
- Amounts are integers in minor units. Any product or running total that may exceed 2^53 is computed in `bigint` (`toBigIntMinorUnits`, `fromBigIntMinorUnits`).
- `core_dart` reimplements the same API: keep it plain functions over frozen objects, without type tricks, and update both sides with `fixtures/`.
- The ISO 4217 table is compared with the official SIX list by `bun run check:currencies`, run weekly by `.github/workflows/currencies.yml`: on a difference, update `CURRENCY_EXPONENTS` and its JSDoc (edition and retrieval dates).
- Errors extend `MoneyError` and carry a stable `code`; messages are full sentences ending with a period.
- Single entry point: `src/index.ts`. Every export is documented (JSDoc) and used (knip).
- Tests in `tests/`, run with `bun run --filter @spendid/core test`: unit tests per operation and fast-check properties for every law.
