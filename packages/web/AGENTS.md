# AGENTS.md of `@spendid/web`

Complements the root `AGENTS.md` without repeating it.

- Vue 3 (`<script setup lang="ts">`), Vite, Nuxt UI in Vue mode (`@nuxt/ui/vite`), Tailwind CSS 4, vue-router, vue-i18n.
- Icons: Tabler only (`i-tabler-*`). Nuxt UI's own icons are mapped in `src/config/icons.ts` (`uiIcons`), the application's in `appIcons` of the same file; every icon is bundled at build time. The bundler scans `.vue` files only: an icon named in a `.ts` file goes into `appIcons`. The Iconify API is cut off by `src/plugins/icons.ts` (installed in `main.ts`): an icon missing from the bundle renders nothing, it is never fetched.
- Text: through vue-i18n; only `src/locales/en-US.json` (source locale) is edited unless asked.
- Nuxt UI components and composables are imported explicitly (`@nuxt/ui/components/<Name>.vue`, `@nuxt/ui/composables`): auto-imports are disabled, so no generated declaration file depends on the local `node_modules` layout.
- Type check with `vue-tsc` on TypeScript 6, declared in this package only (ADR 0007).
- Verify with `bun run --filter @spendid/web test`, `bun run --filter @spendid/web build` and `bun run check` at the root.
- API: the generated client of `@spendid/client`, configured once by `src/api/client.ts` (cookie, base URL, no retry, every failure thrown as an `ApiError`). Reads and writes go through its generated Pinia Colada options (`…Query`, `…Mutation`); shared reads are Pinia Colada queries, shared state through Pinia stores. A failure of a query or a mutation reaches `src/plugins/data.ts`, which reports it in `ApiErrorAlert` and sends a lost session to the sign-in page; a screen does not handle these families itself.
- Shell: `src/layouts/AppShell.vue` (sidebar, icon rail or phone top bar, from `useLayout` in `src/composables/layout.ts`) and `src/layouts/GroupLayout.vue` (group header, tabs or bottom bar, right panel). A right panel is an `AppPanel` opened by the `panel` query parameter. Loading, empty and error states use `src/components/states/`. Theme, language and sidebar choices live in the `preferences` and `sidebar` stores, kept in the browser storage.
- A `switch` on a response enum keeps a `default` branch: a later server may send a value this version does not know.
- Tests that call the API mock it with msw (`src/__tests__/support/api.ts`); a request without a handler fails the test.
