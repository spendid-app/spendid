# Stratégie de tests

Les tests se concentrent sur ce qui coûte cher à rater : l'argent, la synchronisation, et l'accord entre TypeScript et Dart. Principe : une base de données réelle plutôt que des mocks, des fixtures JSON communes pour tout ce qui existe en deux langages, et des tests de propriétés pour ce qui a une loi.

| Niveau | Outils | Cible | Quand |
| --- | --- | --- | --- |
| Algorithmes TypeScript (`core`) | `bun test`, fast-check, `fixtures/` | répartitions, soldes, plan de remboursement ; propriétés : somme des soldes = 0, appliquer le plan remet tout à zéro, au plus n−1 virements, parts qui somment au total, même résultat quel que soit l'ordre d'entrée | chaque push |
| Algorithmes Dart (`core_dart`) | `dart test`, Glados, les mêmes `fixtures/` | les mêmes cas et propriétés | chaque push |
| Serveur | `bun test`, PostgreSQL de test (port 5433, base finissant par `_test`) et SQLite (fichier temporaire), la même suite sur les deux | migrations depuis une base vide, contraintes (clés composées, unicités), repositories, services, routes par `app.request`, flux SSE, tâches de la file en base | chaque push |
| Autorisations | `bun test` | matrice rôles × routes : non-membre, lien révoqué, participant d'un autre groupe, propriétaire contre membre, groupe supprimé (410), membre retiré (404) | chaque push |
| Contrat d'API | export `openapi.json`, comparaison en CI | clients TypeScript et Dart à jour ; les schémas zod valident les réponses réelles | chaque push |
| Synchronisation | scénarios JSON dans `fixtures/sync/`, simulateur de serveur en mémoire | deux appareils, coupure en plein lot, rejeu d'un lot, conflit, curseur trop ancien ; propriétés : convergence, aucune écriture perdue, idempotence | chaque push |
| Web | Vitest, Vue Test Utils, msw, fake-indexeddb, jsdom | saisie de montants, formulaire de dépense, écran des soldes, file d'envoi Dexie | chaque push |
| Mobile | `flutter_test`, mocktail, Drift en mémoire, tests golden | files d'envoi Drift, écrans de dépenses et de soldes, formatage des montants | chaque push |
| Bout en bout web | Playwright sur serveur et Postgres réels (Docker Compose de test) | trois parcours : créer un groupe et voir les soldes ; inviter et rejoindre ; hors-ligne puis reconnexion (`setOffline`) ; plus deux utilisateurs dont l'un voit en direct la dépense de l'autre | PR et nuit |
| Intégration Android | `integration_test` sur émulateur | parcours hors-ligne, synchro au retour du réseau, photo de reçu | nuit |
| Charge légère | `seed.ts` (10 000 dépenses par groupe) | durée de la première synchro, des soldes SQL, de la liste sur mobile ; non bloquant | avant la v1 |

**Règles**

- **Fixtures d'abord.** Un nouveau cas d'algorithme s'ajoute en JSON, puis les deux implémentations le passent.
- **Chaque bug corrigé laisse un test de non-régression**, au plus bas niveau où il se reproduit.
- **Pas de mock de la base** : les tests serveur parlent à une vraie base (PostgreSQL ou SQLite), jamais à un faux.
- **Couverture surveillée, sans seuil global.** Seule exigence : les branches de `core` et de `core_dart` sont couvertes.
- **Qualité en CI** : lint, format, typecheck, knip, analyse Dart, client à jour ; les tests lents (Playwright, Android) tournent sur PR et la nuit.
- **Matrice des droits** : anonyme, non-membre, membre, owner (pas de rôle lecteur). Toute nouvelle opération y ajoute sa ligne.
- **Skill `tests`**, créée en phase 0 : où écrire quel test, comment lancer chaque suite.
- **Accessibilité** : vérification axe-core dans les parcours Playwright, en option.
