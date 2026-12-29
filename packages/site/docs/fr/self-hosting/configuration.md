# Variables d’environnement

Le serveur se configure uniquement par des variables d’environnement, dans le fichier `.env` à côté de votre `compose.yaml`. Écrivez une variable par ligne, puis [appliquez le changement](./maintenance#changer-un-reglage) :

```ini
REGISTRATION=invite
INVITE_CODE=a-code-of-your-choice
```

Seules les trois [variables obligatoires](#variables-obligatoires) sont à définir. Une valeur vide, comme `LIMIT_EXPENSES=`, compte comme absente : la valeur par défaut s’applique. Les booléens acceptent `true`, `false`, `1`, `0`, `yes`, `no`, `on` et `off`.

Les valeurs sont lues et vérifiées une seule fois, au démarrage. Si l’une manque ou est invalide, le serveur refuse de démarrer, journalise les variables en cause (jamais leurs valeurs) et se termine avec le code 1.

## Variables obligatoires

| Variable       | Format                                                                                | Rôle                                                                                       |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL` | `postgres://user:password@host:5432/name`, `postgresql://…` ou `sqlite:///data/db.db` | La base de données, voir [Base de données](#base-de-donnees). Peut être donnée par fichier |
| `BASE_URL`     | URL `http://…` ou `https://…`                                                         | URL publique de l’instance, telle que les navigateurs et l’application l’atteignent        |
| `SECRET_KEY`   | texte d’au moins 32 octets                                                            | Signatures et chiffrement des moyens de paiement. Peut être donnée par fichier             |

`BASE_URL` doit être l’adresse que les navigateurs ouvrent, et son protocole décide du cookie de session : `Secure` avec `https://`, sans `Secure` avec `http://`, réservé à un réseau privé. Voir [accès réseau](./network-access).

Générez une clé avec `openssl rand -hex 32`, ou avec un gestionnaire de mots de passe, en lettres et chiffres seulement : Compose lit certains symboles, comme `$`, comme sa propre syntaxe. Conservez-la à part de vos sauvegardes : sans elle, les moyens de paiement enregistrés ne peuvent plus être déchiffrés.

## Inscription

| Variable       | Défaut | Valeurs autorisées         | Rôle                                                                                                                                                                |
| -------------- | ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REGISTRATION` | `open` | `open`, `invite`, `closed` | `open` : tout le monde peut s’inscrire. `invite` : il faut `INVITE_CODE` ou un lien d’invitation de groupe valide. `closed` : aucune inscription, même avec un lien |
| `INVITE_CODE`  | aucune | De 12 à 128 caractères     | Code d’inscription. Obligatoire quand `REGISTRATION` vaut `invite`                                                                                                  |

## E-mail

| Variable    | Défaut | Format                                             | Rôle                                       |
| ----------- | ------ | -------------------------------------------------- | ------------------------------------------ |
| `SMTP_URL`  | aucune | `smtp://user:password@host:587` ou `smtps://…`     | Serveur SMTP. Peut être donnée par fichier |
| `SMTP_FROM` | aucune | une adresse, comme `spendid <noreply@example.com>` | Expéditeur des e-mails                     |

À définir ensemble ou pas du tout. Sans elles, aucun e-mail n’est envoyé : les adresses ne sont pas vérifiées et un mot de passe oublié est réinitialisé par l’administrateur avec [la commande de réinitialisation](./maintenance#reinitialiser-un-mot-de-passe-oublie). Avec elles, un nouveau compte confirme son adresse par le lien d’un e-mail avant de pouvoir se connecter (le lien est valable une heure, et l’application web en renvoie un autre à la demande), et un mot de passe oublié se réinitialise par un lien envoyé par e-mail, ce qui déconnecte tous les appareils du compte. L’application web ne signale jamais qu’un e-mail n’a pas pu partir, car cela révélerait quelles adresses ont un compte : si rien n’arrive, cherchez `An e-mail could not be sent.` dans les journaux du serveur. L’application web affiche toujours **Mot de passe oublié ?** ; sans elles, sa page invite l’utilisateur à s’adresser à l’administrateur.

## Serveur

| Variable             | Défaut  | Min | Max     | Rôle                                                                                                                                                                                           |
| -------------------- | ------- | --- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`               | `3000`  | `1` | `65535` | Port d’écoute du serveur. Ne la définissez pas avec les fichiers Compose, dont les `ports` attendent 3000 : pour servir un autre port, changez le premier `3000` de cette ligne, et `BASE_URL` |
| `WEB_URLS`           | vide    |     |         | Origines supplémentaires autorisées, URL `http(s)://` séparées par des virgules. Sans elle, seule `BASE_URL` est autorisée                                                                     |
| `TRUST_PROXY`        | `false` |     |         | `true` lit l’IP réelle d’un client dans la dernière adresse de `X-Forwarded-For` ; à activer seulement [derrière un reverse proxy](./reverse-proxy#preparer-spendid)                           |
| `MIN_CLIENT_VERSION` | aucune  |     |         | Plus ancienne version acceptée de l’application mobile, au format `major.minor.patch` (par exemple `1.4.0`). Sans elle, toutes sont acceptées                                                  |

`SPENDID_BIND_ADDRESS`, aussi dans `.env`, est lue par les fichiers Compose et non par le serveur : c’est l’adresse de la machine sur laquelle Docker publie le port, `127.0.0.1` par défaut. L’[accès réseau](./network-access#http-simple-sur-un-reseau-prive) dit quand la changer.

Le serveur répond au [CORS](https://fetch.spec.whatwg.org/#http-cors-protocol) pour l’origine de `BASE_URL` et celles de `WEB_URLS`, avec les identifiants : un client web servi depuis l’une d’elles peut appeler l’API depuis un navigateur, et toute autre origine ne reçoit aucun en-tête CORS. Le cookie de session ne circule qu’entre un client et une instance du même site (même schéma et même domaine enregistrable, comme `app.example.com` et `spendid.example.com`) ; un client d’un autre site se connecte avec le jeton porteur à la place.

Une écriture (toute méthode sauf `GET`, `HEAD` et `OPTIONS`) dont l’`Origin` n’est ni celle de `BASE_URL` ni l’une de `WEB_URLS` est refusée avec un 403 `origin_not_allowed`, de même qu’une écriture qui porte le cookie de session sans `Origin`. La connexion, l’inscription, le changement et la réinitialisation du mot de passe et le renvoi de l’e-mail de vérification sont limités par adresse IP (par réseau /64 en IPv6) et par compte, dans la mémoire du serveur ; au-delà de la limite, elles répondent 429 avec un en-tête `retry-after`. Derrière un reverse proxy, activez `TRUST_PROXY` pour que la limite compte chaque client et non le proxy.

`BETTER_AUTH_TELEMETRY`, lue par la bibliothèque d’authentification, doit rester absente ou valoir `false` : le serveur refuse de démarrer quand elle active la télémétrie.

L’application envoie sa plateforme et sa version dans l’en-tête `x-spendid-client` (`android/1.4.0`). En dessous de `MIN_CLIENT_VERSION`, les routes de synchronisation répondent 426 `client_too_old` et l’application affiche « mise à jour requise » sans perdre ses modifications en attente. Une requête sans l’en-tête (web, scripts) est acceptée ; un en-tête mal formé est refusé avec un 400. La route publique `GET /v1/server` sert `MIN_CLIENT_VERSION`, avec la version, le mode d’inscription et les limites du serveur, à tout client, même trop ancien.

### Limites de débit

Les routes qui coûtent davantage au serveur sont limitées de la même façon, par compte et par adresse IP :

| Requêtes                                                                        | Par compte        | Par adresse IP     |
| ------------------------------------------------------------------------------- | ----------------- | ------------------ |
| Arrivées par un lien d’invitation                                               | 5 par minute      | 20 par minute      |
| Imports d’un groupe                                                             | 10 par heure      | 30 par heure       |
| Exports : exports JSON et CSV d’un groupe, export d’un compte, comptés ensemble | 30 par heure      | 100 par heure      |
| Envois d’images : photos de reçus et photo de profil, comptés ensemble          | 50 par 10 minutes | 150 par 10 minutes |

Un export lit son groupe en courtes transactions de 200 dépenses, tel que le groupe était au début de l’export : sur SQLite, le serveur répond aux autres requêtes entre deux d’entre elles. Une écriture dans le groupe pendant l’export le fait recommencer ; après trois recommencements, l’export lit le groupe en une seule transaction, pendant laquelle un serveur SQLite ne répond à rien d’autre.

## Base de données

| Variable             | Défaut | Min | Rôle                                                   |
| -------------------- | ------ | --- | ------------------------------------------------------ |
| `DATABASE_URL`       | aucune |     | Voir [Variables obligatoires](#variables-obligatoires) |
| `POSTGRES_POOL_SIZE` | `10`   | `1` | Connexions du pool PostgreSQL ; ignorée avec SQLite    |

Avec SQLite, le chemin suit la forme d’une URL de fichier : `sqlite:///data/spendid.db` ouvre `/data/spendid.db`, sur le volume `/data` de l’image. Le chemin est absolu et se termine par le nom du fichier ; le serveur crée ce fichier et ses dossiers manquants.

::: details Les chemins sur chaque système

| `DATABASE_URL`                     | Linux et macOS     | Windows                                               |
| ---------------------------------- | ------------------ | ----------------------------------------------------- |
| `sqlite:///data/spendid.db`        | `/data/spendid.db` | `\data\spendid.db`, sur le lecteur du dossier courant |
| `sqlite:///C:/data/spendid.db`     | non prévu          | `C:\data\spendid.db`                                  |
| `sqlite://server/share/spendid.db` | refusée            | `\\server\share\spendid.db`, sur un partage réseau    |

:::

Un chemin relatif (`sqlite:spendid.db`), un chemin qui se termine par `/` et, sous Linux et macOS, un hôte autre que `localhost` sont refusés : le serveur s’arrête et nomme `DATABASE_URL`, sans sa valeur. Il s’arrête aussi lorsque le fichier ne peut être ni créé ni ouvert. Écrivez `%20` pour une espace.

Le serveur crée lui-même ses tables : à chaque démarrage, avant d’accepter des requêtes, il applique les migrations qui manquent à la base, si bien qu’une base vide comme une mise à jour ne demandent aucune étape. Quand une migration échoue, aucune n’est gardée et le serveur s’arrête avec une erreur ; il refuse aussi de démarrer quand une migration déjà appliquée a été modifiée. Avec PostgreSQL, deux serveurs démarrés en même temps s’attendent et appliquent chaque migration une seule fois.

## Stockage et limites

| Variable                    | Défaut        | Min | Max       | Rôle                                                   |
| --------------------------- | ------------- | --- | --------- | ------------------------------------------------------ |
| `STORAGE_DIR`               | `/data/media` |     |           | Dossier des pièces jointes et photos                   |
| `LIMIT_PARTICIPANTS`        | `100`         | `1` | `1000`    | Participants par groupe, et membres                    |
| `LIMIT_EXPENSES`            | `10000`       | `1` | `1000000` | Dépenses par groupe                                    |
| `LIMIT_PHOTOS_PER_EXPENSE`  | `5`           | `1` | `20`      | Photos par dépense                                     |
| `LIMIT_PHOTO_MB`            | `5`           | `1` | `20`      | Taille d’une photo, en Mio                             |
| `EVENT_STREAMS_PER_ACCOUNT` | `10`          | `1` | `100`     | Flux d’événements qu’un compte garde ouverts à la fois |
| `IMAGE_ENCODES`             | `2`           | `1` | `16`      | Images réencodées à la fois                            |

Chaque appareil d’un compte garde un flux d’événements, qui le prévient quand un groupe change. Ouvrir un flux de plus que `EVENT_STREAMS_PER_ACCOUNT` ferme le plus ancien, dont l’appareil attend une minute avant de se reconnecter.

Le serveur réencode chaque image envoyée, photo de reçu ou photo de profil, avant de la stocker, et décoder la plus grande image acceptée prend plus d’une centaine de Mio. Il réencode au plus `IMAGE_ENCODES` images à la fois, et les autres envois attendent leur tour : abaissez-la à 1 sur un serveur qui a peu de mémoire, augmentez-la sur un serveur qui a de la mémoire et des cœurs en réserve.

Les fichiers Compose, et le [service de sauvegarde](./backup#sauvegarder-chaque-jour), fixent `STORAGE_DIR` à `/data/media` : une valeur dans `.env` n’y a donc aucun effet. Pour garder les photos ailleurs, montez un volume sur `/data/media` dans les deux services `spendid` et `backup`, accessible en écriture à l’utilisateur `65532`. Avec l’image et votre propre configuration, gardez `STORAGE_DIR` sous `/data`, le volume : un dossier ailleurs est perdu quand le conteneur est recréé.

Une valeur au-dessus de son maximum interrompt le démarrage, avec un message qui nomme la variable et son maximum (`LIMIT_EXPENSES must be at most 1000000.`). Les maximums gardent le solde d’un groupe sous 2^63.

Un groupe compte au plus 1000 catégories, sur toute instance : aucune variable ne change cette limite. En créer une de plus est refusé, et `GET /v1/server` la sert avec les limites ci-dessus.

L’import d’un groupe accepte tout export que le serveur écrit dans ces limites, son corps peut donc être gros : environ 262 Mio avec les valeurs par défaut, et davantage à mesure que `LIMIT_PARTICIPANTS` fois `LIMIT_EXPENSES` grandit. Le serveur garde en mémoire le corps et le groupe qu’il décrit pendant l’import : avec les valeurs par défaut, environ 2 Gio pour un groupe de 10 000 dépenses partagées chacune entre les 100 participants, et jusqu’à environ 4,5 Gio quand chacune est aussi payée par tous. Il en reçoit au plus trois à la fois, un par compte, chacun en cinq minutes au plus, et en traite un seul à la fois : un autre est refusé avec 429 `rate_limited`, à renvoyer plus tard. Sur un serveur qui a moins de mémoire, abaissez ces limites.

`SPENDID_MEMORY`, aussi dans `.env`, est lue par les fichiers Compose et non par le serveur : c’est la mémoire que Docker accorde au plus au serveur, `5g` par défaut, où tient un import dans les limites par défaut. **Augmentez-la si vous augmentez `LIMIT_PARTICIPANTS` ou `LIMIT_EXPENSES`** (par exemple `SPENDID_MEMORY=8g`) : au-delà, Docker arrête le serveur puis le redémarre. Toute autre route accepte au plus 1 Mio, ou la taille de sa photo. Un reverse proxy placé devant le serveur doit laisser passer le plus grand corps : voir [corps des requêtes](./reverse-proxy#corps-des-requetes).

## Journaux

| Variable    | Défaut | Valeurs autorisées                                    | Rôle                               |
| ----------- | ------ | ----------------------------------------------------- | ---------------------------------- |
| `LOG_LEVEL` | `info` | `trace`, `debug`, `info`, `warning`, `error`, `fatal` | Niveau le plus bas écrit en sortie |

Les journaux vont sur la sortie standard, sans donnée personnelle ni montant. Avec `NODE_ENV=production`, comme dans l’image Docker, ce sont des lignes JSON, un objet par ligne. Sinon, comme avec `bun run dev`, c’est du texte coloré, une ligne par événement avec ses champs sous la forme `name=value`. Le niveau `debug` ajoute les étapes du serveur : configuration lue, base ouverte, migrations, une ligne par requête (méthode, motif de la route, statut et durée, jamais le chemin, la requête ni le corps) et les étapes de l’arrêt. Les valeurs des champs susceptibles de porter un secret (mots de passe, jetons, cookies, moyens de paiement, adresses e-mail, numéros de téléphone, URL de base de données et SMTP) sont remplacées par `[masked]`, à toute profondeur. Il en va de même pour les champs `detail`, `where`, `internalQuery` et `hint` d’une erreur journalisée, où la base de données cite des valeurs de lignes.

## Notifications push

spendid n’envoie pas encore de notification push : ces variables sont vérifiées au démarrage, et rien d’autre ne les lit pour l’instant.

| Variable               | Défaut  | Rôle                                                                        |
| ---------------------- | ------- | --------------------------------------------------------------------------- |
| `PUSH_WEBPUSH`         | `false` | `true` activera Web Push                                                    |
| `PUSH_UNIFIEDPUSH`     | `false` | `true` activera UnifiedPush                                                 |
| `PUSH_FCM_RELAY_URL`   | aucune  | URL `https://` d’un relais qui transmet à FCM (celui du projet ou le vôtre) |
| `PUSH_FCM_RELAY_TOKEN` | aucune  | Jeton attendu par le relais. À définir avec `PUSH_FCM_RELAY_URL`            |

## Secrets dans des fichiers

`SECRET_KEY`, `SECRET_KEY_PREVIOUS`, `DATABASE_URL` (elle contient le mot de passe de la base) et `SMTP_URL` peuvent être données par un fichier, ce qui les garde hors de l’environnement du conteneur. Définissez `<NOM>_FILE` avec le chemin d’un fichier à la place de la variable elle-même ; le contenu du fichier, sans son retour à la ligne final, est la valeur. Donner à la fois une variable et son `_FILE` est refusé.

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

Le fichier Compose avec [PostgreSQL](./postgresql) donne ces valeurs comme variables. Pour les donner par des fichiers, créez les fichiers `secrets/secret_key`, `secrets/postgres_password` et `secrets/database_url` (`postgres://spendid:<password>@postgres:5432/spendid`), videz `SECRET_KEY` et `POSTGRES_PASSWORD` dans `.env`, puis donnez aux services de `compose.yaml` les variables `_FILE` à la place de `DATABASE_URL` et de `POSTGRES_PASSWORD` :

```yaml
services:
  spendid:
    environment:
      DATABASE_URL_FILE: /run/secrets/database_url
      SECRET_KEY_FILE: /run/secrets/secret_key
    secrets:
      - database_url
      - secret_key
  postgres:
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password
    secrets:
      - postgres_password

secrets:
  database_url:
    file: ./secrets/database_url
  secret_key:
    file: ./secrets/secret_key
  postgres_password:
    file: ./secrets/postgres_password
```

Le serveur tourne avec un utilisateur non privilégié (`65532`) et Docker lui remet chaque fichier avec les permissions qu’il a sur votre machine : rendez les fichiers lisibles par tous (`chmod 644`), dans un dossier où vous seul pouvez entrer (`chmod 700`). Si vous avez ajouté le [service de sauvegarde](./backup#sauvegarder-chaque-jour), donnez-lui aussi `DATABASE_URL_FILE` et le secret `database_url`. Après une modification du seul contenu d’un fichier, lancez `docker compose up --detach --wait --force-recreate`.

## Version de la clé secrète

| Variable              | Défaut | Min | Max     | Rôle                                                                                                                                                       |
| --------------------- | ------ | --- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECRET_KEY_VERSION`  | `1`    | `1` | `32767` | Version de la clé des moyens de paiement que `SECRET_KEY` chiffre                                                                                          |
| `SECRET_KEY_PREVIOUS` | aucune |     |         | Pendant une rotation seulement : le secret de la version précédente, d’au moins 32 octets, utilisé seulement pour déchiffrer. Peut être donnée par fichier |

[Remplacer la clé secrète](./maintenance#remplacer-la-cle-secrete) explique comment la changer, étape par étape.
