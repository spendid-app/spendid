# Stack technique

Les versions précises se figent à l'initialisation du dépôt, sur les dernières stables. Les choix marqués « spike » ou « à tester » sont validés en phase 0.

Vue d'ensemble (les flèches pointillées sont facultatives ou asynchrones) :

```mermaid
flowchart LR
  subgraph Clients
    W["Web PWA<br/>Vue, Dexie"]
    M["Mobile Flutter<br/>Drift"]
  end
  subgraph Serveur["Serveur Bun + Hono"]
    API["API /v1 + OpenAPI"]
    AUTH["better-auth"]
    SSE["Flux SSE"]
    JOBS["File de tâches"]
  end
  DB[("PostgreSQL ou SQLite")]
  FS[("Médias sur disque")]
  RELAY["Relais FCM<br/>optionnel"]
  SMTP["SMTP<br/>optionnel"]
  W -->|"mutations, changes, snapshot"| API
  M -->|"mutations, changes, snapshot"| API
  SSE -.->|"groupe changé"| W
  SSE -.->|"groupe changé"| M
  API --> DB
  API --> FS
  AUTH --> DB
  JOBS --> DB
  JOBS -.->|"Web Push"| W
  JOBS -.->|"UnifiedPush"| M
  JOBS -.-> RELAY
  RELAY -.->|"FCM"| M
  JOBS -.-> SMTP
```

### Commun au monorepo

| Couche                      | Choix                                                                              | Note                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Runtime et gestionnaire     | Bun (workspaces `packages/*`)                                                      |                                                                                                                           |
| Langage                     | TypeScript strict                                                                  |                                                                                                                           |
| Lint, format                | oxlint, oxfmt                                                                      |                                                                                                                           |
| Code mort                   | knip                                                                               |                                                                                                                           |
| Génération de clients       | hey-api (TypeScript) + générateur Dart                                             | le client Dart est un point à valider par un spike en phase 0, notamment pour l'union discriminée (`oneOf`) des mutations |
| Workspace Dart              | pub workspaces (Dart 3.6+)                                                         | pour `core_dart` et `client_dart`                                                                                         |
| CI                          | GitHub Actions : lint, format, typecheck, knip, client à jour, tests, build Docker | + Flutter (analyse, tests, APK)                                                                                           |
| Mise à jour des dépendances | Dependabot                                                                         |                                                                                                                           |

### Serveur

| Couche              | Choix                                                                   | Note                                                                                                       |
| ------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Framework           | Hono + `@hono/zod-openapi` (zod v4)                                     | routes → services → repositories                                                                           |
| Base de données     | PostgreSQL 18 (`pg`) et SQLite (`bun:sqlite`), Kysely                   |                                                                                                            |
| Migrations          | Migrator de Kysely avec somme de contrôle                               |                                                                                                            |
| Authentification    | better-auth, plugin `bearer` pour l'appli                               | cookie pour le web, jeton pour Flutter ; sa table utilisateur est la seule, étendue par `additionalFields` |
| Temps réel          | SSE via `streamSSE` de Hono, un flux par utilisateur                    | remplace WebSocket/Hocuspocus ; réglage proxy sans tampon à documenter                                     |
| Tâches de fond      | File de tâches en base (table `jobs`)                                   | e-mails, Web Push, nettoyage ; pas de Redis                                                                |
| E-mail              | nodemailer, SMTP configuré par l'admin, optionnel                       |                                                                                                            |
| Web Push            | `web-push` (VAPID), clés générées au premier démarrage                  | à tester sous Bun                                                                                          |
| Pièces jointes      | volume local, vérification du type par signature, miniatures avec sharp | S3 compatible plus tard                                                                                    |
| Documentation d'API | Scalar sur `/v1/reference`                                              |                                                                                                            |
| Journaux            | LogLayer + LogTape, caviardage                                          |                                                                                                            |
| Tests               | `bun test`, Postgres de test (port 5433)                                |                                                                                                            |

### Web (PWA)

| Couche              | Choix                                                                                        | Note                            |
| ------------------- | -------------------------------------------------------------------------------------------- | ------------------------------- |
| Framework           | Vue 3 (composition), Vite                                                                    |                                 |
| UI, CSS             | Nuxt UI, Tailwind CSS 4, icônes Tabler                                                       |                                 |
| Routage, i18n       | vue-router, vue-i18n (ICU), en-US puis fr-FR                                                 |                                 |
| État                | Pinia + Pinia Colada                                                                         |                                 |
| HTTP                | ofetch + client généré                                                                       |                                 |
| Stockage hors-ligne | IndexedDB via Dexie : copie locale, file d'envoi, curseurs de synchro                        |                                 |
| PWA                 | vite-plugin-pwa (Workbox) : cache de l'appli, Web Push                                       |                                 |
| Graphiques          | vue-chartjs (Chart.js)                                                                       | stats par catégorie et par mois |
| QR code             | `qrcode` pour l'invitation                                                                   |                                 |
| Tests               | Vitest, Vue Test Utils, msw, fake-indexeddb, jsdom ; Playwright pour 3 parcours bout en bout |                                 |

### Mobile (Flutter, Android)

| Couche                      | Choix                                                                                                                | Note                                    |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Framework                   | Flutter stable, Dart                                                                                                 |                                         |
| État                        | Riverpod avec générateur                                                                                             |                                         |
| Navigation                  | go\_router                                                                                                           |                                         |
| Base locale et file d'envoi | Drift (SQLite)                                                                                                       |                                         |
| HTTP                        | dio + client généré depuis l'OpenAPI                                                                                 |                                         |
| Jeton de session            | flutter\_secure\_storage                                                                                             |                                         |
| SSE                         | flux HTTP avec reconnexion                                                                                           |                                         |
| Synchro en arrière-plan     | workmanager + connectivity\_plus                                                                                     |                                         |
| i18n                        | slang                                                                                                                |                                         |
| Graphiques, couleurs        | fl\_chart, dynamic\_color                                                                                            |                                         |
| Photos                      | image\_picker, compression avant envoi                                                                               |                                         |
| Notifications               | flutter\_local\_notifications ; `unifiedpush` (toutes variantes) ; firebase\_messaging (variante `google` seulement) |                                         |
| Variantes Android           | `google` et `foss`                                                                                                   | F-Droid refuse les bibliothèques Google |
| Lint, tests                 | very\_good\_analysis, flutter\_test, mocktail, tests golden                                                          |                                         |

### Site et documentation

| Couche             | Choix                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Site vitrine + doc | VitePress, un seul site, pages d'accueil personnalisées, recherche locale, en/fr, diagrammes Mermaid (vitepress-plugin-mermaid) |
| Référence d'API    | Scalar servi par le serveur, lien depuis la doc                                                                                 |
