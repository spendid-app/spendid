# Playbook: write and run tests

Follow it for every change that adds or fixes a behavior: it says where the test goes, how to write it and how to run its suite. The strategy behind it is `docs/dev/plan/tests.md`; commands run from the repository root.

## Rules

- Every added behavior has a test; every fixed bug leaves a regression test, at the lowest level where it reproduces, and that test fails without the fix (run it once before the fix to see it fail).
- No database mock: server tests talk to a real SQLite and a real PostgreSQL, the same test on both.
- An algorithm shared by `core` and `core_dart` gets its case in `packages/fixtures/` first, then both implementations pass it.
- A law (sum of balances is zero, shares sum to the total, same result whatever the input order) is a fast-check property, not a handful of examples.
- Never disable, skip, weaken or delete a test to get to green; never lower a threshold.
- A web test catches a defect that a user would suffer, and that no other test catches:
  - A text, a title, an icon, a class, a position or an order may locate an element or tell an error state, but is never the only thing asserted.
  - One test per behavior: it is not repeated at each window width unless the code differs there, and a unit test is not repeated through the mounted application.
  - No test of a constant, of Nuxt UI or of a browser API.
  - Contrast is checked on the tones of the theme only, never on the classes of a component.

## Where a test goes

| Change                                        | Test                                                                                              | Run with                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Algorithm of `core` (money, splits, balances) | `packages/core/tests/<module>/`: unit tests, fast-check properties, the cases of `fixtures/`      | `bun run --filter @spendid/core test`, `bun run mutation` |
| Shared constant or type of `shared`           | `packages/shared/tests/`                                                                          | `bun run --filter @spendid/shared test`                   |
| Fixture file or its JSON Schema               | `packages/fixtures/tests/`; the cases themselves run in `core` and `core_dart`                    | `bun run --filter @spendid/fixtures test`                 |
| Route, service or repository of the server    | `packages/server/tests/<domain>/<resource>.test.ts`; database code in `packages/server/tests/db/` | `bun run test:server`                                     |
| Error handling of the server                  | `packages/server/tests/http/errors.test.ts`                                                       | `bun run test:server`                                     |
| Component, page or store of the web client    | `packages/web/src/__tests__/<domain>/<Name>.test.ts`                                              | `bun run test:web`                                        |
| Journey across the web client and the server  | `packages/e2e/journeys/`; its odd and rare cases in `packages/e2e/rules/`                         | `bun run test:e2e`                                        |
| Algorithm of `core_dart`                      | `packages/core_dart/test/`                                                                        | `fvm dart test` in `packages/core_dart`                   |
| Generated TypeScript client up to date        | `packages/client/tests/`                                                                          | `bun run --filter @spendid/client test`                   |
| Hand-written code of `client_dart`            | `packages/client_dart/test/`                                                                      | `fvm dart test` in `packages/client_dart`                 |
| Screen or widget of the mobile application    | `packages/mobile/test/features/<feature>/`                                                        | `fvm flutter test` in `packages/mobile`                   |
| Command of an installation page               | the page itself, run in CI                                                                        | `bun run check:install` (Linux, Docker)                   |
| Script or lint rule of the repository         | `scripts/<name>.test.ts`                                                                          | `bun run test:scripts`                                    |

## Steps

1. Pick the row of the table above and open an existing test of the same folder as a model: same imports, same helpers, same naming (`describe` per unit, `test` named after the behavior, as a sentence).

2. Write the test before or with the code. For a bug, write the test first and run it to see it fail for the reason of the bug.

3. Server tests (Bun `bun test`):
   - Call the application through `app.request` (`createApp()` of `src/app.ts`), never a listening port. Only a browser test needs a port.
   - Run every database test on both engines, each test file on a database of its own:

     ```ts
     describe.each(DATABASE_KINDS)("<subject> on %s", (kind) => {
       let database: TestDatabase;

       beforeAll(async () => {
         database = await openEmptyDatabase(kind);
       });

       afterAll(async () => {
         await database.destroy();
       });
     });
     ```

     `DATABASE_KINDS`, `openEmptyDatabase` and `TestDatabase` come from `tests/db/databases.ts`. On PostgreSQL, `openEmptyDatabase` creates a database with a random name ending in `_test` on the server of `TEST_DATABASE_URL`, and `destroy()` drops it once every connection is closed (it rejects if a test left one open): never share a database between files, never write to the database of `TEST_DATABASE_URL` itself.

   - Create a temporary folder with `temporaryFolder` of `tests/support/temporary-folders.ts`, which removes it when the run ends. Wait for something in the background with `waitUntil` or `withinDeadline` of `tests/support/waiting.ts`, which fail at their deadline.

   - Check an error by its status and the `code` of its body (`ErrorBody`), never by its message. Business codes come from `ERROR_CODES` of `@spendid/shared`.
   - Check a success body with its zod response schema (`schema.parse(await response.json())`), so the test also proves the served shape.
   - A route under `/groups/{groupId}` also gets its authorization cases (playbook `docs/dev/playbooks/new-endpoint.md`, step 9).
   - Use fixed UUIDv7 literals and fixed timestamps rather than random or current values, unless the test is about them.

4. `core` tests: one file per operation for the unit tests, the properties in a `properties.test.ts` with the arbitraries of `tests/arbitraries.ts`, and the shared cases read from `packages/fixtures/*.json` by a `fixtures.test.ts`. A new fixture case updates `core` and `core_dart` in the same PR; its expected values come from an independent oracle, never from the code under test.

5. Web tests (Vitest, Vue Test Utils, jsdom): mount the component with the plugins it needs (`createAppI18n()` of `src/i18n.ts`, Nuxt UI), and find elements by their `data-test` attribute or their role. When a text tells the state under test, such as an error, read it from `src/locales/en-US.json` rather than repeating it. The helpers of `src/__tests__/support/` come first: `screen.ts` (dialogs, menus, forms), `trip.ts` (a group in a local copy, its outbox), `browser.ts` (connection, window, traces), `shell.ts` (the application at a path). Wait with `vi.waitFor` for a state, never for a delay and without a timeout of its own: `support/setup.ts` sets one that suits a loaded machine. A test about today fixes the clock. A store is that of the application under test (`usePreferencesStore(wrapper.vm.$pinia)`): without an argument, Pinia gives the one that acted last, which may belong to an application of an earlier test. A spy needs no cleanup: `restoreMocks` undoes it before the next test.

6. Dart and Flutter tests: `package:test` for `core_dart` and `client_dart`, `flutter_test` for `mobile`. Never test the generated code of `client_dart` (`lib/src/generated/`): regenerate it.

7. Run the suite of the row, then everything (playbook `docs/dev/playbooks/check.md`). The server suite needs the test PostgreSQL:

   ```sh
   bun run db:test:up
   bun run test:scripts
   bun run test
   ```

   `bun run db:test:up` starts PostgreSQL 19 on port 5433 (Docker) and waits for it; it keeps running until `bun run db:test:down`. To use another server, set `TEST_DATABASE_URL` (`postgres://user:password@host:port/<name>_test`, a user allowed to create databases). Dart packages: `fvm flutter test` (`mobile`) or `fvm dart test` (`core_dart`, `client_dart`) in each package folder.

   The journeys of the web client run on their own, in Chromium against real servers and the same PostgreSQL. They are slow: run the files that the change concerns, then all of them when it crosses several screens.

   ```sh
   bun run test:e2e:install
   bun run test:e2e
   bun run test:e2e rules.sign-in --project desktop
   ```

   `test:e2e:install` downloads Chromium, once. `test:e2e` builds the web client, then starts its servers, each on a new database, and stops them at the end. What follows goes to Playwright: a filter on the path of the files, a project (`desktop` or `phone`). `packages/e2e/AGENTS.md` says how the journeys are written.

8. A change to `packages/core`, `packages/shared` or `packages/fixtures` also runs the mutation tests (Linux, macOS or WSL; CI runs them on each such change). Every mutant must be killed:

   ```sh
   bun run mutation
   ```

9. Read the output in full: a skipped test, a warning or a test that did not run is not a pass.

## Done when

- Every added behavior and every fixed bug has its test, in the folder of the table above.
- A bug-fix test was seen failing without the fix.
- Database tests run on SQLite and PostgreSQL, each file on its own database.
- `bun run test:scripts` and `bun run test` exit with code 0, the Dart suites pass for a Dart change, and `bun run mutation` kills every mutant for a change to `core`, `shared` or `fixtures`.
- No test was disabled, skipped or weakened.
