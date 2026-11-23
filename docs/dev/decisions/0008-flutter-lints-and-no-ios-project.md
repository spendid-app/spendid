# 0008. `flutter_lints` with strict rules, and no iOS project

- Status: accepted
- Date: 2026-11-23
- Issue: #19

## Context

The plan ([stack](../plan/stack.md)) names `very_good_analysis` for the Dart lint and prepares an `ios/` project that is not published. `very_good_analysis` is a third-party rule set that follows its own opinions and release cadence. No Mac or Apple account is available, so an `ios/` folder could not be built or tested and would only rot.

## Decision

- Dart code is analyzed with `flutter_lints` (official, BSD-3-Clause), made strict by one `analysis_options.yaml` at the repository root that both Dart packages include: `strict-casts`, `strict-inference`, `strict-raw-types`, and extra rules (`public_member_api_docs`, `avoid_dynamic_calls`, `discarded_futures`, `unawaited_futures`, `avoid_print`, `always_use_package_imports`, `prefer_final_locals`, `require_trailing_commas`, and others). A rule is added or removed there, in one place.
- The mobile project has no `ios/` folder: only Android is enabled. iOS is added back with `flutter create --platforms ios` when it is supported.

## Consequences

- One lint source, maintained by the Flutter team, with the project's own strictness on top.
- The plan's lines about `very_good_analysis` and a prepared iOS project are updated accordingly.
- Adding iOS later means generating the project and a CI job on macOS.
