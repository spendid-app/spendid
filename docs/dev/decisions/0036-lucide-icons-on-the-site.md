# 0036. Lucide icons on the home page of the site

- Status: accepted
- Date: 2026-12-03
- Issue: #42

## Context

The home page of the site describes the product in eight features, each with an icon. VitePress shows the icon of a feature as raw HTML and ships no general icon set for it.

Options rejected:

- Emojis: drawn by the font of the reader's system, so they differ from one machine to the next and do not follow the color theme.
- SVG files copied into the repository: they follow the theme only when written into each page, once per language, and their origin and license have to be tracked by hand.
- An icon service or a script from a CDN: the site calls no third party.

## Decision

- The site takes its icons from `@iconify-json/lucide`, the Lucide set as data.
- A feature names its icon as `lucide:<name>`. `packages/site/.vitepress/icons.ts` replaces the name with the SVG while the page is built, and fails the build on an unknown name.

### Dependencies

| Package                | Version | Kind           | License |
| ---------------------- | ------- | -------------- | ------- |
| `@iconify-json/lucide` | 1.2.163 | dev dependency | ISC     |

ISC is compatible with AGPL-3.0-or-later. The published site carries only the SVG of the icons it uses.

## Consequences

- Icons follow the color of the text in both themes and need no request at run time.
- An upgrade of the set may rename an icon: the build then fails and names it.
