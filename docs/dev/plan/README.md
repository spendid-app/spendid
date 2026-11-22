# spendid : plan de conception

Référence de tous les agents et contributeurs. Toute déviation passe par un ADR (`docs/dev/decisions/`).

## Où lire quoi

| Fichier                                    | Contenu                                              |
| ------------------------------------------ | ---------------------------------------------------- |
| [analyse.md](analyse.md)                   | analyse des projets existants (contexte, historique) |
| [stack.md](stack.md)                       | choix techniques par couche                          |
| [monorepo.md](monorepo.md)                 | arborescence et règles de dépendance                 |
| [fonctionnel.md](fonctionnel.md)           | navigation, écrans, règles métier                    |
| [donnees-api.md](donnees-api.md)           | modèle de données, routes, PostgreSQL et SQLite      |
| [schema.sql](schema.sql)                   | schéma SQL de référence (PostgreSQL 18)              |
| [openapi.yaml](openapi.yaml)               | esquisse de l'API (OpenAPI 3.1)                      |
| [synchronisation.md](synchronisation.md)   | protocole de synchronisation hors-ligne              |
| [points-complexes.md](points-complexes.md) | points difficiles et pistes de résolution            |
| [tests.md](tests.md)                       | stratégie de tests                                   |
| [securite.md](securite.md)                 | modèle de menace, authentification, vie privée       |
| [exploitation.md](exploitation.md)         | variables d'environnement, déploiement, sauvegarde   |
| [gouvernance.md](gouvernance.md)           | règles de travail pour agents et humains             |
| [roadmap.md](roadmap.md)                   | phases, portes et tâches des phases 0 et 1           |

## Principes directeurs

1. **Le serveur est la source de vérité.** Il valide, calcule les parts (plus grand reste), attribue `rev` et `seq` et fait foi pour les soldes. Les clients envoient des intentions (entrées de saisie) et ne calculent localement que pour afficher hors-ligne ; à la synchronisation, les valeurs du serveur remplacent leurs estimations.
2. **Une devise par groupe, pas de conversion.** Tous les montants sont des entiers en unités mineures dans la devise du groupe.
3. **Identifiants UUIDv7 créés par le client** : la création hors-ligne ne demande rien au serveur.
4. **Les tâches vivent dans les issues GitHub**, nulle part ailleurs.

## Vocabulaire des champs

L'API est en camelCase, la base en snake_case ; les noms sont identiques sauf cette table.

| Concept                       | Base                                                      | API                                                        |
| ----------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| Groupe                        | `groups.title`, `groups.currency`                         | `title`, `currencyCode`                                    |
| Dépense : type, montant, date | `type` (`expense`, `reimbursement`), `amount`, `spent_at` | `type`, `amountMinor`, `date`                              |
| Mode de répartition           | `split_method`                                            | `splitMethod` : `even`, `shares`, `amounts`, `percentages` |
| Texte libre                   | `description` (groupe et dépense)                         | `description`                                              |
| Part calculée                 | `expense_shares.amount`                                   | `shareMinor` (réponse seulement)                           |
| Entrées de répartition        | `expense_shares.weight`                                   | `weight`, `basisPoints` ou `amountMinor` (`ShareInput`)    |

## Vision et décisions

spendid est une alternative à Tricount gratuite, open source (AGPL-3.0) et auto-hébergeable : même workflow (groupe, dépenses, soldes, remboursements), sans l'intégration bunq.

| Sujet             | Décision                                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mobile            | Flutter natif, Android publié. iOS préparé mais non publié (pas de Mac ni de compte Apple)                                                                    |
| Web               | Vue 3 + Nuxt UI, installable en PWA                                                                                                                           |
| Comptes           | Obligatoires. Les participants d'un groupe peuvent exister sans compte (ajoutés par nom, rattachés plus tard)                                                 |
| Hors-ligne        | Écriture hors-ligne avec file d'envoi et journal de changements par groupe (serveur maître)                                                                   |
| Répartition       | Plusieurs payeurs ; répartition égale, par parts, par montants, par pourcentages                                                                              |
| Devises           | Une seule devise par groupe, choisie à la création                                                                                                            |
| Hébergement       | Auto-hébergement d'abord (Docker Compose, PostgreSQL ou SQLite). Instance publique non exclue, non visée. Une seule instance du serveur par déploiement en v1 |
| Notifications     | Fil d'activité, e-mail via SMTP optionnel, Web Push. Ensuite UnifiedPush, puis FCM via un relais optionnel opéré par le projet                                |
| Temps réel        | SSE : un seul flux par utilisateur, qui signale « le groupe X a changé » et déclenche une synchronisation                                                     |
| Pièces jointes    | Photos sur un volume local du serveur, limites réglées par l'admin                                                                                            |
| Export            | CSV d'un groupe, export JSON d'un groupe (réimportable), export JSON des données du compte. Pas de PDF en v1                                                  |
| Authentification  | E-mail et mot de passe. Inscription ouverte, sur invitation ou fermée (réglage admin). Pas d'OIDC en v1                                                       |
| Lien d'invitation | Unique, sans expiration, révocable et régénérable                                                                                                             |
| Licence et site   | AGPL-3.0. Site vitrine et documentation : un seul site VitePress dans le monorepo                                                                             |

**Anti-objectifs** : publicité, analytics, suivi, dépendance obligatoire à un service tiers.

**Hors périmètre pour l'instant** : conversion de devises, intégration bancaire, fonctionnalités absentes de Tricount, iOS publié, OIDC, PDF, local-first avec CRDT, notifications push natives en v1.

Nom et domaine « spendid » : non réservés, à traiter avant la phase 8. Pas d'identité visuelle particulière en v1. Traductions : fichiers dans le dépôt d'abord, un outil comme Crowdin quand une troisième langue arrive. Photo de profil du compte en v1.
