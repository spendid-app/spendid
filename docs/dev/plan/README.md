# spendid: design plan

Reference for all agents and contributors. Any deviation goes through an ADR (`docs/dev/decisions/`).

## Where to read what

| File                                       | Content                                             |
| ------------------------------------------ | --------------------------------------------------- |
| [analyse.md](analyse.md)                   | analysis of existing projects (context, background) |
| [stack.md](stack.md)                       | technical choices per layer                         |
| [monorepo.md](monorepo.md)                 | layout and dependency rules                         |
| [fonctionnel.md](fonctionnel.md)           | navigation, screens, business rules                 |
| [donnees-api.md](donnees-api.md)           | data model, routes, PostgreSQL and SQLite           |
| [schema.sql](schema.sql)                   | reference SQL schema (PostgreSQL 18)                |
| [openapi.yaml](openapi.yaml)               | API sketch (OpenAPI 3.1)                            |
| [synchronisation.md](synchronisation.md)   | offline synchronization protocol                    |
| [points-complexes.md](points-complexes.md) | hard problems and ways to solve them                |
| [tests.md](tests.md)                       | testing strategy                                    |
| [securite.md](securite.md)                 | threat model, authentication, privacy               |
| [exploitation.md](exploitation.md)         | environment variables, deployment, backup           |
| [gouvernance.md](gouvernance.md)           | working rules for agents and humans                 |
| [roadmap.md](roadmap.md)                   | phases, gates and tasks of phases 0 and 1           |

## Guiding principles

1. **The server is the source of truth.** It validates, computes the shares (largest remainder), assigns `rev` and `seq`, and is authoritative for balances. Clients send intents (input entries) and only compute locally to display data offline; on synchronization, the server's values replace their estimates.
2. **One currency per group, no conversion.** All amounts are integers in minor units, in the group's currency.
3. **UUIDv7 identifiers created by the client**: creating data offline requires nothing from the server.
4. **Tasks live in GitHub issues**, nowhere else.

## Field vocabulary

The API uses camelCase, the database uses snake_case; names are identical except for this table.

| Concept                     | Database                                                  | API                                                       |
| --------------------------- | --------------------------------------------------------- | --------------------------------------------------------- |
| Group                       | `groups.title`, `groups.currency`                         | `title`, `currencyCode`                                   |
| Expense: type, amount, date | `type` (`expense`, `reimbursement`), `amount`, `spent_at` | `type`, `amountMinor`, `date`                             |
| Split method                | `split_method`                                            | `splitMethod`: `even`, `shares`, `amounts`, `percentages` |
| Free text                   | `description` (group and expense)                         | `description`                                             |
| Computed share              | `expense_shares.amount`                                   | `shareMinor` (response only)                              |
| Split inputs                | `expense_shares.weight`                                   | `weight`, `basisPoints` or `amountMinor` (`ShareInput`)   |

## Vision and decisions

spendid is a free, open-source (AGPL-3.0), self-hostable alternative to Tricount: same workflow (group, expenses, balances, settlements), without the bunq integration.

| Topic            | Decision                                                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mobile           | Native Flutter, Android published. iOS prepared but not published (no Mac or Apple account)                                                          |
| Web              | Vue 3 + Nuxt UI, installable as a PWA                                                                                                                |
| Accounts         | Required. Group participants can exist without an account (added by name, linked later)                                                              |
| Offline          | Offline writes with an outbox and a per-group change log (server is the master)                                                                      |
| Splitting        | Multiple payers; even, by shares, by amounts, by percentages                                                                                         |
| Currencies       | A single currency per group, chosen at creation                                                                                                      |
| Hosting          | Self-hosting first (Docker Compose, PostgreSQL or SQLite). Public instance not excluded, not targeted. A single server instance per deployment in v1 |
| Notifications    | Activity feed, optional e-mail via SMTP, Web Push. Then UnifiedPush, then FCM through an optional relay operated by the project                      |
| Real time        | SSE: one stream per user, which signals "group X changed" and triggers a synchronization                                                             |
| Attachments      | Photos on a local volume of the server, limits set by the admin                                                                                      |
| Export           | CSV of a group, JSON export of a group (re-importable), JSON export of the account data. No PDF in v1                                                |
| Authentication   | E-mail and password. Registration open, invitation-only or closed (admin setting). No OIDC in v1                                                     |
| Invitation link  | Single, non-expiring, revocable and regenerable                                                                                                      |
| License and site | AGPL-3.0. Showcase site and documentation: a single VitePress site in the monorepo                                                                   |

**Non-goals**: advertising, analytics, tracking, mandatory dependency on a third-party service.

**Out of scope for now**: currency conversion, bank integration, features absent from Tricount, published iOS, OIDC, PDF, local-first with CRDTs, native push notifications in v1.

Name and domain "spendid": not reserved, to be handled before phase 8. No particular visual identity in v1. Translations: files in the repository first, a tool such as Crowdin when a third language arrives. Account profile photo in v1.
