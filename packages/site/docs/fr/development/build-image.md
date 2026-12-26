# Construire l'image

Une instance utilise normalement l'image publiée : voir l'[auto-hébergement](../self-hosting/). Construisez-la vous-même pour essayer une modification, ou pour faire tourner une version qui n'est pas publiée.

Il vous faut Docker et `git`. La construction prend une ou deux minutes.

## Image par défaut

Récupérez les sources :

<!-- not-run-in-ci -->

```sh
git clone https://github.com/spendid-app/spendid.git
cd spendid
```

Construisez l'image depuis la racine du dépôt, sous le nom qu'attendent les fichiers Compose, pour que Docker l'utilise au lieu de télécharger celle qui est publiée :

```sh
docker build --file docker/Dockerfile --tag ghcr.io/spendid-app/spendid:0.1.0 .
```

La construction compile aussi l'application web, et l'image la contient : aucun autre conteneur ne la sert. L'image est faite pour l'architecture de votre machine, amd64 ou arm64.

Démarrez-la ensuite, avec les fichiers du [démarrage rapide](../self-hosting/quick-start) ou de l'[installation avec PostgreSQL](../self-hosting/postgresql) dans un dossier à part, ou depuis les sources. Depuis les sources, créez `docker/.env` avec le contenu de `docker/minimal.env`, définissez sa `SECRET_KEY`, puis nommez le fichier Compose : dans `docker/`, `docker compose` seul prend `compose.yaml`, qui démarre PostgreSQL.

<!-- not-run-in-ci -->

```sh
docker compose --file docker/compose.minimal.yaml up --detach --wait
```

Après une nouvelle construction, la même commande recrée le serveur avec la nouvelle image.

## Variante distroless

L'image par défaut a un shell. Une image plus petite, sans shell ni gestionnaire de paquets, est l'autre cible du même fichier :

```sh
docker build --file docker/Dockerfile --target runtime-distroless --tag ghcr.io/spendid-app/spendid:0.1.0-distroless .
```
