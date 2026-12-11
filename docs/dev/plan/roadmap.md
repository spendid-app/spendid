# Roadmap

Nine phases and a refactoring one, 1.5, each closed by a gate to pass before the next. The spikes (Dart client, databases, Web Push under Bun, SSE behind a proxy) are in phase 0.

| Phase                  | Content                                                                                                                                                 | Gate                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 0 Foundations          | monorepo, governance, money algorithms in TypeScript, skeletons, CI, spikes (Dart client, two databases, Web Push under Bun, SSE behind a proxy)        | `check` green locally and in CI; spike decisions in the plan |
| 1 Server core and sync | accounts, groups, expenses, media, log, mutations, SSE, exports, sync scenarios                                                                         | demo instance drivable by Bruno; sync scenarios green        |
| 1.5 Refactoring        | what the architecture review found, before the web client: contract, route policy, group writes, server composition, repository conventions (#256)      | all its issues closed; behavior and API unchanged            |
| 2 Online web           | auth, groups, participants, expenses, balances, reimbursements, invitation, without offline: a vertical slice that validates the API with a real client | a group can be run end to end from the browser               |
| 3 Offline web          | Dexie, outbox, synchronization, SSE, conflicts, PWA, sync fixtures                                                                                      | offline then reconnection scenario green in Playwright       |
| 4 Complete web         | stats, search, attachments, payment methods, exports, notifications (activity feed, e-mail, Web Push)                                                   | web feature parity                                           |
| 5 Mobile: core         | `core_dart`, `client_dart`, Drift, Dart outbox, Dart scenario player                                                                                    | the sync scenarios pass in Dart                              |
| 6 Complete mobile      | screens, photos, local notifications, UnifiedPush, background job, `google` and `foss` variants                                                         | mobile feature parity                                        |
| 7 Android distribution | signed APK, F-Droid or IzzyOnDroid, optional FCM relay                                                                                                  | an outside person installs and uses the app                  |
| 8 Polish and v1        | site and documentation finished, name and domain reserved, load test, accessibility pass                                                                | v1.0 published                                               |

- **Each phase delivers** the code, its tests, its documentation page and the update of the Bruno collection. Phase 0 creates the project's `CLAUDE.md` and the `check` skill; the `new-endpoint`, `tests` and `i18n` skills are the playbooks' task.
- **The VitePress site** is created in phase 0 and fed in each phase; phase 8 finishes it.
- **The fixtures** (splits, balances, sync scenarios) are born in phase 0 (splitting, balances) and in phase 1 (sync), and then serve Dart in phase 5.
- **Each phase is split into GitHub issues** when entering it, with what the previous phase taught: acceptance criteria, required tests and dependencies on each issue. The closed issues of a phase are the record of what it did.
