---
pageClass: architecture-page
---

# Architecture

Cette page décrit ce que le dépôt contient aujourd’hui. La destination du projet est écrite dans le
[plan de conception](https://github.com/spendid-app/spendid/tree/main/docs/dev/plan), en anglais.

## Vue d’ensemble

spendid, c’est un serveur et ses clients. Le serveur fait foi : un client envoie ce que l’utilisateur veut faire, le
serveur le vérifie et inscrit chaque écriture dans un journal numéroté par groupe.

Un seul processus, et une seule image de conteneur, sert l’API et l’application web. Il range les données dans
PostgreSQL ou SQLite et les photos dans un dossier. Il n’a besoin d’aucun service tiers : un serveur SMTP est
facultatif, pour les e-mails.

L’application web est le seul client utilisable. L’application Android est un squelette qui affiche son nom.

## Paquets

Le dépôt est un monorepo : les paquets TypeScript forment un workspace Bun, les paquets Dart un workspace pub.

| Paquet        | Ce qu’il contient                                                                           |
| ------------- | ------------------------------------------------------------------------------------------- |
| `shared`      | Constantes, limites, codes d’erreur et types communs au serveur et aux clients              |
| `core`        | Règles métier sans entrée ni sortie : argent, répartitions, soldes et plan de remboursement |
| `fixtures`    | Cas que les règles métier en TypeScript et en Dart doivent toutes deux respecter            |
| `server`      | L’API, le stockage, les tâches de fond et la distribution de l’application web              |
| `client`      | Client TypeScript de l’API, généré depuis son document OpenAPI                              |
| `web`         | L’application web                                                                           |
| `e2e`         | Parcours de l’application web dans un navigateur, face à un serveur lancé                   |
| `site`        | Ce site de documentation                                                                    |
| `core_dart`   | Pendant Dart de `core`, pas encore écrit : il ne fait que charger et valider les fixtures   |
| `client_dart` | Client Dart de l’API, généré depuis son document OpenAPI                                    |
| `mobile`      | L’application Android, un squelette                                                         |

`core` ne dépend que de `shared`. Le serveur et l’application web utilisent tous deux `core`, pour calculer les mêmes
parts et les mêmes soldes.

## Serveur

Le serveur tourne sur Bun, avec Hono. Une requête traverse trois couches : une route déclare qui peut l’appeler et ce
qu’elle accepte, un service applique les règles métier et ouvre la transaction, un dépôt de données (repository)
exécute les requêtes. Le SQL qui diffère entre PostgreSQL et SQLite est isolé, et la base de données migre au démarrage
du serveur.

Les routes sont décrites par des schémas zod, qui valident les requêtes et donnent le document OpenAPI. Les deux clients
de l’API sont générés depuis ce document : voir la [référence de l’API](../api/reference).

- **Comptes** : adresse e-mail et mot de passe, avec better-auth. Un navigateur garde sa session dans un cookie.
- **Photos** : reconnues à leur contenu, puis réencodées en WebP, sans leurs métadonnées.
- **Moyens de paiement** : chiffrés dans la base de données.
- **Événements en direct** : `GET /events` signale à un client connecté qu’un groupe a changé (Server-Sent Events). Les
  flux sont gardés en mémoire : cela fonctionne avec une seule instance du serveur.
- **Tâches de fond** : elles attendent dans une table de la base de données. Chaque jour, elles purgent les anciennes
  données, suppriment les fichiers que plus rien n’utilise, les comptes dont le délai de suppression est passé et les
  groupes restés vides.

L’API couvre plus que ce que montre l’application web : les photos de reçus et les moyens de paiement
n’ont pas encore d’écran. Les exports d’un groupe et d’un compte, et l’import d’un groupe, viendront dans une version
ultérieure.

## Données

Un groupe a des participants, des catégories et des dépenses. Un participant n’a pas besoin de compte : une adhésion
(membership) lie un compte à un groupe, et à l’un de ses participants ou à aucun.

Une dépense, ou un remboursement, a des payeurs et des parts, parmi les participants. Elle se répartit à parts égales,
en parts, en montants ou en pourcentages. Les montants sont des entiers en unités mineures, comme les centimes.

Chaque écriture d’un groupe ajoute une entrée au journal de ce groupe, avec le numéro suivant. Les clients rattrapent
leur retard à partir de ce journal, et l’activité d’un groupe en est tirée.

## Application web

L’application web est une application monopage (SPA) en Vue, servie par le serveur. Elle garde dans le navigateur une
copie de chaque groupe qu’elle ouvre (IndexedDB, avec Dexie). Les écrans d’un groupe lisent le groupe dans cette seule
copie, et calculent eux-mêmes les soldes et le plan de remboursement, avec `core`.

Une modification est d’abord écrite dans une file d’envoi du navigateur, l’outbox, et s’affiche aussitôt, que le serveur
soit joignable ou non. L’application elle-même n’est pas installable, et il faut le serveur pour la charger.

## Synchronisation

Un groupe est synchronisé à son ouverture, quand la fenêtre reprend le focus et après chaque modification :

1. Les modifications en attente dans la file d’envoi partent par lots. Le serveur répond à chacune : `applied`,
   `conflict` quand un autre membre a modifié la même chose, ou `rejected` quand elle enfreint une règle. Une
   modification envoyée deux fois n’est appliquée qu’une fois.
2. La copie rattrape ensuite son retard : un instantané complet du groupe quand le navigateur n’en a aucun, puis les
   entrées du journal après le dernier numéro qu’elle détient. Elle le fait même quand le serveur échoue sur un lot
   entier, dont les modifications restent dans la file d’envoi.

Une modification refusée ou en conflit est signalée, et la version du serveur s’affiche. Les modifications en attente
dans tous les groupes partent aussi à l’ouverture de l’application, au retour du réseau et quand la fenêtre s’affiche de
nouveau. La déconnexion supprime la copie, et demande d’abord confirmation quand des modifications seraient perdues avec
elle.

L’application web n’écoute pas encore les événements en direct : les modifications d’un autre membre apparaissent à la
synchronisation suivante.

## Dépendances directes

Les paquets que nomment les fichiers `package.json` et `pubspec.yaml` du dépôt. Leurs versions exactes sont dans ces
fichiers.

### Environnements d’exécution et bases de données

| Nom        | Rôle ici                                                                  | Liens                                                     |
| ---------- | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| Bun        | Exécute le serveur, les scripts et les tests, et installe les paquets     | [Site](https://bun.sh)                                    |
| Node.js    | Exécute les tests de mutation de `core`                                   | [Site](https://nodejs.org)                                |
| PostgreSQL | Base de données du serveur, celle recommandée                             | [Site](https://www.postgresql.org)                        |
| SQLite     | Base de données d’une petite instance, avec le pilote de Bun              | [Site](https://sqlite.org)                                |
| Flutter    | Framework de l’application Android, avec le langage Dart des paquets Dart | [Flutter](https://flutter.dev) · [Dart](https://dart.dev) |

### Serveur

| Nom                           | Rôle ici                                                            | Liens                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `hono`                        | Framework HTTP                                                      | [Site](https://hono.dev) · [npm](https://www.npmjs.com/package/hono)                                    |
| `@hono/bun`                   | Fait tourner Hono sur Bun                                           | [Site](https://hono.dev) · [npm](https://www.npmjs.com/package/@hono/bun)                               |
| `@hono/zod-openapi`           | Routes décrites par des schémas zod, et OpenAPI                     | [GitHub](https://github.com/honojs/middleware) · [npm](https://www.npmjs.com/package/@hono/zod-openapi) |
| `zod`                         | Validation des données, aussi dans l’application web et les clients | [Site](https://zod.dev) · [npm](https://www.npmjs.com/package/zod)                                      |
| `better-auth`                 | Comptes et sessions                                                 | [Site](https://better-auth.com) · [npm](https://www.npmjs.com/package/better-auth)                      |
| `@better-auth/core`           | Cœur de better-auth, pour normaliser les adresses IP                | [Site](https://better-auth.com) · [npm](https://www.npmjs.com/package/@better-auth/core)                |
| `kysely`                      | Requêtes SQL typées et migrations                                   | [Site](https://kysely.dev) · [npm](https://www.npmjs.com/package/kysely)                                |
| `pg`                          | Pilote PostgreSQL                                                   | [GitHub](https://github.com/brianc/node-postgres) · [npm](https://www.npmjs.com/package/pg)             |
| `sharp`                       | Réencode les photos envoyées                                        | [Site](https://sharp.pixelplumbing.com) · [npm](https://www.npmjs.com/package/sharp)                    |
| `nodemailer`                  | Envoie les e-mails                                                  | [Site](https://nodemailer.com) · [npm](https://www.npmjs.com/package/nodemailer)                        |
| `web-push`                    | Web Push, préparé : aucune notification n’est encore envoyée        | [GitHub](https://github.com/web-push-libs/web-push) · [npm](https://www.npmjs.com/package/web-push)     |
| `loglayer`                    | Interface de journalisation                                         | [Site](https://loglayer.dev) · [npm](https://www.npmjs.com/package/loglayer)                            |
| `@logtape/logtape`            | Écrit les logs                                                      | [Site](https://logtape.org) · [npm](https://www.npmjs.com/package/@logtape/logtape)                     |
| `@logtape/redaction`          | Masque les champs sensibles dans les logs                           | [Site](https://logtape.org) · [npm](https://www.npmjs.com/package/@logtape/redaction)                   |
| `@loglayer/transport-logtape` | Relie loglayer à LogTape                                            | [Site](https://loglayer.dev) · [npm](https://www.npmjs.com/package/@loglayer/transport-logtape)         |

### Application web

| Nom                           | Rôle ici                                              | Liens                                                                                                                              |
| ----------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `vue`                         | Framework d’interface, aussi celui de ce site         | [Site](https://vuejs.org) · [npm](https://www.npmjs.com/package/vue)                                                               |
| `vue-router`                  | Pages et adresses                                     | [Site](https://router.vuejs.org) · [npm](https://www.npmjs.com/package/vue-router)                                                 |
| `vue-i18n`                    | Traductions                                           | [GitHub](https://github.com/intlify/vue-i18n) · [npm](https://www.npmjs.com/package/vue-i18n)                                      |
| `intl-messageformat`          | Lit les messages ICU des traductions                  | [Site](https://formatjs.github.io) · [npm](https://www.npmjs.com/package/intl-messageformat)                                       |
| `pinia`                       | État partagé entre les écrans                         | [Site](https://pinia.vuejs.org) · [npm](https://www.npmjs.com/package/pinia)                                                       |
| `@pinia/colada`               | Requêtes au serveur et leur cache                     | [Site](https://pinia-colada.esm.dev) · [npm](https://www.npmjs.com/package/@pinia/colada)                                          |
| `@nuxt/ui`                    | Composants d’interface                                | [Site](https://ui.nuxt.com) · [npm](https://www.npmjs.com/package/@nuxt/ui)                                                        |
| `@internationalized/date`     | Jours du champ date et de son calendrier              | [GitHub](https://github.com/adobe/react-spectrum) · [npm](https://www.npmjs.com/package/@internationalized/date)                   |
| `tailwindcss`                 | Styles                                                | [Site](https://tailwindcss.com) · [npm](https://www.npmjs.com/package/tailwindcss)                                                 |
| `@iconify/vue`                | Dessine les icônes                                    | [Site](https://iconify.design) · [npm](https://www.npmjs.com/package/@iconify/vue)                                                 |
| `@iconify-json/tabler`        | Icônes Tabler                                         | [Site](https://icon-sets.iconify.design/tabler/) · [npm](https://www.npmjs.com/package/@iconify-json/tabler)                       |
| `dexie`                       | Copie locale et file d’envoi, dans IndexedDB          | [Site](https://dexie.org) · [npm](https://www.npmjs.com/package/dexie)                                                             |
| `uuid`                        | Identifiants créés dans le navigateur                 | [GitHub](https://github.com/uuidjs/uuid) · [npm](https://www.npmjs.com/package/uuid)                                               |
| `@tanstack/vue-virtual`       | Ne dessine que les lignes visibles des longues listes | [Site](https://tanstack.com/virtual) · [npm](https://www.npmjs.com/package/@tanstack/vue-virtual)                                  |
| `@vueuse/core`                | Utilitaires pour Vue                                  | [GitHub](https://github.com/vueuse/vueuse) · [npm](https://www.npmjs.com/package/@vueuse/core)                                     |
| `es-toolkit`                  | Utilitaires JavaScript                                | [Site](https://es-toolkit.dev) · [npm](https://www.npmjs.com/package/es-toolkit)                                                   |
| `emojibase-data`              | Emojis du sélecteur d’emojis                          | [GitHub](https://github.com/milesj/emojibase) · [npm](https://www.npmjs.com/package/emojibase-data)                                |
| `country-flag-emoji-polyfill` | Emojis de drapeaux là où le système n’en a pas        | [GitHub](https://github.com/talkjs/country-flag-emoji-polyfill) · [npm](https://www.npmjs.com/package/country-flag-emoji-polyfill) |
| `qrcode`                      | code QR d’un lien d’invitation                        | [GitHub](https://github.com/soldair/node-qrcode) · [npm](https://www.npmjs.com/package/qrcode)                                     |

### Clients de l’API

| Nom                   | Rôle ici                           | Liens                                                                                  |
| --------------------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| `ofetch`              | Requêtes HTTP du client TypeScript | [GitHub](https://github.com/unjs/ofetch) · [npm](https://www.npmjs.com/package/ofetch) |
| `@hey-api/openapi-ts` | Génère le client TypeScript        | [Site](https://heyapi.dev) · [npm](https://www.npmjs.com/package/@hey-api/openapi-ts)  |
| `dio`                 | Requêtes HTTP du client Dart       | [pub.dev](https://pub.dev/packages/dio)                                                |
| `swagger_parser`      | Génère le client Dart              | [pub.dev](https://pub.dev/packages/swagger_parser)                                     |

### Construction et qualité du code

| Nom                                  | Rôle ici                                               | Liens                                                                                                             |
| ------------------------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `typescript`                         | Langage et vérification des types                      | [Site](https://www.typescriptlang.org) · [npm](https://www.npmjs.com/package/typescript)                          |
| `vite`                               | Construit l’application web                            | [Site](https://vite.dev) · [npm](https://www.npmjs.com/package/vite)                                              |
| `@vitejs/plugin-vue`                 | Fichiers Vue dans Vite                                 | [GitHub](https://github.com/vitejs/vite-plugin-vue) · [npm](https://www.npmjs.com/package/@vitejs/plugin-vue)     |
| `vue-tsc`                            | Vérification des types des fichiers Vue                | [GitHub](https://github.com/vuejs/language-tools) · [npm](https://www.npmjs.com/package/vue-tsc)                  |
| `oxlint`                             | Lint                                                   | [Site](https://oxc.rs/docs/guide/usage/linter) · [npm](https://www.npmjs.com/package/oxlint)                      |
| `oxlint-tsgolint`                    | Règles de lint qui ont besoin des types                | [GitHub](https://github.com/oxc-project/tsgolint) · [npm](https://www.npmjs.com/package/oxlint-tsgolint)          |
| `oxfmt`                              | Formatage                                              | [Site](https://oxc.rs/docs/guide/usage/formatter) · [npm](https://www.npmjs.com/package/oxfmt)                    |
| `flutter_lints`                      | Règles de lint des paquets Dart                        | [pub.dev](https://pub.dev/packages/flutter_lints)                                                                 |
| `knip`                               | Trouve les fichiers, exports et dépendances inutilisés | [Site](https://knip.dev) · [npm](https://www.npmjs.com/package/knip)                                              |
| `marked`                             | Lit le Markdown dans les vérifications du dépôt        | [Site](https://marked.js.org) · [npm](https://www.npmjs.com/package/marked)                                       |
| `@formatjs/icu-messageformat-parser` | Analyse les messages dans les vérifications du dépôt   | [Site](https://formatjs.github.io) · [npm](https://www.npmjs.com/package/@formatjs/icu-messageformat-parser)      |
| `github-slugger`                     | Calcule les ancres des titres, pour vérifier les liens | [GitHub](https://github.com/Flet/github-slugger) · [npm](https://www.npmjs.com/package/github-slugger)            |
| `@types/bun`                         | Types de Bun                                           | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/bun)    |
| `@types/node`                        | Types de Node.js                                       | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/node)   |
| `@types/pg`                          | Types de `pg`                                          | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/pg)     |
| `@types/qrcode`                      | Types de `qrcode`                                      | [GitHub](https://github.com/DefinitelyTyped/DefinitelyTyped) · [npm](https://www.npmjs.com/package/@types/qrcode) |

### Tests

Le serveur et `core` utilisent le lanceur de tests de Bun.

| Nom                            | Rôle ici                                                          | Liens                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `vitest`                       | Lanceur de tests de l’application web                             | [Site](https://vitest.dev) · [npm](https://www.npmjs.com/package/vitest)                                                     |
| `@vue/test-utils`              | Monte les composants Vue dans les tests                           | [GitHub](https://github.com/vuejs/test-utils) · [npm](https://www.npmjs.com/package/@vue/test-utils)                         |
| `jsdom`                        | Environnement de navigateur des tests web                         | [GitHub](https://github.com/jsdom/jsdom) · [npm](https://www.npmjs.com/package/jsdom)                                        |
| `fake-indexeddb`               | IndexedDB en mémoire                                              | [GitHub](https://github.com/dumbmatter/fakeIndexedDB) · [npm](https://www.npmjs.com/package/fake-indexeddb)                  |
| `msw`                          | Fausse API des tests web                                          | [Site](https://mswjs.io) · [npm](https://www.npmjs.com/package/msw)                                                          |
| `playwright`                   | Pilote le navigateur des parcours et de certains tests du serveur | [Site](https://playwright.dev) · [npm](https://www.npmjs.com/package/playwright)                                             |
| `@axe-core/playwright`         | Vérifications d’accessibilité des parcours                        | [GitHub](https://github.com/dequelabs/axe-core-npm) · [npm](https://www.npmjs.com/package/@axe-core/playwright)              |
| `fast-check`                   | Tests de propriétés avec des valeurs générées                     | [Site](https://fast-check.dev) · [npm](https://www.npmjs.com/package/fast-check)                                             |
| `ajv`                          | Valide les fixtures contre leurs schémas JSON                     | [Site](https://ajv.js.org) · [npm](https://www.npmjs.com/package/ajv)                                                        |
| `@stryker-mutator/core`        | Tests de mutation de `core`                                       | [Site](https://stryker-mutator.io) · [npm](https://www.npmjs.com/package/@stryker-mutator/core)                              |
| `@hughescr/stryker-bun-runner` | Exécute les tests de mutation avec Bun                            | [GitHub](https://github.com/hughescr/stryker-bun-runner) · [npm](https://www.npmjs.com/package/@hughescr/stryker-bun-runner) |
| `test`                         | Lanceur de tests des paquets Dart                                 | [pub.dev](https://pub.dev/packages/test)                                                                                     |

### Site de documentation

| Nom                     | Rôle ici          | Liens                                                                                                        |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `vitepress`             | Construit ce site | [Site](https://vitepress.dev) · [npm](https://www.npmjs.com/package/vitepress)                               |
| `@scalar/api-reference` | Explorateur d’API | [GitHub](https://github.com/scalar/scalar) · [npm](https://www.npmjs.com/package/@scalar/api-reference)      |
| `@iconify-json/lucide`  | Icônes Lucide     | [Site](https://icon-sets.iconify.design/lucide/) · [npm](https://www.npmjs.com/package/@iconify-json/lucide) |

### Images de conteneur

| Nom        | Rôle ici                                       | Liens                                           |
| ---------- | ---------------------------------------------- | ----------------------------------------------- |
| `oven/bun` | Base de l’image de spendid                     | [Docker Hub](https://hub.docker.com/r/oven/bun) |
| `postgres` | Base de données du fichier Compose PostgreSQL  | [Docker Hub](https://hub.docker.com/_/postgres) |
| `caddy`    | Test des événements en direct derrière Caddy   | [Docker Hub](https://hub.docker.com/_/caddy)    |
| `nginx`    | Test des événements en direct derrière nginx   | [Docker Hub](https://hub.docker.com/_/nginx)    |
| `traefik`  | Test des événements en direct derrière Traefik | [Docker Hub](https://hub.docker.com/_/traefik)  |

### GitHub Actions

| Nom                       | Rôle ici                                   | Liens                                                |
| ------------------------- | ------------------------------------------ | ---------------------------------------------------- |
| `actions/checkout`        | Récupère le dépôt                          | [GitHub](https://github.com/actions/checkout)        |
| `actions/cache`           | Conserve des fichiers entre les exécutions | [GitHub](https://github.com/actions/cache)           |
| `actions/upload-artifact` | Conserve les fichiers d’une exécution      | [GitHub](https://github.com/actions/upload-artifact) |
| `actions/setup-node`      | Installe Node.js                           | [GitHub](https://github.com/actions/setup-node)      |
| `oven-sh/setup-bun`       | Installe Bun                               | [GitHub](https://github.com/oven-sh/setup-bun)       |
