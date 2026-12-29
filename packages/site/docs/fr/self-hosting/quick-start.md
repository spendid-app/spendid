# Démarrage rapide

Cinq étapes pour une instance minimale : un conteneur, avec ses données dans SQLite. Elle convient à un essai, à une famille ou à une petite équipe, et tout le reste se configure plus tard.

Il vous faut une machine Linux, amd64 ou arm64, avec [Docker Engine](https://docs.docker.com/engine/install/) 25 ou plus récent et son plugin Compose. Ajoutez `sudo` devant `docker` si votre utilisateur n’est pas dans le groupe `docker`.

## 1. Créer les deux fichiers

Créez un dossier nommé `spendid`, réservé à cette instance, et placez-y deux fichiers, avec l’éditeur ou l’outil de votre choix.

`compose.yaml` dit ce que Docker démarre ([sur GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/compose.minimal.yaml)) :

::: code-group

<<< ../../../../../docker/compose.minimal.yaml{yaml} [compose.yaml]

:::

`.env` contient vos réglages ([sur GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/minimal.env)) :

::: code-group

<<< ../../../../../docker/minimal.env{ini} [.env]

:::

Lancez toutes les commandes de cette page depuis ce dossier.

## 2. Définir la clé secrète

Dans `.env`, donnez à `SECRET_KEY` une longue valeur aléatoire faite de lettres et de chiffres. Elle ressemble à `SECRET_KEY=k7Qm2xVd…9aLp`, avec 64 caractères. Un gestionnaire de mots de passe peut la générer, ou la commande `openssl rand -hex 32`. Le serveur refuse de démarrer sans elle, ou avec moins de 32 caractères.

Cette clé protège les sessions et les moyens de paiement. Gardez-en une copie dans un gestionnaire de mots de passe.

`.env` contient désormais un secret : n’en laissez la lecture qu’à votre compte (`chmod 600 .env`).

## 3. Indiquer l’adresse

`BASE_URL`, dans `.env`, est l’adresse que vous taperez dans le navigateur. À toute autre adresse, spendid refuse les inscriptions et les connexions d’un navigateur.

- **Sur cette même machine**, ne changez rien : c’est déjà `http://localhost:3000`.
- **Depuis un autre appareil de votre réseau**, comme un téléphone, remplacez `localhost` par l’adresse IP de la machine, et ajoutez `SPENDID_BIND_ADDRESS`, qui ouvre le port au réseau. Sans elle, seule la machine elle-même atteint le serveur :

```ini
BASE_URL=http://192.168.1.10:3000
SPENDID_BIND_ADDRESS=0.0.0.0
```

## 4. Démarrer le serveur

::: warning
Sur une machine qu’internet atteint, comme un serveur loué, ne donnez pas à `SPENDID_BIND_ADDRESS` la valeur `0.0.0.0` : elle ouvrirait le port 3000 à tout le monde, car un pare-feu comme `ufw` n’arrête pas un port que Docker publie. L’[accès réseau](./network-access) montre d’autres moyens d’atteindre l’instance depuis vos appareils.
:::

```sh
docker compose up --detach --wait
```

Le premier démarrage télécharge l’image. La commande se termine quand le serveur est prêt.

## 5. Créer votre compte

Ouvrez votre adresse dans un navigateur, `http://localhost:3000` par défaut, et choisissez **Pas encore de compte ? S’inscrire**. Votre instance fonctionne : le [guide](../guide/) explique comment créer un premier groupe.

::: details Le port est pris, la page ne s’ouvre pas, ou l’inscription est refusée {.help}

- Si l’étape 4 dit que le port 3000 est déjà attribué ou utilisé, changez le premier `3000` de `ports` dans `compose.yaml`, par exemple `"${SPENDID_BIND_ADDRESS:-127.0.0.1}:3001:3000"`, donnez le même port à `BASE_URL`, et utilisez-le dans les commandes de ces pages. Relancez ensuite l’étape 4.
- Vérifiez que le serveur répond, sur sa propre machine :

  ```sh
  curl --fail http://localhost:3000/health
  ```

- Si la page s’ouvre sur la machine du serveur mais pas sur un autre appareil, vérifiez `SPENDID_BIND_ADDRESS` dans `.env` (étape 3), puis relancez la commande de l’étape 4.
- Si la page dit qu’elle n’est pas à l’adresse du serveur, corrigez `BASE_URL`, puis relancez la commande de l’étape 4.
- Lisez les journaux avec `docker compose logs spendid`.

:::

## Arrêter le serveur

```sh
docker compose down
```

Vos données restent sur le volume de l’instance, et l’étape 4 la redémarre.

::: danger
`docker compose down --volumes` supprime les volumes, et avec eux tous les comptes, groupes, photos et sauvegardes.
:::

## Ensuite

Avant de donner l’adresse à d’autres :

1. **[Passez en HTTPS](./network-access).** En HTTP simple, les mots de passe passent en clair.
2. **[Choisissez qui peut s’inscrire](./configuration#inscription).** Par défaut, quiconque atteint le serveur le peut.
3. **[Ajoutez les sauvegardes](./backup#sauvegarder-chaque-jour)**, et testez une restauration.
4. **[Configurez les e-mails](./configuration#e-mail)**, si vous voulez des adresses vérifiées et la réinitialisation des mots de passe.

Un réglage s’écrit dans `.env`, sur sa propre ligne. La commande de l’étape 4 l’applique ensuite.
