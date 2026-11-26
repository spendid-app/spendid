# 0024. VitePress 2 and vitepress-mermaid-renderer for the site

- Status: accepted
- Date: 2026-11-26
- Issue: #21

## Context

The plan builds the showcase site and the documentation with VitePress, in English and French, with local search and Mermaid diagrams rendered by `vitepress-plugin-mermaid` ([stack](../plan/stack.md#site-and-documentation)). The site lives in `packages/site` ([monorepo](../plan/monorepo.md)) and reuses the diagrams of the plan in its development documentation ([roadmap](../plan/roadmap.md), P0-11).

When the site was created:

- `vitepress-plugin-mermaid` 2.0.17, its latest release (September 2024), declares `vitepress ^1` as a peer dependency and pulls `@mermaid-js/mermaid-mindmap` 9.
- VitePress 1.6.4, the latest stable release, depends on Vite 5.4. `bun audit` reports a high advisory on that line (GHSA-587h-7wmj-h5pm, fixed after Vite 6.4.3), so `bun run check:audit`, which refuses any high advisory in development dependencies ([ADR 0018](0018-dependency-audit-and-updates.md)), fails.
- VitePress 2.0.0-alpha.21 runs on Vite 8, the version the web client already uses, and the audit passes. With it, the plugin's peer range makes Bun install a second, nested VitePress 1 with its Vite 5, and the advisory comes back.

Options rejected:

- VitePress 1.6.4 with the planned plugin: the audit fails, and overriding Vite to 6.4.4 or later forces a version VitePress 1 does not support.
- VitePress 2 with the planned plugin: the nested VitePress 1 keeps the advisory, and the plugin no longer follows VitePress.
- VitePress 2 with a home-grown integration (a Markdown fence rule and a component that calls Mermaid): no third-party plugin, but about 40 lines to maintain and no zoom, pan, full screen or export, which large diagrams such as the data model need.
- A plugin that renders diagrams at build time (`vitepress-plugin-diagrams` and the like): it needs a headless browser in every build and in CI.

## Decision

- The site uses VitePress 2 (2.0.0-alpha.21, pinned exactly) and renders Mermaid diagrams with `vitepress-mermaid-renderer` on top of `mermaid` 11. Diagrams stay plain ` ```mermaid ` blocks; the renderer turns them in the browser into diagrams with a toolbar (zoom, pan, reset, copy, full screen, SVG download).
- The theme loads the renderer on demand, after the app has started, so Mermaid is not part of the theme chunk that every page loads (about 70 kB instead of 850 kB, before compression). It passes the page language (`localeIndex`) and the dark mode to the renderer and updates them when they change; the French toolbar text lives in the theme.
- `vue`, pinned to the version of the web client, is declared because the theme imports `watch` from it.
- The English pages live in `docs/en/` and are served from the root through a VitePress rewrite; the French pages in `docs/fr/` are served from `/fr/`.
- The development documentation includes the diagrams of the plan rather than copying them: each diagram sits between `<!-- #region name -->` and `<!-- #endregion name -->` markers in `docs/dev/plan/`, and the site page includes the region. The reverse proxy guide includes the configuration files that the SSE smoke test uses, instead of repeating them.
- The docs workflow builds the site (`bun run site:build`) on every change to `docs/` or `packages/site/`. VitePress fails the build on a dead link and on a missing include region.
- Generated output (`.vitepress/dist`, `.vitepress/cache`) is ignored by git; oxlint and oxfmt already skip `dist/`.

### Dependencies

| Package                      | Version        | Kind           | License |
| ---------------------------- | -------------- | -------------- | ------- |
| `vitepress`                  | 2.0.0-alpha.21 | dev dependency | MIT     |
| `vitepress-mermaid-renderer` | 1.2.3          | dev dependency | MIT     |
| `mermaid`                    | 11.17.2        | dev dependency | MIT     |
| `vue`                        | 3.5.46         | dev dependency | MIT     |

The 179 packages they add to `bun.lock` are under MIT (most), ISC, BSD-3-Clause, Apache-2.0, CC0-1.0 (`@iconify-json/simple-icons`), Unlicense (`robust-predicates`) and MPL-2.0 OR Apache-2.0 (`dompurify`, used under Apache-2.0). All are compatible with AGPL-3.0-or-later. They are development dependencies of a static site: nothing of them is in the server image or the apps, and the published site carries only the browser bundles of VitePress, Vue, Mermaid and the renderer.

## Consequences

- `bun run check:audit` stays green, and the site shares Vite 8 with the web client.
- VitePress 2 is still an alpha: an upgrade between alphas may break the configuration or the theme. Versions are pinned, and `bun run site:build` in CI catches a broken upgrade. When VitePress 2.0.0 is released, move to it.
- `vitepress-mermaid-renderer` has a single maintainer. If it stops following VitePress or Mermaid, the fallback is the home-grown integration described above: the Markdown stays the same, only the theme changes.
- Diagrams render in the browser: without JavaScript, a reader sees the Mermaid source as a code block.
- The plan files carry invisible region markers around their diagrams. Renaming or removing one fails the site build, so the docs workflow catches it.
