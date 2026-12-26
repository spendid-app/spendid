# Démarrage rapide

Cinq étapes pour une instance minimale : un conteneur, avec ses données dans SQLite. Elle convient à un essai, à une famille ou à une petite équipe, et tout le reste se configure plus tard.

Il vous faut une machine Linux, amd64 ou arm64, avec [Docker Engine](https://docs.docker.com/engine/install/) 25 ou plus récent et son plugin Compose. Ajoutez `sudo` devant `docker` si votre utilisateur n'est pas dans le groupe `docker`.

## 1. Télécharger les fichiers

Créez un dossier pour l'instance, avec ses deux fichiers :

```sh
mkdir spendid
cd spendid
curl --fail --silent --show-error --location --output compose.yaml \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/compose.minimal.yaml
curl --fail --silent --show-error --location --output minimal.env \
  https://raw.githubusercontent.com/spendid-app/spendid/v0.1.0/docker/minimal.env
```

Lancez toutes les autres commandes depuis ce dossier.

::: details Ce que contiennent les deux fichiers

`compose.yaml` dit ce que Docker démarre :

<<< ../../../../../docker/compose.minimal.yaml{yaml}

`minimal.env` contient vos réglages :

<<< ../../../../../docker/minimal.env{ini}

:::

## 2. Générer la clé secrète

```sh
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -base64 48)|" minimal.env
```

Cette clé protège les sessions et les moyens de paiement. Gardez-en une copie dans un gestionnaire de mots de passe.

## 3. Indiquer l'adresse

`BASE_URL`, dans `minimal.env`, est l'adresse que vous taperez dans le navigateur. À toute autre adresse, spendid refuse les inscriptions et les connexions.

- **Sur cette même machine**, ne changez rien : c'est déjà `http://localhost:3000`.
- **Depuis un autre appareil de votre réseau**, remplacez `localhost` par l'adresse IP de la machine :

```ini
BASE_URL=http://192.168.1.10:3000
```

## 4. Démarrer le serveur

```sh
docker compose up --detach --wait
```

Le premier démarrage télécharge l'image. La commande se termine quand le serveur est prêt.

## 5. Créer votre compte

Ouvrez votre adresse dans un navigateur, `http://localhost:3000` par défaut, et choisissez **No account yet? Sign up**. Votre instance fonctionne : le [guide](../guide/) explique comment créer un premier groupe.

::: details La page ne s'ouvre pas, ou refuse l'inscription

- Vérifiez que le serveur répond, sur sa propre machine :

  ```sh
  curl --fail http://localhost:3000/health
  ```

- Si la page dit qu'elle n'est pas à l'adresse du serveur, corrigez `BASE_URL`, puis relancez la commande de l'étape 4.
- Lisez les journaux avec `docker compose logs spendid`.

:::

## Arrêter le serveur

```sh
docker compose down
```

Vos données restent sur le volume de l'instance, et l'étape 4 la redémarre.

::: danger
`docker compose down --volumes` supprime les volumes, et avec eux tous les comptes, groupes, photos et sauvegardes.
:::

## Ensuite

Avant de donner l'adresse à d'autres :

1. **[Passez en HTTPS](./network-access).** En HTTP simple, les mots de passe passent en clair.
2. **[Choisissez qui peut s'inscrire](./configuration#inscription).** Par défaut, quiconque atteint le serveur le peut.
3. **[Activez les sauvegardes](./backup#sauvegarder-chaque-jour)**, et testez une restauration.
4. **[Configurez les e-mails](./configuration#e-mail)**, si vous voulez des adresses vérifiées et la réinitialisation des mots de passe.

Un réglage s'écrit dans `minimal.env`, sur sa propre ligne. La commande de l'étape 4 l'applique ensuite.
