# Roadmap

Phases are done in order, each closed by a gate to pass before the next, and each has an epic of the same name on GitHub. They are named by their goal and have no number, so that one can be added between two others. A GitHub milestone is a released version, not a phase: an issue takes the milestone of the version that ships it, and none while that is not decided. The spikes (Dart client, databases, Web Push under Bun, SSE behind a proxy) are in the Foundations phase.

| Phase                           | Version | Content                                                                                                                                                                                                    | Gate                                                                                                                                                  |
| ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foundations                     | 0.1.0   | monorepo, governance, money algorithms in TypeScript, skeletons, CI, spikes (Dart client, two databases, Web Push under Bun, SSE behind a proxy)                                                           | `check` green locally and in CI; spike decisions in the plan                                                                                          |
| Server core and synchronization | 0.1.0   | accounts, groups, expenses, media, log, mutations, SSE, exports, sync scenarios                                                                                                                            | demo instance drivable by Bruno; sync scenarios green                                                                                                 |
| Refactoring                     | 0.1.0   | what the architecture review found, before the web client: contract, route policy, group writes, server composition, repository conventions (#256)                                                         | all its issues closed; behavior and API unchanged                                                                                                     |
| Online web                      | 0.1.0   | auth, groups, participants, expenses, balances, reimbursements, invitation; group screens read the local copy (Dexie) and write through the outbox from the start, so that offline adds no rewrite         | a group can be run end to end from the browser                                                                                                        |
| Security fixes                  | 0.1.0   | findings of the security review to fix before the first release: what hurts even without a malicious user, and what is very easy to fix (#604)                                                             | all its issues closed; version 0.1.0 tagged                                                                                                           |
| Security hardening              | 0.2.0   | the remaining findings of the security review, and the review of the parts it did not read (#605)                                                                                                          | all its issues closed or decided                                                                                                                      |
| Demo                            | 0.2.0   | a hosted instance with sample data, reset on a schedule, linked from the site (#682)                                                                                                                       | anyone can try spendid from the site without installing or signing up, and the demo is back to its first state after each reset; version 0.2.0 tagged |
| Basic Android app               |         | `core_dart`, `client_dart`, Drift, Dart outbox, Dart scenario player, every screen of the web client, French, signed APK ([ADR 0013](../decisions/0013-the-basic-android-app-comes-before-offline-web.md)) | the sync scenarios pass in Dart; the released APK does what the web client does, offline included                                                     |
| Offline web                     |         | offline mode shown, conflict screens, SSE, PWA, sync fixtures                                                                                                                                              | offline then reconnection scenario green in Playwright                                                                                                |
| Complete web                    |         | stats, search, attachments, payment methods, exports and group import (both removed in Security fixes until they are rewritten, #630, #631), notifications (activity feed, e-mail, Web Push)               | web feature parity                                                                                                                                    |
| Complete mobile                 |         | what the web client gained in Offline web and Complete web, local notifications, UnifiedPush, background job, QR code scanning, `google` and `foss` variants                                               | mobile feature parity                                                                                                                                 |
| Android distribution            |         | F-Droid or IzzyOnDroid, optional FCM relay                                                                                                                                                                 | an outside person installs the app from a store and uses it                                                                                           |
| Polish and 1.0                  | 1.0     | site and documentation finished, name and domain reserved, load test, accessibility pass                                                                                                                   | v1.0 published                                                                                                                                        |

- **Each phase delivers** the code, its tests, its documentation page and the update of the Bruno collection. The Foundations phase creates the project's `CLAUDE.md` and the `check` skill; the `new-endpoint`, `tests` and `i18n` skills are the playbooks' task.
- **The VitePress site** is created in the Foundations phase and fed in each phase; Polish and 1.0 finishes it.
- **The roadmap page of the site**, `packages/site/docs/{en,fr}/roadmap/index.md`, shows users how far the features are, without dates, versions or technical terms: the state of each step, and what the available one lists. It does not mirror the phases: work that brings no feature (security, refactoring, quality) has no step there. A phase that delivers a feature updates it. This file stays the reference.
- **The fixtures** (splits, balances, sync scenarios) are born in Foundations (splitting, balances) and in Server core and synchronization (sync), and then serve Dart in Basic Android app.
- **Each phase is split into GitHub issues** when entering it, with what the previous phase taught: acceptance criteria, required tests and dependencies on each issue. The closed issues of a phase are the record of what it did.

## Former numbers

Phases had numbers until January 2027. Decision records and closed issues still use them.

| Number | Phase                           |
| ------ | ------------------------------- |
| 0      | Foundations                     |
| 1      | Server core and synchronization |
| 1.5    | Refactoring                     |
| 2      | Online web                      |
| 2.1    | Security fixes                  |
| 2.2    | Security hardening              |
| 2.3    | Demo                            |
| 3      | Basic Android app               |
| 4      | Offline web                     |
| 5      | Complete web                    |
| 6      | Complete mobile                 |
| 7      | Android distribution            |
| 8      | Polish and 1.0                  |

Before [ADR 0013](../decisions/0013-the-basic-android-app-comes-before-offline-web.md), offline web and complete web were phases 3 and 4, and the basic Android app phase 5.
