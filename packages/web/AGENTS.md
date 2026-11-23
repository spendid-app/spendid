# AGENTS.md of `@spendid/web`

Complements the root `AGENTS.md` without repeating it.

- Vue 3 (`<script setup lang="ts">`), Vite, Nuxt UI in Vue mode (`@nuxt/ui/vite`), Tailwind CSS 4, vue-router, vue-i18n.
- Icons: Tabler only (`i-tabler-*`). Nuxt UI's own icons are mapped in `src/config/icons.ts`; every icon is bundled at build time, never fetched from the Iconify API.
- Text: through vue-i18n; only `src/locales/en-US.json` (source locale) is edited unless asked.
- Nuxt UI components and composables are imported explicitly (`@nuxt/ui/components/<Name>.vue`, `@nuxt/ui/composables`): auto-imports are disabled, so no generated declaration file depends on the local `node_modules` layout.
- Type check with `vue-tsc` on TypeScript 6, declared in this package only (ADR 0006).
- Verify with `bun run --filter @spendid/web test`, `bun run --filter @spendid/web build` and `bun run check` at the root.
