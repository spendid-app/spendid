# Roadmap

Le plan suit neuf phases, chacune close par une porte à franchir avant la suivante. La synchronisation passe avant le mobile parce que l’appli Flutter en dépend, et les spikes les plus risqués (client Dart, Web Push sous Bun, SSE derrière un proxy) sont en phase 0 pour échouer tôt.

| Phase | Contenu | Porte |
| --- | --- | --- |
| 0 Fondations | monorepo, gouvernance, algorithmes d'argent en TypeScript, squelettes, CI, spikes (client Dart, deux bases, Web Push sous Bun, SSE derrière un proxy) | `check` vert en local et en CI ; décisions des spikes en ADR |
| 1 Cœur serveur et synchronisation | comptes, groupes, dépenses, médias, journal, mutations, SSE, exports, scénarios de synchro | instance de démonstration pilotable par Bruno ; scénarios de synchro verts |
| 2 Web en ligne | auth, groupes, participants, dépenses, soldes, remboursements, invitation, sans hors-ligne : une tranche verticale qui valide l'API avec un vrai client | un groupe se tient de bout en bout depuis le navigateur |
| 3 Web hors-ligne | Dexie, file d'envoi, synchronisation, SSE, conflits, PWA, fixtures de synchro | scénario hors-ligne puis reconnexion vert en Playwright |
| 4 Web complet | stats, recherche, pièces jointes, moyens de paiement, exports, notifications (fil d'activité, e-mail, Web Push) | parité fonctionnelle web |
| 5 Mobile : cœur | `core_dart`, `client_dart`, Drift, file d'envoi Dart, rejoueur de scénarios Dart | les scénarios de synchro passent en Dart |
| 6 Mobile complet | écrans, photos, notifications locales, UnifiedPush, tâche de fond, variantes `google` et `foss` | parité fonctionnelle mobile |
| 7 Distribution Android | APK signé, F-Droid ou IzzyOnDroid, relais FCM optionnel | une personne extérieure installe et utilise l'appli |
| 8 Finitions et v1 | site et documentation terminés, nom et domaine réservés, test de charge, passe d'accessibilité | v1.0 publiée |

- **Pas de durées** : seulement l’ordre et la taille relative.
- **Chaque phase livre** le code, ses tests, sa page de documentation et la mise à jour de la collection Bruno. Phase 0 crée le `CLAUDE.md` du projet et les skills `check`, `new-endpoint`, `tests` et `i18n`.
- **Le site VitePress** est créé en phase 0 et alimenté à chaque phase ; la phase 8 le termine.
- **Les fixtures** (splits, soldes, scénarios de synchro) naissent en phase 0 (répartition, soldes) et en phase 1 (synchro), et servent ensuite à Dart en phase 5.

### Découpage en tâches : phases 0 et 1

Les phases 0 et 1 sont détaillées ici ; chaque phase suivante est découpée de la même façon, en issues GitHub, au moment d'y entrer, avec ce que la phase précédente a appris. Format : identifiant, taille, dépendances, critères d'acceptation, tests exigés. Les identifiants `P0-01`, `P1-07`… sont des repères du plan, repris dans le titre des issues ; le numéro de l'issue fait foi pour les branches et les PR.

#### Phase 0 : fondations

Sortie de phase : un dépôt vide mais complet, où `check` passe en local et en CI, avec la gouvernance en place et les algorithmes d'argent testés en TypeScript.

| Tâche | Taille | Dépend de | Critères d'acceptation | Tests |
| --- | --- | --- | --- | --- |
| P0-01 Squelette du monorepo | S |  | `bun install` réussit ; espaces de travail `packages/*` ; tsconfig de base, oxlint, oxfmt, knip configurés ; `bun run lint`, `format:check`, `typecheck`, `knip` verts sur des paquets vides | CI minimale qui lance ces quatre commandes |
| P0-02 Gouvernance | S | P0-01 | `AGENTS.md` racine et par paquet, pointeurs `CLAUDE.md` et autres, `docs/dev/` (glossaire, ADR 0001 à 0005 reprenant les décisions du plan, playbooks), modèles de PR et d'issues, jalons, Projet GitHub et une issue par tâche des phases 0 et 1, LICENSE, SECURITY, CONTRIBUTING | Test de CI : les fichiers pointeurs ne divergent pas |
| P0-03 Contrôle du plan | S | P0-02 | Les liens internes de `docs/dev/` sont valides ; `schema.sql` s'applique sur une base PostgreSQL vide ; `openapi.yaml` est un OpenAPI 3.1 valide | Lien-checker et lint OpenAPI en CI |
| P0-04 Paquet `core` : argent | M | P0-01 | Types `Money`, exposants ISO 4217, plafond 10^12, addition et comparaison, formatage neutre ; erreurs typées pour dépassement et devise inconnue | Tests unitaires + fast-check (associativité, absence de débordement avec BigInt) |
| P0-05 `core` : répartition | M | P0-04 | Les quatre modes (égal, parts, montants, pourcentages en points de base) ; plus grand reste, égalités résolues par plus petit identifiant ; somme des parts égale au total, toujours | `fixtures/split.json` (11 cas) passé à 100 % ; propriétés fast-check |
| P0-06 `core` : soldes et remboursements | M | P0-05 | Soldes depuis dépenses (payeurs multiples) ; plan glouton déterministe, au plus n−1 virements, égalités par identifiant | `fixtures/settlement.json` (12 cas) ; propriétés : somme des soldes nulle, appliquer le plan met tous les soldes à zéro ; cas non optimal documenté en test |
| P0-07 Paquet `fixtures` et validation croisée | S | P0-05, P0-06 | Dossier `packages/fixtures` avec schéma JSON de validation des fichiers ; la CI exécute `core` sur toutes les fixtures | Test qui rejette une fixture mal formée |
| P0-08 Paquet `shared` | S | P0-01 | Constantes : valeurs par défaut des limites (100 participants, 10 000 dépenses, 5 photos, 5 Mio ; réglables par `LIMIT_*`), longueurs de champs, plafonds des poids et des points de base, types communs, codes d'erreur métier | Typecheck ; test que les limites correspondent à la spec |
| P0-09 Squelettes serveur, web, mobile | M | P0-01 | Serveur Hono démarrant avec `/health` et un OpenAPI vide ; web Vue avec Nuxt UI et une page ; projet Flutter (workspace pub, flavors google et foss) qui compile ; `core_dart` vide | Chaque squelette démarre en CI ; `flutter analyze` vert |
| P0-10 Base de test et CI complète | M | P0-09 | `docker/compose.test.yaml` (PostgreSQL 18 sur 5433, SQLite en fichier temporaire), `bun test` du serveur contre une vraie base, Vitest pour le web, Dart test, vérification des fichiers générés, audit de dépendances | La CI exécute un test d'intégration trivial par paquet |
| P0-11 Site VitePress | S | P0-01 | Site en anglais et français avec page d'accueil provisoire, sections de doc vides et rendu des diagrammes Mermaid (ceux de ce plan sont repris dans la doc de développement) ; build en CI | Build du site sans lien mort |
| P0-12 Image Docker et publication | M | P0-09 | Dockerfile multi-étapes, image amd64 et arm64 construite en CI (sans publier), compose minimal qui démarre et répond à `/health` | Test de fumée en CI : `docker compose up` puis requête |
| P0-13 Spike client Dart | S | P0-09 | Comparaison openapi-generator (dart-dio) et swagger\_parser sur l'esquisse OpenAPI, y compris l'union discriminée des mutations ; décision en ADR ; repli écrit si aucun ne convient | ADR avec un exemple généré qui compile |
| P0-14 Spike base de données | M | P0-09 | Kysely avec dialectes PostgreSQL et SQLite (bun:sqlite) ; une migration d'exemple appliquée sur les deux ; compteur de journal par UPDATE ... RETURNING et transactions concurrentes validés sur les deux ; better-auth démarre sur les deux ; file de tâches table jobs décrite ; ADR « Kysely et deux bases » | Test de concurrence : 20 écrivains sur un groupe donnent des seq contigus sur chaque base |
| P0-15 Spike Web Push sous Bun | S | P0-09 | `web-push` (VAPID) envoie une notification à un navigateur de test sous Bun ; décision en ADR ; repli : envoi VAPID écrit à la main | ADR avec une notification reçue |
| P0-16 Spike SSE derrière un proxy | S | P0-09 | Flux SSE de Hono (un flux par utilisateur) derrière Caddy, nginx et Traefik avec battement de 25 s ; coupure puis reprise ; exemples de configuration pour la doc | Test de fumée : un signal traverse chaque proxy |

Définition de fin de phase 0 : toutes les issues de la phase fermées, `check` vert sur la branche principale, et la page de doc « Développement » décrit comment lancer le projet.

#### Phase 1 : cœur serveur et synchronisation

Sortie de phase : un serveur qui gère comptes, groupes, participants, dépenses, fichiers médias et le protocole complet de synchronisation, testé de bout en bout par des clients simulés, sans interface.

| Tâche | Taille | Dépend de | Critères d'acceptation | Tests |
| --- | --- | --- | --- | --- |
| P1-01 Migration 0001 | M | P0-10 | Schéma SQL de ce plan appliqué par le Migrator Kysely sur PostgreSQL et SQLite, avec empreinte et verrou ; sommes vérifiées dans la transaction de mutation | Tests de contraintes : clés composées refusent un participant d'un autre groupe ; somme des payeurs et des parts vérifiée à la fin de chaque mutation ; nom unique par groupe |
| P1-02 Configuration et journalisation | S | P0-09 | `utils/vars.ts` validé par zod avec toutes les variables, `*_FILE`, LogLayer avec masquage de champs sensibles | Le serveur refuse de démarrer sans `SECRET_KEY` ; test que les champs masqués n'apparaissent pas |
| P1-03 Authentification | L | P1-01, P1-02 | better-auth : inscription (ouverte, par code, fermée), connexion, cookie web, jeton bearer, sessions par appareil révocables, limitation de débit, e-mails seulement si SMTP | Tests d'intégration de chaque mode d'inscription ; révocation ; débit |
| P1-04 Middleware d'appartenance | S | P1-03 | Les routes de groupe renvoient 404 aux non-membres ; contexte avec l'identité du participant | Test parcourant toutes les routes de l'OpenAPI avec un non-membre |
| P1-05 Groupes et lien d'invitation | M | P1-04 | Création avec catégories par défaut, devise verrouillée dès la première dépense, aperçu par jeton, rejoindre en choisissant ou créant un participant, régénération du lien, quitter, retirer un membre, transférer la propriété, supprimer (410 `group_deleted` pour les anciens membres), règles de la spec | Un test par règle métier du tableau de la spécification |
| P1-06 Participants et catégories | S | P1-05 | Création, renommage, archivage ; unicité des noms ; participant archivé non sélectionnable | Tests des cas de refus (`name_taken`, `invalid_reference`) |
| P1-07 Dépenses | L | P1-06, P0-06 | Création, modification, suppression logique ; payeurs multiples ; quatre modes de répartition : le client envoie les entrées, le serveur calcule et stocke les parts avec `core` ; type remboursement ; limites | Les fixtures de répartition rejouées via l'API ; un champ de part calculée envoyé par le client est refusé par le schéma ; le serveur recalcule toujours |
| P1-08 Journal et mutations | XL | P1-07 | `POST /groups/{id}/mutations` (lots de 50, idempotence, `baseRev`, savepoint par mutation) ; `change_seq` incrémenté sous verrou ; écriture du journal ; résultats stockés | Doublon de `mutationId` renvoie le même résultat ; 20 clients concurrents sur un groupe donnent des `seq` contigus ; conflit sur `baseRev` périmée ; remboursement en doublon (`possible_duplicate`) ; mutation dépendante d'une mutation rejetée (`invalid_reference`) |
| P1-09 Changements et snapshot | L | P1-08 | `GET /changes?since` paginé avec tombstones ; `/snapshot` paginé (rattrapage par `/changes`) ; `resetRequired` sous `min_valid_seq` ; purge des tombstones, des mutations appliquées et des groupes supprimés après 90 jours (tâche de la file en base) | Un client simulé qui rate 1 000 changements converge ; purge puis `resetRequired` ; écritures concurrentes pendant un snapshot paginé : le client converge |
| P1-10 SSE | M | P1-08 | Route `GET /v1/events` : un flux par utilisateur multiplexant ses groupes, battement toutes les 25 s, signal « groupe X a changé » aux membres uniquement ; `idleTimeout` réglé | Test : deux clients, l'un écrit, l'autre reçoit le signal en moins de 2 s ; un non-membre ne reçoit rien ; un utilisateur de 10 groupes n'ouvre qu'une connexion |
| P1-11 Médias | M | P1-07 | Upload séparé de 5 Mio maximum, réencodage sharp (EXIF supprimé), miniature, route authentifiée, 5 photos par dépense | Un fichier non image ou trop gros est refusé ; l'EXIF GPS a disparu du fichier servi |
| P1-12 Moyens de paiement | M | P1-03 | CRUD chiffré (AES-256-GCM, `key_version`), validation par type, lecture à la demande selon la règle de visibilité, journal d'accès | Aucune fuite dans snapshot, changements, exports ni logs ; rotation de clé ; refus pour un tiers non concerné |
| P1-13 Exports et suppression de compte | M | P1-07, P1-12 | Export CSV et JSON d'un groupe (sans moyens de paiement) ; import d'un export JSON (`POST /v1/groups/import`, crée un nouveau groupe) ; export des données du compte ; suppression avec délai de grâce de 30 jours et anonymisation en « Ancien membre » ; nettoyage des groupes vides | Round trip : export JSON puis import redonne des soldes identiques ; suppression planifiée, annulée, exécutée |
| P1-14 OpenAPI final et client | S | P1-12 | Documents générés depuis les routes, `openapi.json` exporté sans base, client TS et Dart générés ; collection Bruno complète | La CI échoue si les fichiers générés sont périmés ; test de conformité des réponses au schéma |
| P1-15 Scénarios de synchronisation | L | P1-09, P1-10 | Fixtures `sync-scenarios/*.json` (sessions à plusieurs clients, coupures, renvois, conflits, restauration de sauvegarde) et un rejoueur TS contre un vrai serveur ; le rejoueur Dart viendra en phase 5 | Tous les clients simulés convergent vers le même état dans chaque scénario |
| P1-16 Documentation | S | P1-14 | Pages du site : exploitation (variables, compose, proxys), sauvegarde et restauration, référence API | Build du site ; commandes de la page d'installation exécutées en CI |

Définition de fin de phase 1 : toutes les issues de la phase fermées, couverture des règles métier de la spec par au moins un test chacune, scénarios de synchronisation verts, une instance de démonstration démarrable avec `docker compose up` et pilotable par la collection Bruno.
