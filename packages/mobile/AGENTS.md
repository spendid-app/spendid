# AGENTS.md of the mobile application

Complements the root `AGENTS.md` without repeating it.

- Flutter, Android only: there is no `ios/` folder (ADR 0008). Package `spendid`, organization `app.spendid`.
- Android variants (`productFlavors`, dimension `distribution`): `google` (`app.spendid`) may ship Google libraries such as FCM; `foss` (`app.spendid.foss`, F-Droid) never does. A Google library is added to the `google` variant only.
- Release signing: `android/app/build.gradle.kts` reads the keystore path, its password, the key alias and its password from the Gradle properties `spendid.release.*` or the variables `SPENDID_RELEASE_*`. A release build fails when one is missing; debug builds use the debug key and need no secret. Never commit a keystore.
- Lint: `flutter_lints` made strict by the root `analysis_options.yaml` (ADR 0008); change rules there only. Code under `lib/app/` (root widget) and `lib/features/<feature>/` (screens).
- Flutter version: `.fvmrc` at the root. Run every command through `fvm` from the repository root or this folder.
- Verify with `fvm flutter analyze`, `fvm flutter test`, `fvm dart format --set-exit-if-changed .` and `fvm flutter build apk --flavor foss --debug`.
