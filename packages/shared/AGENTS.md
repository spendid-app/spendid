# AGENTS.md of `@spendid/shared`

Complements the root `AGENTS.md` without repeating it.

- Content: constants (default limits, field lengths, weight caps) and types shared by the server, the web client and `core`. The constants `core` reads (bounds, `SPLIT_METHODS`) are frozen (`Object.freeze`). They are also written in `packages/fixtures/bounds.json`, which `core_dart` reads: change both, a test compares them.
- Depends on nothing from the server, the web client, `core` or any other package of the repository. No runtime dependency without an ADR.
- Configuration values live here, in one place; other packages import them.
- Single entry point: `src/index.ts`. Every export is documented (JSDoc) and used (knip).
- Verify with `bun run --filter @spendid/shared typecheck`, then `bun run check` at the root.
