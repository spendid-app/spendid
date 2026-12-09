# 0051. VueUse for the browser state of the web shell

- Status: accepted
- Date: 2026-12-10
- Issue: #229

## Context

The shell of the web client follows the browser: the width of the window picks its layout, the color scheme of the system its theme and the languages of the browser its locale, and the user's choices for the theme, the language and the sidebar are kept on the device. Nuxt UI already applies the theme through the color mode of VueUse (`useDark`, kept in `localStorage`), and `@nuxt/ui` 4.13.1 depends on `@vueuse/core` 14.4.0. The [stack](../plan/stack.md) does not name VueUse.

Rejected options: reading `matchMedia`, `navigator.languages` and `localStorage` by hand (code to write and test that VueUse already provides, and a second writer of the color mode that Nuxt UI applies); importing `@vueuse/core` without declaring it (it would resolve only through the layout of `node_modules`).

## Decision

- `@vueuse/core` 14.4.0 (MIT) is a runtime dependency of `@spendid/web`, at the exact version that `@nuxt/ui` uses, so both share one copy. It was published on 2026-07-29, past the cooldown of [ADR 0018](0018-dependency-audit-and-updates.md). It brings `@vueuse/metadata`, `@vueuse/shared` (MIT) and `@types/web-bluetooth` (MIT), all already in the tree through Nuxt UI: the lockfile gains no package.
- The web client reads the width of the window with `useMediaQuery`, the languages of the browser with `usePreferredLanguages`, and keeps its choices with `useLocalStorage`. The theme goes through `useColorMode`, on the same storage key and with the same class as Nuxt UI, so the page and the menu never disagree.

## Consequences

- A major version of `@vueuse/core` follows the one `@nuxt/ui` requires: the two are updated together, or the web client loads two copies whose color modes no longer share their state.
- The choices are per device: nothing is sent to the server. Syncing the language with the locale of the profile is left to the account screen.
