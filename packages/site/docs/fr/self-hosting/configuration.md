# Configuration

Le serveur se configure uniquement par des variables d'environnement, lues et vérifiées une seule fois au démarrage. Si une valeur manque ou est invalide, le serveur refuse de démarrer, journalise les variables en cause (jamais leurs valeurs) et quitte avec le code 1.

`docker/minimal.env` contient les trois variables obligatoires, pour `compose.minimal.yaml`, et `docker/complete.env` les liste toutes, pour `compose.yaml` (voir [exploitation](./operations#fichiers-compose)). Une valeur vide, comme `LIMIT_EXPENSES=` dans un fichier env, compte comme absente : la valeur par défaut s'applique.

## Variables obligatoires

| Variable       | Format                                                                               | Rôle                                                                                       |
| -------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL` | `postgres://user:password@host:5432/nom`, `postgresql://…` ou `sqlite:///data/db.db` | La base de données, voir [Base de données](#base-de-donnees). Peut être donnée par fichier |
| `BASE_URL`     | URL `http://…` ou `https://…`                                                        | URL publique de l'instance, telle que les navigateurs et l'app l'atteignent                |
| `SECRET_KEY`   | texte d'au moins 32 octets                                                           | Signatures et chiffrement des moyens de paiement. Peut être donnée par fichier             |

`BASE_URL` doit être l'adresse que les navigateurs ouvrent, et son protocole décide du cookie de session : `Secure` avec `https://`, sans `Secure` avec `http://`, réservé à un réseau privé. Voir [accès réseau](./network-access).

Générez une clé avec `openssl rand -base64 48`. Conservez-la à part de vos sauvegardes : sans elle, les moyens de paiement enregistrés ne peuvent plus être déchiffrés.

## Serveur

| Variable             | Défaut  | Min | Max     | Rôle                                                                                                                                                                       |
| -------------------- | ------- | --- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`               | `3000`  | `1` | `65535` | Port d'écoute du serveur                                                                                                                                                   |
| `WEB_URLS`           | vide    |     |         | Origines supplémentaires autorisées, URL `http(s)://` séparées par des virgules. Sans elle, seule `BASE_URL` est autorisée                                                 |
| `TRUST_PROXY`        | `false` |     |         | `true` lit l'IP réelle d'un client dans la dernière adresse de `X-Forwarded-For` ; à activer seulement [derrière un reverse proxy](./operations#derriere-un-reverse-proxy) |
| `MIN_CLIENT_VERSION` | aucune  |     |         | Plus ancienne version acceptée de l'app mobile, au format `major.minor.patch` (par exemple `1.4.0`). Sans elle, toutes sont acceptées                                      |

Le serveur répond au [CORS](https://fetch.spec.whatwg.org/#http-cors-protocol) pour l'origine de `BASE_URL` et celles de `WEB_URLS`, avec les identifiants : un client web servi depuis l'une d'elles peut appeler l'API depuis un navigateur, et toute autre origine ne reçoit aucun en-tête CORS. Le cookie de session ne circule qu'entre un client et une instance du même site (même schéma et même domaine enregistrable, comme `app.example.com` et `spendid.example.com`) ; un client d'un autre site se connecte avec le jeton porteur à la place.

Une écriture (toute méthode sauf `GET`, `HEAD` et `OPTIONS`) dont l'`Origin` n'est ni celle de `BASE_URL` ni l'une de `WEB_URLS` est refusée avec un 403 `origin_not_allowed`, de même qu'une écriture qui porte le cookie de session sans `Origin`. La connexion, l'inscription, le changement et la réinitialisation du mot de passe et le renvoi de l'e-mail de vérification sont limités par adresse IP (par réseau /64 en IPv6) et par compte, dans la mémoire du serveur ; au-delà de la limite, elles répondent 429 avec un en-tête `retry-after`. Derrière un reverse proxy, activez `TRUST_PROXY` pour que la limite compte chaque client et non le proxy.

Les routes qui coûtent davantage au serveur sont limitées de la même façon, par compte et par adresse IP :

| Requêtes                                                                        | Par compte        | Par adresse IP     |
| ------------------------------------------------------------------------------- | ----------------- | ------------------ |
| Arrivées par un lien d'invitation                                               | 5 par minute      | 20 par minute      |
| Imports d'un groupe                                                             | 10 par heure      | 30 par heure       |
| Exports : exports JSON et CSV d'un groupe, export d'un compte, comptés ensemble | 30 par heure      | 100 par heure      |
| Envois d'images : photos de justificatifs et photo de profil, comptés ensemble  | 50 par 10 minutes | 150 par 10 minutes |

Un export lit son groupe en courtes transactions de 200 dépenses, tel que le groupe était au début de l'export : sur SQLite, le serveur répond aux autres requêtes entre deux d'entre elles. Une écriture dans le groupe pendant l'export le fait recommencer ; après trois recommencements, l'export lit le groupe en une seule transaction, pendant laquelle un serveur SQLite ne répond à rien d'autre.

`BETTER_AUTH_TELEMETRY`, lue par la bibliothèque d'authentification, doit rester absente ou valoir `false` : le serveur refuse de démarrer quand elle active la télémétrie.

L'app envoie sa plateforme et sa version dans l'en-tête `x-spendid-client` (`android/1.4.0`). En dessous de `MIN_CLIENT_VERSION`, les routes de synchronisation répondent 426 `client_too_old` et l'app affiche « mise à jour requise » sans perdre ses modifications en attente. Une requête sans l'en-tête (web, scripts) est acceptée ; un en-tête mal formé est refusé avec un 400. La route publique `GET /v1/server` sert `MIN_CLIENT_VERSION`, avec la version, le mode d'inscription et les limites du serveur, à tout client, même trop ancien.

## Base de données

| Variable             | Défaut | Min | Rôle                                                   |
| -------------------- | ------ | --- | ------------------------------------------------------ |
| `DATABASE_URL`       | aucune |     | Voir [Variables obligatoires](#variables-obligatoires) |
| `POSTGRES_POOL_SIZE` | `10`   | `1` | Connexions du pool PostgreSQL ; ignorée avec SQLite    |

Avec SQLite, le chemin suit la forme d'une URL de fichier : `sqlite:///data/spendid.db` ouvre `/data/spendid.db`, sur le volume `/data` de l'image. Le chemin est absolu et se termine par le nom du fichier ; le serveur crée ce fichier et ses dossiers manquants.

| `DATABASE_URL`                     | Linux et macOS     | Windows                                               |
| ---------------------------------- | ------------------ | ----------------------------------------------------- |
| `sqlite:///data/spendid.db`        | `/data/spendid.db` | `\data\spendid.db`, sur le lecteur du dossier courant |
| `sqlite:///C:/data/spendid.db`     | non prévu          | `C:\data\spendid.db`                                  |
| `sqlite://server/share/spendid.db` | refusée            | `\\server\share\spendid.db`, sur un partage réseau    |

Un chemin relatif (`sqlite:spendid.db`), un chemin qui se termine par `/` et, sous Linux et macOS, un hôte autre que `localhost` sont refusés : le serveur s'arrête et nomme `DATABASE_URL`, sans sa valeur. Il s'arrête aussi lorsque le fichier ne peut être ni créé ni ouvert. Écrivez une espace `%20`.

Le serveur crée lui-même ses tables : à chaque démarrage, avant d'accepter des requêtes, il applique les migrations qui manquent à la base, si bien qu'une base vide comme une mise à jour ne demandent aucune étape. Quand une migration échoue, aucune n'est gardée et le serveur s'arrête avec une erreur ; il refuse aussi de démarrer quand une migration déjà appliquée a été modifiée. Avec PostgreSQL, deux serveurs démarrés en même temps s'attendent et appliquent chaque migration une seule fois.

## Inscription

| Variable       | Défaut | Valeurs autorisées         | Rôle                                                                                                                                                                |
| -------------- | ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REGISTRATION` | `open` | `open`, `invite`, `closed` | `open` : tout le monde peut s'inscrire. `invite` : il faut `INVITE_CODE` ou un lien d'invitation de groupe valide. `closed` : aucune inscription, même avec un lien |
| `INVITE_CODE`  | aucune | De 12 à 128 caractères     | Code d'inscription. Obligatoire quand `REGISTRATION` vaut `invite`                                                                                                  |

## E-mail

| Variable    | Défaut | Format                                             | Rôle                                       |
| ----------- | ------ | -------------------------------------------------- | ------------------------------------------ |
| `SMTP_URL`  | aucune | `smtp://user:password@host:587` ou `smtps://…`     | Serveur SMTP. Peut être donnée par fichier |
| `SMTP_FROM` | aucune | une adresse, comme `spendid <noreply@example.com>` | Expéditeur des e-mails                     |

À définir ensemble ou pas du tout. Sans elles, aucun e-mail n'est envoyé : les adresses ne sont pas vérifiées et un mot de passe oublié est réinitialisé par l'administrateur avec [la commande de réinitialisation](./operations#reinitialiser-un-mot-de-passe-oublie). Avec elles, un nouveau compte confirme son adresse par le lien d'un e-mail avant de pouvoir se connecter (le lien est valable une heure, et l'app web en renvoie un autre à la demande), et un mot de passe oublié se réinitialise par un lien envoyé par e-mail, ce qui déconnecte tous les appareils du compte. L'app web ne signale jamais qu'un e-mail n'a pas pu partir, car cela révélerait quelles adresses ont un compte : si rien n'arrive, cherchez `An e-mail could not be sent.` dans les journaux du serveur. L'app web affiche toujours « Mot de passe oublié ? » ; sans elles, sa page invite l'utilisateur à s'adresser à l'administrateur.

## Stockage et limites

| Variable                    | Défaut        | Min | Max       | Rôle                                                   |
| --------------------------- | ------------- | --- | --------- | ------------------------------------------------------ |
| `STORAGE_DIR`               | `/data/media` |     |           | Dossier des pièces jointes et photos                   |
| `LIMIT_PARTICIPANTS`        | `100`         | `1` | `1000`    | Participants par groupe, et membres                    |
| `LIMIT_EXPENSES`            | `10000`       | `1` | `1000000` | Dépenses par groupe                                    |
| `LIMIT_PHOTOS_PER_EXPENSE`  | `5`           | `1` | `20`      | Photos par dépense                                     |
| `LIMIT_PHOTO_MB`            | `5`           | `1` | `20`      | Taille d'une photo, en Mio                             |
| `EVENT_STREAMS_PER_ACCOUNT` | `10`          | `1` | `100`     | Flux d'événements qu'un compte garde ouverts à la fois |
| `IMAGE_ENCODES`             | `2`           | `1` | `16`      | Images réencodées à la fois                            |

Chaque appareil d'un compte garde un flux d'événements, qui le prévient quand un groupe change. Ouvrir un flux de plus que `EVENT_STREAMS_PER_ACCOUNT` ferme le plus ancien, dont l'appareil attend une minute avant de se reconnecter.

Le serveur réencode chaque image envoyée, photo de justificatif ou photo de profil, avant de la stocker, et décoder la plus grande image acceptée prend plus d'une centaine de Mio. Il réencode au plus `IMAGE_ENCODES` images à la fois, et les autres envois attendent leur tour : abaissez-la à 1 sur un serveur qui a peu de mémoire, augmentez-la sur un serveur qui a de la mémoire et des cœurs en réserve.

Les fichiers Compose fixent `STORAGE_DIR` à `/data/media` pour le serveur et le service de sauvegarde : une valeur dans `minimal.env` ou `complete.env` n'y a donc aucun effet. Pour garder les photos ailleurs, montez un volume sur `/data/media` dans les deux services `spendid` et `backup`, accessible en écriture à l'utilisateur `65532`. Avec l'image et votre propre configuration, gardez `STORAGE_DIR` sous `/data`, le volume : un dossier ailleurs est perdu quand le conteneur est recréé.

Une valeur au-dessus de son maximum interrompt le démarrage, avec un message qui nomme la variable et son maximum (`LIMIT_EXPENSES must be at most 1000000.`). Les maximums gardent le solde d'un groupe sous 2^63.

Un groupe compte au plus 1000 catégories, sur toute instance : aucune variable ne change cette limite. En créer une de plus est refusé, et `GET /v1/server` la sert avec les limites ci-dessus.

L'import d'un groupe accepte tout export que le serveur écrit dans ces limites, son corps peut donc être gros : environ 262 Mio avec les valeurs par défaut, et davantage à mesure que `LIMIT_PARTICIPANTS` fois `LIMIT_EXPENSES` grandit. Le serveur garde en mémoire le corps et le groupe qu'il décrit pendant l'import : avec les valeurs par défaut, environ 2 Gio pour un groupe de 10 000 dépenses partagées chacune entre les 100 participants, et jusqu'à environ 4,5 Gio quand chacune est aussi payée par tous. Les imports qui tournent en même temps s'additionnent. Abaissez ces limites sur un serveur qui a moins de mémoire. Toute autre route accepte au plus 1 Mio, ou la taille de sa photo. Un reverse proxy placé devant le serveur doit laisser passer le plus grand corps : voir [corps des requêtes](./reverse-proxy.md#corps-des-requetes).

## Notifications push

spendid n'envoie pas encore de notification push : ces variables sont vérifiées au démarrage, et rien d'autre ne les lit pour l'instant.

| Variable               | Défaut  | Rôle                                                                        |
| ---------------------- | ------- | --------------------------------------------------------------------------- |
| `PUSH_WEBPUSH`         | `false` | `true` activera Web Push                                                    |
| `PUSH_UNIFIEDPUSH`     | `false` | `true` activera UnifiedPush                                                 |
| `PUSH_FCM_RELAY_URL`   | aucune  | URL `https://` d'un relais qui transmet à FCM (celui du projet ou le vôtre) |
| `PUSH_FCM_RELAY_TOKEN` | aucune  | Jeton attendu par le relais. À définir avec `PUSH_FCM_RELAY_URL`            |

Les booléens acceptent `true`, `false`, `1`, `0`, `yes`, `no`, `on` et `off`.

## Journaux

| Variable    | Défaut | Valeurs autorisées                                    | Rôle                               |
| ----------- | ------ | ----------------------------------------------------- | ---------------------------------- |
| `LOG_LEVEL` | `info` | `trace`, `debug`, `info`, `warning`, `error`, `fatal` | Niveau le plus bas écrit en sortie |

Les journaux vont sur la sortie standard, sans donnée personnelle ni montant. Avec `NODE_ENV=production`, comme dans l’image Docker, ce sont des lignes JSON, un objet par ligne. Sinon, comme avec `bun run dev`, c’est du texte coloré, une ligne par événement avec ses champs sous la forme `nom=valeur`. Le niveau `debug` ajoute les étapes du serveur : configuration lue, base ouverte, migrations, une ligne par requête (méthode, motif de la route, statut et durée, jamais le chemin, la requête ni le corps) et les étapes de l’arrêt. Les valeurs des champs susceptibles de porter un secret (mots de passe, jetons, cookies, moyens de paiement, adresses e-mail, numéros de téléphone, URL de base de données et SMTP) sont remplacées par `[masked]`, à toute profondeur. Il en va de même pour les champs `detail`, `where`, `internalQuery` et `hint` d’une erreur journalisée, où la base de données cite des valeurs de lignes.

## Secrets dans des fichiers

`SECRET_KEY`, `SECRET_KEY_PREVIOUS`, `DATABASE_URL` (elle contient le mot de passe de la base) et `SMTP_URL` peuvent être données par un fichier, ce qui les garde hors de l'environnement du conteneur. Définissez `<NOM>_FILE` avec le chemin d'un fichier à la place de la variable elle-même ; le contenu du fichier, sans son retour à la ligne final, est la valeur. Donner à la fois une variable et son `_FILE` est refusé.

```yaml
services:
  spendid:
    environment:
      SECRET_KEY_FILE: /run/secrets/spendid_secret_key
    secrets:
      - spendid_secret_key

secrets:
  spendid_secret_key:
    file: ./secret_key.txt
```

## Rotation de la clé secrète

| Variable              | Défaut | Min | Max     | Rôle                                                                                                                                                       |
| --------------------- | ------ | --- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECRET_KEY_VERSION`  | `1`    | `1` | `32767` | Version de la clé des moyens de paiement que `SECRET_KEY` chiffre                                                                                          |
| `SECRET_KEY_PREVIOUS` | aucune |     |         | Pendant une rotation seulement : le secret de la version précédente, d'au moins 32 octets, utilisé seulement pour déchiffrer. Peut être donnée par fichier |

Chaque moyen de paiement garde la version de la clé qui l'a chiffré. Pour remplacer `SECRET_KEY`, par exemple après une fuite :

1. Donnez à `SECRET_KEY_PREVIOUS` le secret actuel, à `SECRET_KEY` un nouveau, et augmentez `SECRET_KEY_VERSION` de un (`2` la première fois). Redémarrez le serveur : il chiffre avec la nouvelle clé et lit encore les moyens de paiement de l'ancienne.
2. Depuis le dossier de votre fichier Compose, lancez la commande de rechiffrement, qui passe chaque moyen de paiement à la nouvelle clé et journalise leur nombre (`spendid` est le nom du service ; donnez à `--file` le fichier avec lequel vous l'avez démarré) :

   ```sh
   docker compose --file compose.minimal.yaml exec spendid bun src/commands/reencrypt-payment-methods.ts
   ```

   Elle vérifie aussi que les moyens de paiement déjà sur la nouvelle clé se déchiffrent, pour qu'une `SECRET_KEY` changée sans nouvelle `SECRET_KEY_VERSION` ne passe pas inaperçue. Un moyen de paiement qu'elle ne peut pas lire est laissé tel quel et nommé par son identifiant, avec sa cause ; la commande quitte alors avec le code 1.

3. Retirez `SECRET_KEY_PREVIOUS` et redémarrez.

Avec `compose.yaml`, la nouvelle clé va dans `secrets/secret_key` et l'ancienne dans `SECRET_KEY_PREVIOUS` de `complete.env`, avec `SECRET_KEY_VERSION` ; ajoutez `--force-recreate` à la commande `up` qui redémarre le serveur.

Changer `SECRET_KEY` déconnecte toutes les sessions, puisqu'elle les signe aussi : chaque appareil se reconnecte. Terminez une rotation avant d'en commencer une autre : le serveur ne lit que la version actuelle et la précédente. Une sauvegarde faite avant la rotation a besoin de l'ancien secret pour restaurer ses moyens de paiement.

## Arrêt du serveur

Sur `SIGTERM`, que `docker stop` envoie, le serveur cesse d'accepter des requêtes, ferme les flux temps réel ouverts, attend les requêtes en cours, ferme la base de données, puis quitte avec le code 0.
