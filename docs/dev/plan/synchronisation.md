# Protocole de synchronisation détaillé

Ce protocole est le même pour le web (Dexie) et le mobile (Drift) : un client ne synchronise que par trois routes (le flux `GET /v1/events` n'est qu'un signal), `POST /groups/{id}/mutations`, `GET /groups/{id}/changes?since=N` et `GET /groups/{id}/snapshot`.

### État local d'un client

- Par groupe : `lastSeq` (dernier numéro de journal appliqué), les entités (participants, catégories, dépenses avec leurs payeurs et parts, médias), et l'outbox.
- Outbox : file ordonnée de mutations `{mutationId (UUIDv7), type, payload, baseRev?, createdAt, state, attempts, lastError?}`. États : `pending` (à envoyer), `inflight` (envoyée, réponse inconnue), `conflict` (rejetée, en attente d'une décision de l'utilisateur), `rejected` (rejet définitif, par exemple droit perdu), puis supprimée quand le serveur l'a acquittée et que le journal l'a rattrapée.
- Affichage = état serveur connu + mutations de l'outbox rejouées par-dessus (mise à jour optimiste). Les soldes affichés sont une estimation locale (`core` ou `core_dart`) : dès qu'une synchronisation réussit, les valeurs du serveur (parts, `rev`) remplacent les estimations. Le serveur est la source de vérité.

États d'une mutation dans l'outbox :

```mermaid
stateDiagram-v2
  [*] --> pending: action locale
  pending --> inflight: envoi du lot
  inflight --> pending: erreur réseau ou crash
  inflight --> acked: applied (rejouée ou non)
  inflight --> conflict: conflict
  inflight --> rejected: rejected
  conflict --> pending: garder ma version
  conflict --> [*]: prendre la version du serveur
  acked --> [*]: rattrapée par le journal
  rejected --> [*]: retirée de la file
```

### Cycle d'une synchronisation

1. Déclencheurs : ouverture de l'appli, retour du réseau, signal SSE, fin d'une action locale, tâche de fond Android (workmanager, toutes les 15 min au mieux), notification reçue.
2. Envoi : si l'outbox du groupe a des mutations `pending`, envoyer un lot (50 maximum, dans l'ordre de création) à `POST /mutations`. Une seule synchronisation à la fois par groupe (verrou local).
3. Réponse : un résultat par mutation, `applied` (avec le numéro de journal et la nouvelle `rev`), `conflict` (`baseRev` périmée, avec la version courante) ou `rejected` (code d'erreur métier). Un `mutationId` déjà vu renvoie le résultat stocké avec `replayed: true`. Sur erreur réseau, les mutations `inflight` repassent `pending` : l'idempotence sur `mutationId` rend le renvoi sans danger.
4. Récupération : `GET /changes?since=lastSeq` renvoie les entrées du journal paginées (500) avec l'état courant des entités citées, ou leur tombstone. Le client les applique dans une transaction locale, puis avance `lastSeq`. Tant que `hasMore` est vrai, on boucle.
5. Si la réponse est `resetRequired` (le client est derrière `min_valid_seq`, ou le groupe a été recréé depuis une sauvegarde), on charge `/snapshot` page par page (le `seq` de la première page est retenu), on remplace les données locales du groupe, on rattrape par `/changes?since=<seq de la première page>` (l'application est un upsert idempotent : un état est ignoré si la `rev` locale est supérieure ou égale), puis on rejoue l'outbox par-dessus.

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Serveur
  participant O as Autres appareils
  C->>C: action locale (outbox pending)
  C->>S: POST /mutations (lot de 50 au plus)
  S->>S: verrou du groupe, validation, journal
  S-->>C: résultat par mutation
  S-->>O: SSE groupe changé (seq N)
  O->>S: GET /changes?since=lastSeq
  S-->>O: entrées et états courants
  alt resetRequired
    O->>S: GET /snapshot
    S-->>O: état complet + seq
  end
  O->>O: appliquer, avancer lastSeq, rejouer l'outbox
```

### Application d'une mutation côté serveur

Une transaction par lot de mutations, par groupe :

1. `SELECT ... FROM groups WHERE id = $1 FOR UPDATE` : sérialise les écritures du groupe et protège le compteur.
2. Vérifier l'appartenance de l'appelant (membership) ; sinon 403.
3. Pour chaque mutation : si `(group_id, mutation_id)` existe dans `applied_mutations`, renvoyer le `result` stocké ; sinon valider (schéma zod, règles métier, limites), comparer `baseRev` à `rev` pour les mises à jour et suppressions, appliquer (le serveur calcule les parts à partir des entrées du client), incrémenter `groups.change_seq`, écrire la ligne de `change_log` avec son résumé, stocker le résultat.
4. Les sommes (payeurs, parts) sont vérifiées à la fin de chaque mutation, dans son savepoint : une mutation invalide est rejetée seule, sans faire échouer le lot. Une mutation qui référence une entité créée par une mutation rejetée du même lot est rejetée à son tour (`invalid_reference`).
5. Après commit : émettre le signal SSE aux appareils des membres du groupe (via le flux de chaque utilisateur) et planifier la notification push.

### Conflits

- Création : jamais de conflit (UUID client). Un doublon de nom de participant ou de catégorie renvoie `rejected` avec le code `name_taken`.
- Mise à jour avec `baseRev` inférieure à la `rev` serveur : `conflict`. Si la mutation ne touche que des champs que l'autre modification n'a pas changés, le serveur ne fusionne pas pour autant : le client reçoit l'état courant et propose à l'utilisateur « garder ma version » (la mutation repart avec la nouvelle `baseRev`) ou « prendre la version du serveur » (l'outbox est purgée de cette mutation). Pas de fusion automatique en v1 (Tricount ne fait rien de plus fin).
- Modification d'une dépense supprimée : `conflict` avec tombstone, l'utilisateur choisit entre abandonner et recréer.
- Suppression d'une entité déjà supprimée : `applied` sans effet (aucune ligne de journal).
- Référence invalide (participant archivé ou supprimé entre-temps) : `rejected` avec `invalid_reference`, l'écran de conflit montre la dépense et propose de la corriger.
- Remboursement en doublon : la mutation porte `baseSeq` (dernier `seq` connu du client). Si un autre remboursement du même payeur au même bénéficiaire a été créé après ce `seq`, `conflict` avec le code `possible_duplicate` ; l'utilisateur garde le sien ou l'abandonne.
- Groupe supprimé ou accès perdu : 410 `group_deleted` pour les anciens membres d'un groupe supprimé, 404 si le compte a été retiré ou si le groupe est inconnu. Le client purge sa copie et prévient l'utilisateur si des mutations étaient en attente.

### Cas limites et garanties

- Horloge : le serveur ne se fie jamais à l'heure du client pour l'ordre (seul `seq` compte) ; `createdAt` de l'outbox ne sert qu'à l'affichage.
- Ordre : les mutations d'un même client sont appliquées dans l'ordre d'envoi ; entre clients, l'ordre est celui du verrou de groupe.
- Tombstones : conservés 90 jours ; un client absent plus longtemps reçoit `resetRequired`. La purge avance `min_valid_seq`. La même tâche supprime les `applied_mutations` de plus de 90 jours (un client absent plus longtemps repart d'un snapshot, il ne renvoie donc plus ces mutations) et les groupes supprimés depuis plus de 90 jours.
- Reprise après crash : tout état `inflight` au démarrage repasse `pending`.
- Taille : lot de 50 mutations et 1 MiB maximum ; au-delà, le client découpe. Les photos passent par une route dédiée (upload séparé, référencé ensuite par la mutation) et sont des mutations en deux temps : l'upload est réessayé indépendamment.
- Version : chaque requête porte `X-Spendid-Client` (plate-forme et version) ; le serveur répond 426 sous la version minimale supportée (voir Exploitation).
- Test de référence : un scénario partagé (fixtures JSON de sessions à plusieurs clients, coupures réseau, renvois, conflits) joue le protocole contre un vrai serveur depuis les tests TS et depuis les tests Dart, et vérifie que tous les clients convergent vers le même état.

### Pagination (dès la v1)

Principe : chaque appareil réplique tout le groupe, et on pagine le transfert et l'affichage, jamais les données utilisées pour calculer ou chercher.

- Transfert : `/snapshot` est paginé par curseur sur l'identifiant (500 lignes par page, `nextCursor`, le `seq` est relevé à la première page ; les pages suivantes sont lues plus tard et le client rattrape par `/changes?since=` de ce `seq`) avec progression à l'écran ; `/changes` reste paginé par `seq` (500).
- Listes locales : dépenses (curseur sur date puis id), fil d'activité (curseur sur `seq`) et groupes, par pages de 50 lues dans Dexie ou Drift, avec défilement infini.
- Recherche, filtres, statistiques et soldes : calculés en local sur le groupe entier, donc corrects hors ligne ; aucune recherche côté serveur.
- Routes de liste du serveur (`GET /groups`, exports) : paginées par curseur opaque (`limit`, `cursor`), réponse `{items, nextCursor}`.
- Hors périmètre v1 : synchronisation partielle (seulement les dépenses récentes), qui casserait la recherche hors ligne et obligerait à calculer les soldes côté serveur. À reconsidérer si les limites de taille montent.
