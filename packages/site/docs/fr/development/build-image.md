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

Démarrez-la ensuite avec l'un des fichiers Compose, comme dans le [démarrage rapide](../self-hosting/quick-start) ou l'[installation avec PostgreSQL](../self-hosting/postgresql), sans rien télécharger. Après une nouvelle construction, `docker compose up --detach --wait` recrée le serveur avec la nouvelle image.

## Variante distroless

L'image par défaut a un shell. Une image plus petite, sans shell ni gestionnaire de paquets, est l'autre cible du même fichier :

```sh
docker build --file docker/Dockerfile --target runtime-distroless --tag ghcr.io/spendid-app/spendid:0.1.0-distroless .
```
