# Fichiers Compose

Les fichiers d'une instance, tels qu'ils sont dans le dossier `docker/` du dépôt à la version 0.1.0. Prenez l'un des deux ensembles, jamais les deux sur la même machine : ils appartiennent au même projet, `spendid`, et partagent le volume `spendid-data`.

## Avec SQLite

Un seul conteneur, la base de données et les médias sur le volume `spendid-data`. Le fichier [compose.minimal.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.minimal.yaml) :

<<< ../../../../../docker/compose.minimal.yaml{yaml}

Ses trois variables obligatoires sont dans [minimal.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/minimal.env). Toute autre [variable](./configuration) peut y être ajoutée :

<<< ../../../../../docker/minimal.env{ini}

## Avec PostgreSQL

Le serveur et PostgreSQL 19, la base de données sur le volume `pgdata` et les médias sur `spendid-data`. Le fichier [compose.yaml](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.yaml) :

<<< ../../../../../docker/compose.yaml{yaml}

L'URL de la base, son mot de passe et la clé secrète sont des fichiers de `secrets/`. Toutes les autres variables sont dans [complete.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/complete.env), où une variable vide compte comme absente. Laissez-y `DATABASE_URL` et `SECRET_KEY` vides : donner à la fois une variable et son fichier est refusé.

<<< ../../../../../docker/complete.env{ini}

## Service de sauvegarde

Les deux fichiers Compose ont un service `backup`, désactivé tant que vous ne l'[activez](./backup#sauvegarder-chaque-jour) pas. Il lit [backup.env](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/backup.env) et lance [backup.sh](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/backup.sh) :

<<< ../../../../../docker/backup.env{ini}

::: details backup.sh

<<< ../../../../../docker/backup.sh{sh}

:::

## Choisir une autre image

Les fichiers Compose nomment l'image de leur propre version, `ghcr.io/spendid-app/spendid:0.1.0`. Il n'y a pas de tag `latest` : une instance ne change de version que lorsque vous la [mettez à jour](./maintenance#mettre-a-jour).

`SPENDID_TAG`, dans un fichier nommé `.env` à côté du fichier Compose, choisit un autre tag. Celui en `-distroless` est une image plus petite, sans shell ni gestionnaire de paquets :

```ini
SPENDID_TAG=0.1.0-distroless
SPENDID_BACKUP_TAG=0.1.0
```

Les commandes de [sauvegarde et restauration](./backup) qui lancent `sh`, ainsi que le service de sauvegarde avec SQLite, demandent l'image par défaut, que `SPENDID_BACKUP_TAG` donne à ce service.
