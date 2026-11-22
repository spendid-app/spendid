# Modèle de données et API

Trois idées structurent le modèle : les identifiants sont des UUID v7 créés par le client (la création hors-ligne est donc possible), les montants sont des entiers en unités mineures, et chaque écriture dans un groupe laisse une ligne dans un journal numéroté par groupe. Le serveur est la source de vérité : il valide, calcule les parts, attribue `rev` et `seq` ; les clients n'envoient que des intentions.

```mermaid
erDiagram
  users ||--o{ memberships : "est membre"
  groups ||--o{ memberships : "a des membres"
  groups ||--o{ participants : "contient"
  participants ||--o| memberships : "est lié à"
  groups ||--o{ categories : "définit"
  groups ||--o{ expenses : "contient"
  categories ||--o{ expenses : "classe"
  expenses ||--|{ expense_payers : "payée par"
  expenses ||--|{ expense_shares : "répartie entre"
  participants ||--o{ expense_payers : "paie"
  participants ||--o{ expense_shares : "doit"
  expenses ||--o{ media : "a des photos"
  groups ||--o{ change_log : "journalise"
  groups ||--o{ applied_mutations : "mémorise"
  users ||--o{ devices : "possède"
  users ||--o{ payment_methods : "possède"
```

### Contraintes de calcul et de rétention

- **Soldes côté serveur** par agrégat SQL (somme payée moins somme due par participant), sans charger les dépenses, pour `GET /v1/groups/:id/balances`.
- **Suppression de compte différée.** `users.deletion_requested_at` ; une reconnexion avant le délai l'annule ; une tâche purge après 30 jours.
- **Groupes vides.** Une tâche supprime les groupes sans aucun compte membre après 30 jours.

### Routes

| Route                                                                                                            | Usage                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth/*`                                                                                                        | servi par better-auth et documenté à part : inscription, connexion, session, jeton bearer                                                                                                     |
| `GET /v1/server`                                                                                                 | version, mode d'inscription, fournisseurs push, limites effectives                                                                                                                            |
| `GET, POST /v1/groups` ; `GET, DELETE /v1/groups/:id`                                                            | liste (paginée), création avec UUID client, lecture, suppression logique (owner). Les modifications passent par les mutations. Groupe supprimé : 410 `group_deleted` pour les anciens membres |
| `GET /v1/invitations/:token` ; `POST /v1/invitations/:token/join`                                                | aperçu du groupe, puis rejoindre en choisissant un participant ou en en créant un                                                                                                             |
| `POST /v1/groups/:id/invitation/regenerate`                                                                      | révoque le lien et en crée un autre (rôle owner)                                                                                                                                              |
| `POST /v1/groups/:id/leave` ; `POST /v1/groups/:id/transfer-ownership` ; `DELETE /v1/groups/:id/members/:userId` | quitter, transférer la propriété, retirer un compte (owner) ; en ligne seulement                                                                                                              |
| GET `/v1/groups/:id/participants`, `/categories`                                                                 | lecture ; les écritures passent par mutations                                                                                                                                                 |
| `POST /v1/groups/:id/mutations`                                                                                  | lot ordonné (50 au plus) d'écritures de la file d'envoi (groupe, dépenses, participants, catégories), réponse par opération : appliquée, conflit ou rejetée (`replayed` si déjà vue)          |
| `GET /v1/groups/:id/changes?since=N`                                                                             | tout ce qui a changé depuis le numéro N, paginé                                                                                                                                               |
| `GET /v1/groups/:id/snapshot?cursor=`                                                                            | état complet pour le premier chargement, paginé par curseur ; le client rattrape ensuite par `changes`                                                                                        |
| `GET /v1/events`                                                                                                 | flux SSE unique de l'utilisateur : « le groupe X est passé au numéro N ». Simple signal, sans rejeu : après une coupure, le client resynchronise tous ses groupes                             |
| `GET /v1/groups/:id/balances`                                                                                    | soldes et plan de remboursement calculés côté serveur (contrôle et clients sans copie locale)                                                                                                 |
| `POST, GET, DELETE /v1/groups/:id/expenses/:eid/attachments`                                                     | pièces jointes                                                                                                                                                                                |
| `GET /v1/groups/:id/export.csv`, `GET /v1/groups/:id/export.json`, `POST /v1/groups/import`                      | export CSV, export JSON d'un groupe, import d'un export JSON (crée un nouveau groupe)                                                                                                         |
| `POST, DELETE /v1/push/subscriptions`                                                                            | appareils enregistrés                                                                                                                                                                         |
| `/v1/users/me`                                                                                                   | profil, préférences, suppression du compte                                                                                                                                                    |
| `GET /v1/users/me/export`                                                                                        | export JSON des données du compte                                                                                                                                                             |
| `GET, POST /v1/users/me/payment-methods` ; `DELETE /v1/users/me/payment-methods/:id`                             | mes moyens de paiement (valeurs masquées)                                                                                                                                                     |
| `GET /v1/groups/:id/participants/:pid/payment-methods`                                                           | lecture à la demande selon la règle de visibilité (journalisée, jamais mise en cache)                                                                                                         |

Rôles de groupe : `owner` (supprime le groupe, régénère le lien, retire des comptes, transfère la propriété) et `member` ; tous deux modifient les dépenses. Les réglages d'instance sont des variables d'environnement (voir Exploitation), sans écran d'administration en v1.

### Schéma SQL

Le schéma de référence (PostgreSQL 18) est dans [`schema.sql`](schema.sql), d'où dérive la migration 0001 (version portable : section suivante). Conventions : identifiants UUIDv7 générés par le client pour tout ce qui est créé dans un groupe, horodatages en `timestamptz`, montants en `bigint` (unités mineures, dans la devise du groupe), pas d'ENUM Postgres (colonnes `text` avec `CHECK`).

Notes :

- Les sommes (payeurs égale montant, parts égale montant) ne sont pas vérifiées par un trigger mais par le code, à la fin de chaque mutation (voir [synchronisation](synchronisation.md)).
- Le fil d'activité se déduit de `change_log` et de sa colonne `summary`, sans table propre. Un remboursement est une dépense de type `reimbursement`, sans table dédiée. Les tâches de fond vivent dans la table `jobs`.
- La table `users` est celle de better-auth, étendue ; ses autres tables (`account`, `session`, `verification`) sont générées par sa CLI dans la même migration.

### PostgreSQL et SQLite

Le serveur supporte les deux bases dès la v1, via Kysely (query builder typé). Le schéma ci-dessus est la référence en PostgreSQL ; ces règles en donnent la version portable, qui sert de migration 0001 sur les deux bases.

- Accès aux données : Kysely avec le dialecte PostgreSQL (`pg`) et un dialecte SQLite sur `bun:sqlite` (spike en phase 0 : dialecte communautaire ou petit dialecte maison). Le type `Database` est écrit à la main. Pas de SQL spécifique à une base hors de `db/dialect/`, qui contient les rares différences.
- Types portables : identifiants en `text` (UUID écrit en minuscules), horodatages en `bigint` (millisecondes depuis l'époque, UTC) pour que tri et comparaison soient identiques, dates de dépense en `text` `YYYY-MM-DD`, JSON en `text` sérialisé, binaires en `blob`/`bytea`, booléens convertis par un plugin Kysely (`boolean` côté PostgreSQL, `integer` 0/1 côté SQLite), devise en `text` avec `CHECK (length(currency) = 3)`.
- Unicité sans casse : une colonne `name_key` (nom normalisé et mis en minuscules par l'application) avec index unique partiel (`WHERE archived = false`, supporté par les deux bases), à la place des index sur `lower(...)`.
- Clés composées `(id, group_id)` : conservées dans les deux bases (clés étrangères activées en SQLite par `PRAGMA foreign_keys = ON`). `ON DELETE SET NULL (category_id)` n'existe pas en SQLite : la mise à zéro de la catégorie est faite par l'application dans la même transaction que la suppression, avec une entrée de journal pour chaque dépense touchée.
- Sommes payeurs et parts : vérifiées par le code à la fin de chaque mutation, dans son savepoint (le serveur calcule les parts avec `core`, compare à la somme des payeurs), testées sur les deux bases. Pas de trigger différé : une vérification faite au commit ferait échouer tout le lot au lieu d'une seule mutation.
- Compteur de journal et verrou de groupe : un seul mécanisme pour les deux, `UPDATE groups SET change_seq = change_seq + 1 WHERE id = ? RETURNING change_seq`, qui sérialise les écritures d'un groupe. PostgreSQL verrouille la ligne ; SQLite n'a qu'un écrivain à la fois, donc les transactions d'écriture démarrent en `BEGIN IMMEDIATE`.
- Tâches de fond : une petite file dans une table `jobs` (type, charge, `run_at`, état, tentatives, reprise avec backoff), qui prend ses tâches avec `FOR UPDATE SKIP LOCKED` sur PostgreSQL et simplement en transaction exclusive sur SQLite. Les tâches sont rares (purge des tombstones, suppression de compte, nettoyage des groupes vides, envoi push et e-mails).
- Réglages SQLite : mode WAL, `foreign_keys = ON`, `busy_timeout = 5000`, `synchronous = NORMAL`. Une seule instance du serveur par fichier.
- Migrations : le Migrator de Kysely, avec un petit enveloppeur qui garde l'empreinte de chaque migration et refuse une migration modifiée après publication. Verrou consultatif sur PostgreSQL pour qu'une seule instance migre.
- Le compose minimal utilise SQLite (un seul conteneur, un seul fichier à sauvegarder) ; le compose complet utilise PostgreSQL.
- Quand choisir quoi (à mettre dans la doc) : SQLite pour une instance familiale ou d'une petite équipe, PostgreSQL pour beaucoup d'utilisateurs. SSE, limitation de débit et signaux sont en mémoire, d'où une seule instance du serveur en v1 ; le multi-instance (`LISTEN/NOTIFY`, limitation en base) est reporté. Il n'y a pas de migration automatique d'une base à l'autre en v1 ; l'export JSON de groupe permet de passer de l'une à l'autre groupe par groupe.
- Authentification : better-auth s'appuie sur Kysely et accepte PostgreSQL et SQLite ; à confirmer dans le spike de la phase 0, sinon ses tables passent par un adaptateur. Sa table utilisateur est la seule : elle s'appelle `users` (`modelName`), ses identifiants sont des UUID (`generateId`), et `display_name`, `locale`, `avatar_key`, `deletion_requested_at` y sont ajoutés par `additionalFields`.
- Un test de conformité compare les résultats des mêmes scénarios sur les deux bases (la suite d'intégration complète tourne sur les deux : voir [tests.md](tests.md)).

### Spécification OpenAPI (esquisse)

Cette esquisse fixe la forme générale de l'API. La vraie spécification sort des routes `zod-openapi` du serveur et est exportée dans `packages/client/openapi.json`. Le fichier de travail est `openapi.yaml`, à côté de ce document.

- Pas de PUT ni de PATCH par ressource : toutes les écritures de groupe passent par `POST /groups/{groupId}/mutations`, une seule porte d'entrée pour la file d'envoi. Exceptions : création, import et suppression d'un groupe, actions de membres (rejoindre, quitter, retirer, transférer), pièces jointes, moyens de paiement.
- Montants : entiers en unités mineures, plafonnés à 10^12, dans la devise du groupe.
- OpenAPI 3.1 : le générateur Dart devra l'accepter, y compris l'union discriminée des mutations (`oneOf` sur `type`), ce que vérifie le spike de la phase 0.

L'esquisse complète est dans [`openapi.yaml`](openapi.yaml).
