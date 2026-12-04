# Exploitation

De quoi se compose une instance et comment la faire tourner au quotidien. Pour en mettre une en place, suivez l'[installation](./installation).

Une instance, c'est un conteneur serveur, `spendid`, qui écoute en HTTP simple sur le port 3000, garde ses médias sur un volume et ses données dans SQLite ou PostgreSQL. **Faites tourner exactement un serveur par instance** : les flux temps réel, les limites de débit et les signaux de changement vivent dans sa mémoire.

## SQLite ou PostgreSQL

|                 | SQLite                                       | PostgreSQL                                |
| --------------- | -------------------------------------------- | ----------------------------------------- |
| Destiné à       | une famille ou une petite équipe             | une instance avec beaucoup d'utilisateurs |
| Conteneurs      | un                                           | deux                                      |
| Écritures       | une à la fois                                | concurrentes                              |
| Fichier Compose | `compose.minimal.yaml`                       | `compose.yaml`                            |
| Sauvegarde      | un fichier de base de données, `VACUUM INTO` | `pg_dump`                                 |

Les deux sont entièrement pris en charge et le serveur se comporte de la même façon avec l'un ou l'autre. **Il n'y a pas de migration automatique de l'un vers l'autre.** L'<a target="_blank" href="../api/explorer#tag/import-and-export/GET/groups/{groupId}/export.json" v-pre>export JSON</a> d'un groupe peut être importé dans une autre instance, groupe par groupe, mais il ne contient ni compte, ni membre, ni moyen de paiement, ni photo.

Gardez une base SQLite sur un disque local, car son journal d'écriture anticipée (WAL) ne fonctionne pas sur un système de fichiers en réseau, et ne partagez pas son fichier entre plusieurs serveurs.

## Fichiers Compose

Les deux fichiers sont dans `docker/`. Ils font tourner l'image `ghcr.io/spendid-app/spendid:0.1.0`, que vous [construisez vous-même](./installation#construire-l-image) tant qu'aucune version n'est publiée. `SPENDID_TAG` choisit un autre tag de cette image.

### Minimal : SQLite

`compose.minimal.yaml`, avec son `minimal.env` :

<<< ../../../../../docker/compose.minimal.yaml{yaml}

<<< ../../../../../docker/minimal.env{ini}

### Complet : PostgreSQL

`compose.yaml`, avec son `complete.env` et les trois fichiers de `docker/secrets/` :

<<< ../../../../../docker/compose.yaml{yaml}

### La variante distroless

L'image par défaut a un shell. Une image plus petite, sans shell ni gestionnaire de paquets, se construit avec l'autre cible :

```txt
docker build --file docker/Dockerfile --target runtime-distroless --tag ghcr.io/spendid-app/spendid:0.1.0-distroless .
```

Démarrez-la avec `SPENDID_TAG=0.1.0-distroless`. Les commandes de [sauvegarde et restauration](./backup) qui lancent `sh`, ainsi que le [service de sauvegarde](./backup#planifier), demandent l'image par défaut : construisez-la aussi et donnez son tag dans `SPENDID_BACKUP_TAG`.

## Variables d'environnement

Le serveur se configure uniquement par des variables d'environnement. [Configuration](./configuration) décrit chacune d'elles, avec sa valeur par défaut et ses limites. `complete.env` les liste toutes par leur nom ; une variable vide compte comme absente :

<<< ../../../../../docker/complete.env{ini}

Avec `compose.yaml`, `DATABASE_URL` et `SECRET_KEY` viennent des fichiers de `docker/secrets/` : laissez-les vides dans `complete.env`, car donner les deux est refusé.

Après une modification d'un fichier env, recréez le conteneur : `docker compose --file <file> up --detach --wait`. Après une modification du seul contenu d'un fichier de secret, ajoutez `--force-recreate`.

## Derrière un reverse proxy

Confiez le HTTPS à un reverse proxy : les navigateurs ne gardent le cookie de session qu'en HTTPS. Le [guide du reverse proxy](./reverse-proxy) donne une configuration testée pour chacun des trois :

| Proxy             | Ce qu'il lui faut pour spendid                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Caddy (conseillé) | rien de plus que la route : le HTTPS est automatique et le flux temps réel passe                                            |
| Traefik           | rien non plus pour le flux ; ne définissez jamais de délai d'écriture sur son entry point                                   |
| nginx             | mise en tampon et compression désactivées et délai de lecture de plus de 25 s sur `/v1/events`, corps de requête plus grand |

Ensuite :

- Donnez à `BASE_URL` l'URL publique en `https://`.
- Faites envoyer `X-Forwarded-For` et `X-Forwarded-Proto` par le proxy, comme le font les exemples, et définissez `TRUST_PROXY=true`, pour que les limites de débit comptent chaque client plutôt que le proxy.
- Gardez `/ready` et `/metrics` hors du domaine public, comme le font les [exemples](./reverse-proxy#routes-privees).
- **Ne laissez que le proxy atteindre le port 3000.** Avec `TRUST_PROXY`, un client qui atteint directement le serveur peut choisir l'adresse sous laquelle il est compté. Pour un proxy installé sur l'hôte, publiez `"127.0.0.1:3000:3000"` ; pour un proxy dans un conteneur, attachez-le au réseau du projet (`spendid_default`) et retirez `ports`. Docker publie les ports sans tenir compte des règles des pare-feu tels que `ufw`.

## Santé, journaux et arrêt

- `GET /health` répond `{"status":"ok"}` tant que le processus est vivant. Il ne vérifie pas la base de données. L'image a un contrôle de santé qui l'appelle.
- `GET /ready` répond 200 `{"status":"ready"}` quand la base de données répond en moins de 5 secondes et a toutes les migrations du serveur appliquées, et 503 `{"status":"unavailable"}` sinon. La cause n'est écrite que dans les journaux. Faites-le appeler par un répartiteur de charge ou un orchestrateur, toutes les quelques secondes au plus, puisque chaque appel interroge la base.
- `GET /metrics` sert des métriques [Prometheus](https://prometheus.io/) une fois [`METRICS_TOKEN`](./configuration#supervision) défini, et répond comme une route inconnue sinon. Voir [métriques](#metriques).
- Les journaux vont sur la sortie standard (`docker compose --file <file> logs spendid`), en lignes JSON sans donnée personnelle ni montant. [`LOG_LEVEL`](./configuration#journaux) règle la quantité écrite. Docker les garde sans limite, sauf si son pilote de journalisation est configuré pour les faire tourner.
- `docker compose stop` envoie `SIGTERM` : le serveur [s'arrête proprement](./configuration#arret-du-serveur).
- Le serveur lance lui-même ses tâches quotidiennes : il purge les données qui ont dépassé leur durée de conservation, supprime les fichiers médias auxquels plus rien ne fait référence, et efface les comptes et les groupes vides arrivés à échéance. Rien n'est à planifier pour cela ; les sauvegardes ont un [service optionnel](./backup#planifier).

L'import d'un très gros groupe demande beaucoup de mémoire : voir [stockage et limites](./configuration#stockage-et-limites).

### Métriques

Avec `METRICS_TOKEN` défini, `GET /metrics` répond à un collecteur qui envoie le jeton comme jeton bearer, et 401 à toute autre requête. Il ne contient que des nombres et des durées, jamais un chemin, un identifiant ni un texte envoyé par un utilisateur :

| Métrique                                | Type      | Libellés                    | Sens                                                                                   |
| --------------------------------------- | --------- | --------------------------- | -------------------------------------------------------------------------------------- |
| `spendid_http_requests_total`           | counter   | `method`, `route`, `status` | requêtes répondues depuis le démarrage du serveur                                      |
| `spendid_http_request_duration_seconds` | histogram | `method`, `route`           | temps de réponse d'une requête, jusqu'à ce que ses en-têtes soient prêts               |
| `spendid_sse_connections`               | gauge     |                             | flux temps réel ouverts                                                                |
| `spendid_jobs_due`                      | gauge     |                             | tâches de fond dont l'heure est venue, en attente d'exécution ; elle reste proche de 0 |

`route` est le motif de la route, comme `/v1/groups/:groupId`, et `method` vaut `OTHER` pour une méthode inhabituelle. Les compteurs repartent de zéro au redémarrage du serveur.

Prometheus collecte le serveur sur le réseau interne, jamais par le domaine public. Avec Prometheus attaché au réseau du projet, et le jeton dans un fichier à côté de sa configuration :

```yaml
scrape_configs:
  - job_name: spendid
    authorization:
      credentials_file: /etc/prometheus/spendid_metrics_token
    static_configs:
      - targets: ["spendid:3000"]
```

## Réinitialiser un mot de passe oublié

Sans [e-mail](./configuration#e-mail), un utilisateur qui a oublié son mot de passe ne peut pas le réinitialiser seul : l'administrateur en donne un nouveau au compte avec la commande de réinitialisation, depuis le dossier du fichier Compose, pendant que le serveur tourne :

```txt
docker compose --file compose.minimal.yaml exec spendid bun src/reset-password.ts alice@example.org
```

Elle fonctionne de la même façon avec `compose.yaml` et avec la variante distroless. La commande demande deux fois le nouveau mot de passe sans l'afficher. Le mot de passe n'est jamais donné sur la ligne de commande, où il resterait dans l'historique du shell. Un script l'écrit plutôt sur l'entrée standard, avec `exec --no-TTY` (`-T`), comme première ligne :

```txt
docker compose --file compose.minimal.yaml exec --no-TTY spendid bun src/reset-password.ts alice@example.org < new-password.txt
```

Le mot de passe suit les règles d'une inscription (de 10 à 128 caractères). La commande déconnecte le compte de tous les appareils, journalise l'identifiant du compte et le nombre de sessions révoquées, jamais le mot de passe ni l'adresse, et quitte avec le code 0. Une adresse inconnue, un mot de passe refusé ou une base que le serveur n'a pas encore migrée se terminent par un message et le code 1. Transmettez ensuite le nouveau mot de passe à son propriétaire par un canal de confiance.

## Mettre à jour

1. [Sauvegardez](./backup).
2. Récupérez les nouvelles sources et [construisez de nouveau l'image](./installation#construire-l-image). `git` refuse d'écraser un fichier env que vous avez modifié quand une nouvelle version le change : mettez vos valeurs de côté, prenez le nouveau fichier et réinscrivez-les.
3. `docker compose --file <file> up --detach --wait`, qui recrée le serveur avec la nouvelle image. `GET /v1/server` renvoie alors la nouvelle `version`.

Le serveur applique les migrations de base de données manquantes à son démarrage, dans une seule transaction : si l'une échoue, la base reste telle qu'elle était et le serveur s'arrête avec une erreur. **Il n'y a pas de retour à une version antérieure** : pour revenir en arrière, [restaurez la sauvegarde](./backup#restaurer) faite avant la mise à jour, avec l'ancienne image.

Jusqu'à la première version publiée, une nouvelle version peut ne pas lire du tout votre base ; le serveur refuse alors de démarrer et indique qu'une migration a été modifiée.

Pour remplacer `SECRET_KEY`, suivez la [rotation de la clé secrète](./configuration#rotation-de-la-cle-secrete).
