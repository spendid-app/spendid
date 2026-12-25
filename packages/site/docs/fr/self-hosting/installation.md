# Installation

spendid est en cours de développement et rien n'est encore publié :

- **Aucune image n'est publiée.** Vous la construisez à partir des sources, ce qui prend une ou deux minutes.
- **L'application web est incomplète, et il n'y a pas encore d'application mobile.** Ce que vous installez, c'est le serveur, son [API](../api/reference) et l'application web, que le serveur sert à la racine de l'instance.
- Jusqu'à la première version publiée, une mise à jour peut demander une nouvelle base de données. Ne confiez pas à votre instance des données que vous ne pouvez pas vous permettre de perdre.

## Prérequis

- Une machine Linux, amd64 ou arm64, avec Docker Engine 25 ou plus récent et son plugin Compose.
- `git`, `openssl` et `curl`.

Les commandes ci-dessous utilisent `docker` sans `sudo` : ajoutez `sudo` si votre utilisateur n'est pas dans le groupe `docker`.

## Construire l'image

Récupérez les sources :

<!-- not-run-in-ci -->

```sh
git clone https://github.com/spendid-app/spendid.git
cd spendid
```

Construisez l'image sous le nom qu'attendent les fichiers Compose, pour que rien ne soit téléchargé d'un registre, puis allez dans le dossier de ces fichiers. Toutes les autres commandes de cette page se lancent depuis là. La construction compile aussi l'application web, et l'image la contient : aucun autre conteneur ne la sert.

```sh
docker build --file docker/Dockerfile --tag ghcr.io/spendid-app/spendid:0.1.0 .
cd docker
```

Deux fichiers Compose sont fournis. Choisissez-en un : [SQLite ou PostgreSQL](./operations#sqlite-ou-postgresql) explique le choix, et il n'y a pas de migration automatique de l'un vers l'autre.

## Installer avec SQLite

`compose.minimal.yaml` démarre un seul conteneur, avec la base de données et les médias sur le volume `spendid-data`. Ses trois variables obligatoires sont dans `minimal.env` : générez-y une clé secrète.

```sh
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -base64 48)|" minimal.env
```

Gardez une copie de cette clé à part de vos [sauvegardes](./backup#quoi-sauvegarder). `BASE_URL` vaut `http://localhost:3000`, ce qui convient à un essai : avant que d'autres appareils n'utilisent l'instance, donnez-lui l'adresse qu'ils ouvrent, comme `http://192.168.1.10:3000` sur un réseau privé ou `https://spendid.example.com` (voir [accès réseau](./network-access)).

Démarrez le serveur et vérifiez qu'il répond, puis qu'il sert l'application web :

```sh
docker compose --file compose.minimal.yaml up --detach --wait
curl --fail http://localhost:3000/health
curl --fail --silent --show-error http://localhost:3000/ | grep --quiet '<div id="app"'
```

L'application web s'ouvre à `http://localhost:3000` dans un navigateur, ou à votre `BASE_URL`.

Créez le premier compte, gardez le jeton de session que le serveur renvoie, puis relisez le profil :

```sh
token="$(curl --fail --silent --show-error --dump-header - --output /dev/null \
  --header "Content-Type: application/json" \
  --data '{"email":"alice@example.org","password":"correct horse battery staple","name":"Alice"}' \
  http://localhost:3000/auth/sign-up/email | tr -d '\r' | sed -n 's/^set-auth-token: //Ip')"
curl --fail --header "Authorization: Bearer $token" http://localhost:3000/v1/users/me
```

Utilisez votre propre adresse et votre propre mot de passe. Pour arrêter le serveur en gardant ses données :

```sh
docker compose --file compose.minimal.yaml down
```

::: danger
`down --volumes` supprime les volumes, et avec eux tous les comptes, groupes et photos.
:::

## Installer avec PostgreSQL

`compose.yaml` démarre le serveur et PostgreSQL 19. La base de données est sur le volume `pgdata`, les médias sur `spendid-data`. Le mot de passe de la base, son URL et la clé secrète sont des [fichiers](./configuration#secrets-dans-des-fichiers) de `docker/secrets/`, que git ignore ; toutes les autres variables sont dans `complete.env`.

Créez les trois secrets :

```sh
mkdir -m 700 secrets
openssl rand -base64 48 > secrets/secret_key
openssl rand -hex 32 > secrets/postgres_password
printf 'postgres://spendid:%s@postgres:5432/spendid' "$(cat secrets/postgres_password)" > secrets/database_url
chmod 644 secrets/*
```

Le serveur tourne avec un utilisateur non privilégié (`65532`) et Docker lui remet chaque fichier avec les permissions qu'il a sur votre machine, d'où des fichiers lisibles par tous dans un dossier où vous seul pouvez entrer. Gardez une copie de `secrets/secret_key` à part de vos sauvegardes.

Indiquez l'URL publique de votre instance dans `complete.env` (`http://localhost:3000` convient à un essai) :

```sh
sed -i "s|^BASE_URL=.*|BASE_URL=http://localhost:3000|" complete.env
```

Démarrez les deux conteneurs, vérifiez que le serveur répond, et créez le premier compte :

```sh
docker compose --file compose.yaml up --detach --wait
curl --fail http://localhost:3000/health
token="$(curl --fail --silent --show-error --dump-header - --output /dev/null \
  --header "Content-Type: application/json" \
  --data '{"email":"alice@example.org","password":"correct horse battery staple","name":"Alice"}' \
  http://localhost:3000/auth/sign-up/email | tr -d '\r' | sed -n 's/^set-auth-token: //Ip')"
curl --fail --header "Authorization: Bearer $token" http://localhost:3000/v1/users/me
```

Pour les arrêter en gardant leurs données :

```sh
docker compose --file compose.yaml down
```

Le mot de passe de PostgreSQL n'est lu qu'à la création de la base : modifier `secrets/postgres_password` plus tard ne change pas le mot de passe d'une base existante.

Les deux fichiers Compose appartiennent au même projet et utilisent le même volume `spendid-data` : n'en lancez qu'un seul sur une machine.

## Avant d'ouvrir l'instance à d'autres

- Choisissez comment ils l'atteignent : [accès réseau](./network-access) couvre un réseau privé, Tailscale et un tunnel Cloudflare. Avec votre propre domaine, placez devant elle un [reverse proxy](./reverse-proxy) avec HTTPS, et voyez [derrière un reverse proxy](./operations#derriere-un-reverse-proxy).
- Quiconque atteint le serveur peut s'inscrire : donnez à [`REGISTRATION`](./configuration#inscription) la valeur `invite` ou `closed`.
- Configurez l'[e-mail](./configuration#e-mail) si vous voulez des adresses vérifiées et la réinitialisation des mots de passe.
- Mettez en place des [sauvegardes](./backup), et testez une restauration.

Après une modification d'un fichier env, `docker compose --file <file> up --detach` recrée le conteneur avec elle.
