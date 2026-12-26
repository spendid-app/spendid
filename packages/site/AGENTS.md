# AGENTS.md of `@spendid/site`

Complements the root `AGENTS.md` without repeating it.

- VitePress 2 (`.vitepress/config.ts`, theme in `.vitepress/theme/`), pages in `docs/en/` and `docs/fr/`. English pages are served from the root (a rewrite drops `en/`), French pages from `/fr/`. A page is added in both languages at once, with its entry in the navigation table (`.vitepress/navigation.ts`), which gives the navigation bar and the sidebars of both locales. A French heading has its own anchor (accents dropped), so a link between French pages names that one.
- The red banner above every page is `.vitepress/theme/StatusBanner.vue`, which holds its text in each language. Its height is `--vp-layout-top-height` (`style.css`), from which the theme places the navigation: keep the text within one line on a computer and two on a phone.
- A home page feature names its icon as `lucide:<name>`; `.vitepress/icons.ts` writes the SVG into the page at build time.
- `bun run check:translations` fails on a page of one language only, and on a pair whose fenced blocks or `<<<` includes differ: copy code blocks unchanged, comments included, and from a French page include the English file rather than a copy of it. Only the content of a `mermaid` block may be translated.
- The site imports no workspace package. It documents the project; it does not run its code.
- `docs/{en,fr}/api/explorer.md` shows `packages/client/openapi.json` with Scalar (`.vitepress/theme/ApiReference.vue`), the only file of another package the site reads. Scalar and its style load on that page only, and every feature of it that reaches a service stays off: after an upgrade, check that the page's network requests stay on the site's origin. Link to an operation as `explorer#tag/<tag-slug>/<METHOD><path>` and to a schema as `explorer#models/<name>`; `bun run test` checks that each link names one in the document.
- Every `sh` block of `docs/en/self-hosting/installation.md` runs in CI (`bun run check:install`), in one shell and in order; a block that must not run has `<!-- not-run-in-ci -->` before it. The French page repeats the same blocks unchanged.
- The operations page includes the Compose and env files of `docker/` with `<<<`.
- Mermaid diagrams are plain ` ```mermaid ` blocks, rendered in the browser by `vitepress-mermaid-renderer`, which the theme loads on demand and keeps in step with the page language and the dark mode. The toolbar text of a new locale goes into `.vitepress/theme/index.ts`.
- The diagrams of the design plan are not copied: `docs/*/development/architecture.md` includes them from `docs/dev/plan/` through `<!--@include: …#region-->`, between `<!-- #region name -->` and `<!-- #endregion name -->` markers in the plan. A marker that is renamed or removed fails `bun run site:build`, so the CI of the docs catches it.
- The reverse proxy files of `docs/en/self-hosting/reverse-proxy/` are read unchanged by `bun run smoke:sse-proxy`; the guide includes them with `<<<` rather than copying them, in French too.
- Verify with `bun run site:build` (a dead link fails the build, a missing anchor does not) and `bun run check` at the root; `bun run site:dev` serves the site locally.
