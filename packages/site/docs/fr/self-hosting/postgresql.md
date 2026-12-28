# Installer avec PostgreSQL

Deux conteneurs, le serveur et sa base de données PostgreSQL 19, pour une instance avec beaucoup d’utilisateurs. Pour une famille ou une petite équipe, le [démarrage rapide](./quick-start) avec SQLite est plus simple : voir [comment choisir](./#sqlite-ou-postgresql).

Il vous faut la même machine que pour le démarrage rapide : Linux, amd64 ou arm64, avec Docker Engine 25 ou plus récent et son plugin Compose.

::: warning
Ne suivez pas cette page sur une machine qui fait déjà tourner l’instance SQLite du démarrage rapide : les deux appartiennent au projet Compose `spendid` et partagent le volume des photos. Les comptes sembleraient perdus, et le serveur mettrait les photos de côté, puis les effacerait un mois plus tard. Il n’y a pas de [migration](./#sqlite-ou-postgresql) de SQLite vers PostgreSQL.
:::

## 1. Créer les deux fichiers

Créez un dossier nommé `spendid`, réservé à cette instance, et placez-y deux fichiers.

`compose.yaml` ([sur GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.yaml)) :

::: code-group

<<< ../../../../../docker/compose.yaml{yaml} [compose.yaml]

:::

`.env` liste les [variables](./configuration) du serveur ([sur GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/complete.env)). Une variable vide compte comme absente :

::: code-group

<<< ../../../../../docker/complete.env{ini} [.env]

:::

Lancez toutes les commandes de cette page depuis ce dossier.

## 2. Définir le mot de passe et la clé secrète

Dans `.env`, donnez à deux variables une longue valeur aléatoire faite de lettres et de chiffres, différente pour chacune :

- `POSTGRES_PASSWORD`, le mot de passe de la base de données. Compose le place dans l’adresse de la base : n’utilisez aucun autre caractère.
- `SECRET_KEY`, qui protège les sessions et les moyens de paiement. Gardez-en une copie dans un gestionnaire de mots de passe.

Chacune ressemble à `k7Qm2xVd…9aLp`, avec 64 caractères. Un gestionnaire de mots de passe peut les générer, ou la commande `openssl rand -hex 32`.

`.env` n’a pas de `DATABASE_URL` : `compose.yaml` construit cette adresse de la base à partir de `POSTGRES_PASSWORD`. Pour utiliser un serveur PostgreSQL que vous avez déjà, écrivez-y son adresse, puis retirez le service `postgres` et les lignes `depends_on` qui le nomment.

`.env` contient désormais des secrets : n’en laissez la lecture qu’à votre compte (`chmod 600 .env`).

## 3. Indiquer l’adresse

`BASE_URL`, dans `.env`, est l’adresse que vous taperez dans le navigateur. Gardez `http://localhost:3000` pour un essai sur cette même machine, ou donnez-lui l’adresse voulue. Pour ouvrir l’instance depuis un autre appareil de votre réseau, comme un téléphone, indiquez aussi `SPENDID_BIND_ADDRESS=0.0.0.0` : quand elle est vide, seule la machine elle-même atteint le serveur.

## 4. Démarrer le serveur

::: warning
Sur une machine qu’internet atteint, comme un serveur loué, ne donnez pas à `SPENDID_BIND_ADDRESS` la valeur `0.0.0.0` : elle ouvrirait le port 3000 à tout le monde, car un pare-feu comme `ufw` n’arrête pas un port que Docker publie. L’[accès réseau](./network-access) montre d’autres moyens d’atteindre l’instance depuis vos appareils.
:::

```sh
docker compose up --detach --wait
```

Vérifiez que le serveur atteint sa base de données :

```sh
curl --fail http://localhost:3000/ready
```

## 5. Créer votre compte

Ouvrez votre adresse dans un navigateur et choisissez **Pas encore de compte ? S’inscrire**. Suivez ensuite [la fin du démarrage rapide](./quick-start#ensuite).

`docker compose down` arrête les deux conteneurs et garde leurs données.

::: warning
PostgreSQL ne lit son mot de passe qu’à la création de la base : modifier `POSTGRES_PASSWORD` plus tard ne change pas celui d’une base existante.
:::
