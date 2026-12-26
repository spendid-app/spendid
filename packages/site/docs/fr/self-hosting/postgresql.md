# Installer avec PostgreSQL

Deux conteneurs, le serveur et sa base de données PostgreSQL 19, pour une instance avec beaucoup d'utilisateurs. Pour une famille ou une petite équipe, le [démarrage rapide](./quick-start) avec SQLite est plus simple : voir [comment choisir](./#sqlite-ou-postgresql).

Il vous faut la même machine que pour le démarrage rapide : Linux, amd64 ou arm64, avec Docker Engine 25 ou plus récent et son plugin Compose.

## 1. Télécharger les fichiers

```sh
mkdir spendid
cd spendid
curl --fail --silent --show-error --location --output compose.yaml \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/compose.yaml
curl --fail --silent --show-error --location --output complete.env \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/complete.env
```

Lancez toutes les autres commandes depuis ce dossier. La page des [fichiers Compose](./compose-files#avec-postgresql) affiche les deux fichiers.

## 2. Créer les secrets

La clé secrète, le mot de passe de la base et son URL sont des [fichiers](./configuration#secrets-dans-des-fichiers) du dossier `secrets` :

```sh
mkdir -m 700 secrets
openssl rand -base64 48 > secrets/secret_key
openssl rand -hex 32 > secrets/postgres_password
printf 'postgres://spendid:%s@postgres:5432/spendid' "$(cat secrets/postgres_password)" > secrets/database_url
chmod 644 secrets/*
```

Gardez une copie de `secrets/secret_key` dans un gestionnaire de mots de passe.

Le serveur tourne avec un utilisateur non privilégié (`65532`) et Docker lui remet chaque fichier avec les permissions qu'il a sur votre machine : les fichiers sont lisibles par tous, dans un dossier où vous seul pouvez entrer.

## 3. Indiquer l'adresse

`BASE_URL`, dans `complete.env`, est l'adresse que vous taperez dans le navigateur. Donnez-lui celle que vous voulez, `http://localhost:3000` pour un essai sur cette même machine :

```sh
sed -i "s|^BASE_URL=.*|BASE_URL=http://localhost:3000|" complete.env
```

## 4. Démarrer le serveur

```sh
docker compose up --detach --wait
```

Vérifiez que le serveur atteint sa base de données :

```sh
curl --fail http://localhost:3000/ready
```

## 5. Créer votre compte

Ouvrez votre adresse dans un navigateur et choisissez **No account yet? Sign up**. Suivez ensuite [la fin du démarrage rapide](./quick-start#ensuite), vos réglages étant dans `complete.env`.

`docker compose down` arrête les deux conteneurs et garde leurs données.

::: warning
PostgreSQL ne lit son mot de passe qu'à la création de la base : modifier `secrets/postgres_password` plus tard ne change pas celui d'une base existante.
:::
