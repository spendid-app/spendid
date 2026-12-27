# AGENTS.md of `@spendid/e2e`

Complements the root `AGENTS.md` without repeating it.

- Playwright drives Chromium against real servers and PostgreSQL. Run it from the root with `bun run test:e2e` (`docs/dev/playbooks/tests.md`), or from this folder with `bun run e2e` once the web client is built. A filter is a regular expression on the full path of a file: write `rules.sign-in` or `journeys.join`, as `journeys` alone also matches a checkout whose folder holds that word.
- `journeys/` holds what a user does from one end to the other and the accessibility of every screen; it runs at desktop and phone widths. `rules/` holds the rest (validation, limits, failures, roles, concurrent changes) at desktop width only. Prefer a test of `packages/web` or `packages/server` for what a single one of them decides.
- Servers: `setup/global-setup.ts` starts one per setting (`open`, `invite` with e-mails, `closed`, `limited`, `network` over plain HTTP at a private address, `secured` set up for HTTPS but opened over HTTP), each on a new database that it drops at the end. A file picks one with `test.use({ serverName })`. The last two answer at `PRIVATE_HOST`, which only a browser launched with `PRIVATE_NETWORK` finds: `Api` does not reach them, so their tests prepare everything from the screens. The servers take none of the settings of the shell nor of a `.env` file, only those that the setup gives them. Their logs are in `logs/`.
- Each test creates its accounts (`alice`, `newPerson`) and its groups, so that the tests share nothing and run in any order. What a test is not about is prepared through the API (`support/api.ts`, `prepareGroup`), never through the screens.
- Each browser gives the servers an address of its own (`x-forwarded-for`), as the limits of attempts would otherwise count every test together.
- Texts are read from the source language of the web client with `text` and `countText` (`support/text.ts`), never repeated. Elements are found by role and name first, then by `data-test`.
- Wait for a state, never for a delay. A write leaves through the outbox after the screen shows it: read it on the server with `expect.poll`.
- An error that no code of a page caught, or a violation of the content security policy, fails the test (`pageErrors`).
- `expectAccessible` and `expectReadable` (`support/accessibility.ts`) check a screen with axe, the second one the contrast of its texts. Both wait for the animations to end, as a dialog that fades in mixes its colors with the page. It is a check of the screens as a whole: a text whose contrast axe cannot tell passes, and the tones themselves are checked by `packages/web/src/__tests__/shell/theme.test.ts`. A new screen or dialog is added to `journeys/accessibility.spec.ts`.
- A test that fails because of a bug of the application stays as it is: open an issue that names it.
- The failures leave a trace in `test-results/`: `bunx playwright show-trace <file>`.
