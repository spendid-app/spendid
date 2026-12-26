# Playbook: set up an IDE

Follow it once after cloning. The repository versions the shared settings of VS Code (`.vscode/`), WebStorm (`.idea/` at the root, `.run/`) and Android Studio (`packages/mobile/.idea/`, `packages/mobile/.run/`). Settings that depend on the machine (SDK paths, window layout, `workspace.xml`, `*.iml`) are ignored by Git.

## Prerequisites

- Git and [Bun](https://bun.sh), at the version of `packageManager` in `package.json`.
- [fvm](https://fvm.app): it installs the Flutter version pinned in `.fvmrc`. Every IDE reads that SDK through the `.fvm/flutter_sdk` link.
- For the mobile app: the Android SDK and an emulator (installed by Android Studio), and a JDK, which Android Studio bundles.
- [Node.js](https://nodejs.org) 22.18 or later. The editor plugins run oxlint and oxfmt with Node.js (the command line runs them with Bun), and oxlint loads the repository's TypeScript lint rules (`scripts/oxlint-plugin.ts`) without a build step only from that version on.
- Docker, for the test PostgreSQL that the server tests need.
- For web debugging in VS Code: Chrome.

## Steps

1. From the repository root, install the dependencies and the pinned Flutter SDK:

   ```sh
   bun install --frozen-lockfile
   fvm install
   fvm flutter pub get
   ```

   `fvm install` creates the `.fvm/flutter_sdk` link. On Windows, creating a link needs Developer Mode or an administrator shell. fvm then warns that it does not manage the VS Code settings. This is expected: `.vscode/settings.json` points to `.fvm/flutter_sdk`, which always follows `.fvmrc`.

   To run the server, copy `packages/server/.env.example` to `packages/server/.env` (ignored by Git) and set `SECRET_KEY` (at least 32 bytes, for example `openssl rand -base64 48`). The `DATABASE_URL` of the example works on every system: on Windows, `sqlite:///tmp/spendid-dev.db` is `\tmp\spendid-dev.db` on the drive of the repository, and the server creates the folder. To develop on PostgreSQL instead, point `DATABASE_URL` to a `postgres://` server of your own, never to the test PostgreSQL.

   Once the server runs, create the development accounts with its URL, and their number if 3 is not enough:

   ```sh
   bun run db:seed http://localhost:3000
   ```

   They are `Dev 1` (`dev-1@example.com`, password `spendid-dev-1`), `Dev 2` and so on. The command only accepts a server on this machine: never run it on a real instance. The command cannot tell a real instance on this machine, or behind a tunnel, from a development server.

   The server tests run every database test on SQLite and on PostgreSQL. Start the test PostgreSQL once (`bun run db:test:up`, or the `Test database (start)` task or run configuration) before running them from the editor; it keeps running until `bun run db:test:down`.

2. **VS Code**: open the repository root.
   - Install the recommended extensions when prompted (`.vscode/extensions.json`). ESLint and Prettier are listed as unwanted: oxlint and oxfmt replace them.
   - Accept the workspace TypeScript version when prompted (`js/ts.tsdk.path`). It is the TypeScript 6 of `packages/web`, the version `vue-tsc` uses for `.vue` files.
   - On save, the oxlint fixes run first, then oxfmt. Fixes come first, so that the formatter lays out what a fix changed. Both read the same configuration as the command line (`.oxlintrc.json`, `.oxfmtrc.json`), type-aware rules included (`options.typeAware`). Dart files are formatted by the Dart extension, with the page width of `analysis_options.yaml`.
   - Tasks (_Terminal > Run Task_): `Setup` runs the installs of step 1. There are also `Server (dev)`, `Web (dev)`, `Site (dev)`, `Test database (start)`, `Test database (stop)`, `Check`, `Format`, `Test (all)`, one test task per package, and `Analyze (Dart)`.
   - Run and debug (`.vscode/launch.json`): `Server (debug)` (Bun, restarts on change), `Web (dev + Chrome)` (Vite, then Chrome on the URL that Vite prints), `Server + Web`, `Mobile (foss)`, `Mobile (google)`, `Test (client_dart)`, `Test (core_dart)` and `Test (mobile)`.
   - Tests also appear in the Testing view: Vitest for `packages/web`, Bun for the other TypeScript packages and `scripts/` (`bun.test.filePattern`, to update when a Bun package is added), and Dart and Flutter.

3. **WebStorm**: open the repository root.
   - Install the plugins it asks for (`.idea/externalDependencies.xml`): Oxc and Dart.
   - Oxlint and Oxfmt are enabled automatically and fix on save (`.idea/OxcSettings.xml`, `.idea/OxfmtSettings.xml`).
   - Set the Dart SDK in _Settings > Languages & Frameworks > Dart_ to `<repository>/.fvm/flutter_sdk/bin/cache/dart-sdk`. It is a machine path, so it is not versioned.
   - If WebStorm does not detect Bun as the package manager, select it in _Settings > Languages & Frameworks > Node.js_.
   - Run configurations (`.run/`), by folder:
     - Dev: `Server (dev)`, `Server (debug)`, `Web (dev)`, `Site (dev)`.
     - Test: `Test database (start)`, `Test database (stop)`, `Test (all)`, `Test (scripts)`, one per TypeScript package, `Test (client_dart)` and `Test (core_dart)`.
     - Quality: `Check`, `Format`.

4. **Android Studio**: open `packages/mobile`, not the root. The mobile app then has its own project.
   - Install the plugins it asks for (`packages/mobile/.idea/externalDependencies.xml`): Flutter and Dart.
   - If the Flutter SDK is not detected, set it in _Settings > Languages & Frameworks > Flutter_ to `<repository>/.fvm/flutter_sdk`.
   - Run configurations (`packages/mobile/.run/`): `Mobile (foss)`, `Mobile (google)`, `Test (mobile)`, `Test (client_dart)` and `Test (core_dart)`.

## Changing a shared setting

- VS Code: edit the files of `.vscode/`. Keep a setting there only if every contributor needs it.
- JetBrains: save the run configuration as a project file in `.run/` (or `packages/mobile/.run/`). To share another file of `.idea/`, add an exception (`!.idea/<file>`) to the `.gitignore` next to it. Never share a file that holds an absolute path.

## Done when

- The `Check` task or run configuration ends without error.
- A server test file passes from the editor once the test PostgreSQL is started.
- `Server (dev)` answers on `/health` and `Web (dev)` shows the home page.
- `Mobile (foss)` starts on an emulator.
