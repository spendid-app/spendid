# Fichiers Compose

Les fichiers d’une instance, tels qu’ils sont dans le dossier `docker/` du dépôt à la version 0.1.0. Prenez l’un des deux ensembles, jamais les deux sur la même machine : ils appartiennent au même projet, `spendid`, et partagent le volume `spendid-data`.

Dans les deux, le serveur tourne avec un utilisateur sans privilège (`65532`), sans aucune capacité Linux : un dossier de la machine monté sur `/data` doit appartenir à cet utilisateur, et même `--user 0` ne donne pas les droits de root dans son conteneur.

## Avec SQLite

Un seul conteneur, la base de données et les médias sur le volume `spendid-data`. Le fichier [compose.minimal.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.minimal.yaml) :

<<< ../../../../../docker/compose.minimal.yaml{yaml}

Ses trois variables obligatoires sont dans `.env`, à côté de lui ([minimal.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/minimal.env) dans le dépôt). Toute autre [variable](./configuration) peut y être ajoutée :

<<< ../../../../../docker/minimal.env{ini}

## Avec PostgreSQL

Le serveur et PostgreSQL 19, la base de données sur le volume `pgdata` et les médias sur `spendid-data`. Le fichier [compose.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.yaml) :

<<< ../../../../../docker/compose.yaml{yaml}

Ses variables sont dans `.env`, à côté de lui ([complete.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/complete.env) dans le dépôt), où une variable vide compte comme absente. `DATABASE_URL` n’en fait pas partie : `compose.yaml` la construit à partir de `POSTGRES_PASSWORD`.

<<< ../../../../../docker/complete.env{ini}

## Service de sauvegarde

Aucun des deux fichiers n’a de service de sauvegarde : [sauvegarder chaque jour](./backup#sauvegarder-chaque-jour) donne le bloc à y ajouter, et le script qu’il lance.

## Choisir une autre image

Les fichiers Compose nomment l’image de leur propre version, `ghcr.io/spendid-app/spendid:0.1.0`. Il n’y a pas de tag `latest` : une instance ne change de version que lorsque vous la [mettez à jour](./maintenance#mettre-a-jour).

`SPENDID_TAG`, dans `.env`, choisit un autre tag, et l’emporte sur la version de `compose.yaml` : changez-le aussi quand vous [mettez à jour](./maintenance#mettre-a-jour). Celui en `-distroless` est une image plus petite, sans shell ni gestionnaire de paquets :

```ini
SPENDID_TAG=0.1.0-distroless
SPENDID_BACKUP_TAG=0.1.0
```

`SPENDID_BACKUP_TAG` sert au [service de sauvegarde](./backup#sauvegarder-chaque-jour), qui demande l’image par défaut avec SQLite.
