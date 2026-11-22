# Arborescence du monorepo

Un seul dépôt, deux outils : Bun pour tout le TypeScript (`packages/*`) et les workspaces pub de Dart pour les paquets Dart. Les deux se rejoignent par l'OpenAPI et par des jeux de tests JSON communs.

```text
spendid/
├─ .claude/                 CLAUDE.md, hooks, skills (check, i18n, new-endpoint, tests)
├─ .github/workflows/       quality, tests, build, release-android, docs
├─ bruno/spendid/           collection de requêtes, tenue à jour avec l'API
├─ docs/dev/               plan (la référence), architecture, ADR, playbooks, glossaire
├─ docker/                  Dockerfile, compose.yaml, compose.test.yaml, minimal.env, complete.env
├─ package.json             workspaces Bun, scripts lint/format/typecheck/knip
├─ pubspec.yaml             workspace Dart (core_dart, client_dart, mobile)
├─ knip.json, .oxlintrc.json, .oxfmtrc.json
└─ packages/
   ├─ server/               API, auth, synchro, temps réel, tâches
   │  ├─ migrations/        0001_init.ts, 0002_….ts (Kysely)
   │  ├─ src/
   │  │  ├─ routes/         groups, expenses, balances, sync, invitations, attachments, push, admin…
   │  │  ├─ services/       un par domaine (groups, expenses, sync, settlement, push, mail…)
   │  │  ├─ repositories/   Kysely
   │  │  ├─ models/         schémas zod
   │  │  ├─ middlewares/    authentication, group-member, require-group-role, route-logger
   │  │  ├─ realtime/       flux SSE par utilisateur (multiplexe ses groupes)
   │  │  ├─ jobs/           file en base : notifications, purge des tombstones et des mutations appliquées, groupes vides, comptes supprimés
   │  │  ├─ push/           fournisseurs webpush, unifiedpush, fcm (via relais)
   │  │  ├─ storage/        pièces jointes sur disque
   │  │  ├─ utils/          vars.ts, errors.ts, openapi.ts, logger.ts
   │  │  └─ dev/            seed, export-openapi
   │  └─ tests/
   ├─ web/                  Vue 3 + Nuxt UI, PWA
   │  └─ src/
   │     ├─ components/     groups, expenses, balances, settle, stats, members, settings, auth
   │     ├─ composables/    useOnline, useSync, useCurrencyFormat…
   │     ├─ stores/         Pinia
   │     ├─ sync/           base Dexie, file d'envoi, curseurs, SSE
   │     ├─ router/, services/, locales/, assets/, __tests__/
   ├─ core/                 TypeScript pur, sans dépendance, importé par le serveur et le web
   │  └─ src/
   │     ├─ money/          devises ISO 4217, exposants, formatage, arrondi
   │     ├─ splits/         calcul des parts (égale, parts, montants, pourcentages)
   │     └─ settlement/     soldes et plan de remboursement
   ├─ shared/               constantes et types communs au serveur et au web
   │  └─ src/
   │     └─ constants/      limites par défaut (réglables par `LIMIT_*`), longueurs de champs, plafonds des poids…
   ├─ fixtures/             jeux de tests JSON communs TS et Dart (splits, soldes, synchro)
   ├─ client/               client TypeScript généré (openapi.json + src/)
   ├─ client_dart/          client Dart généré depuis le même openapi.json
   ├─ core_dart/            les mêmes algorithmes que core, en Dart, testés sur fixtures/
   ├─ mobile/               application Flutter
   │  ├─ lib/
   │  │  ├─ core/           network, database (Drift), sync, auth, push, l10n
   │  │  ├─ features/       auth, groups, expenses, balances, settle, stats, join, settings
   │  │  └─ widgets/
   │  ├─ android/           variantes google et foss
   │  └─ test/, integration_test/
   ├─ push-relay/           petit service Hono optionnel qui détient la clé FCM (phase tardive)
   └─ site/                 VitePress : accueil, documentation, installation, références
      └─ docs/{en,fr}/
```

**Règles de dépendance**

- `shared` ne dépend de rien du serveur ni du web. `server` et `web` dépendent de `shared` et de `client`.
- Toute modification de l'API régénère `client` et `client_dart` ; la CI échoue si l'un des deux est en retard.
- `core` et `core_dart` sont deux implémentations voulues (le mobile calcule hors-ligne, pour l'affichage) ; elles ne s'accordent que par `fixtures/` : un cas ajouté là est testé des deux côtés. Le serveur reste la source de vérité des valeurs stockées.
- `push-relay` est déployé séparément de l'image principale ; l'image `spendid` n'en dépend pas.

Dépendances entre paquets (les flèches pointillées sont des fichiers produits ou partagés, pas des imports) :

```mermaid
flowchart TD
  shared --> server
  shared --> web
  core --> server
  core --> web
  client --> web
  client --> server
  core_dart --> mobile
  client_dart --> mobile
  server -.->|"openapi.json"| client
  server -.->|"openapi.json"| client_dart
  fixtures -.->|"cas communs"| core
  fixtures -.->|"cas communs"| core_dart
  site["site (VitePress)"]
  relay["push-relay (déployé à part)"]
```
