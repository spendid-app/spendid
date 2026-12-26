# Mises à jour et maintenance

Lancez les commandes de cette page depuis le dossier de votre `compose.yaml`.

## Changer un réglage

Modifiez `minimal.env` avec SQLite, ou `complete.env` avec PostgreSQL ([toutes les variables](./configuration)), puis recréez le conteneur :

```sh
docker compose up --detach --wait
```

Après une modification du seul contenu d'un fichier de `secrets/`, ajoutez `--force-recreate`.

## Mettre à jour

1. [Sauvegardez](./backup) votre instance : **il n'y a pas de retour à une version antérieure**.
2. Téléchargez le fichier Compose de la nouvelle version, qui nomme son image. Remplacez `X.Y.Z` par cette version. Si vous avez modifié votre `compose.yaml`, gardez-en une copie et refaites les mêmes changements dans le nouveau. Avec le [service de sauvegarde](./backup#sauvegarder-chaque-jour), téléchargez aussi de nouveau son `backup.sh`.

   ::: code-group

   ```sh [SQLite]
   curl --fail --silent --show-error --location --output compose.yaml \
     https://raw.githubusercontent.com/spendid-app/spendid/vX.Y.Z/docker/compose.minimal.yaml
   ```

   ```sh [PostgreSQL]
   curl --fail --silent --show-error --location --output compose.yaml \
     https://raw.githubusercontent.com/spendid-app/spendid/vX.Y.Z/docker/compose.yaml
   ```

   :::

3. Téléchargez l'image et recréez le serveur :

   ```sh
   docker compose up --detach --wait
   ```

4. Vérifiez la version qu'il annonce :

   ```sh
   curl --fail http://localhost:3000/v1/server
   ```

Votre fichier env reste tel quel : une variable qui n'y est pas prend sa valeur par défaut.

Le serveur applique les migrations de base de données manquantes à son démarrage, dans une seule transaction : si l'une échoue, la base reste telle qu'elle était et le serveur s'arrête avec une erreur. Pour revenir en arrière, [restaurez la sauvegarde](./backup#restaurer) faite avant la mise à jour, avec l'ancienne version.

## Réinitialiser un mot de passe oublié

Sans [e-mail](./configuration#e-mail), un utilisateur qui a oublié son mot de passe ne peut pas le réinitialiser seul. Donnez-en un nouveau au compte, pendant que le serveur tourne :

```sh
docker compose exec spendid bun src/commands/reset-password.ts alice@example.org
```

La commande demande deux fois le nouveau mot de passe, sans l'afficher, puis déconnecte le compte de tous les appareils. Le mot de passe a de 10 à 128 caractères, comme à l'inscription. Transmettez-le à son propriétaire par un canal de confiance.

Un script écrit plutôt le mot de passe sur l'entrée standard, comme première ligne. Ne le mettez jamais sur la ligne de commande, où il resterait dans l'historique du shell :

```sh
docker compose exec --no-TTY spendid bun src/commands/reset-password.ts alice@example.org < new-password.txt
```

La commande quitte avec le code 0. Une adresse inconnue, un mot de passe refusé ou une base que le serveur n'a pas encore migrée se terminent par un message et le code 1. Les journaux reçoivent l'identifiant du compte et le nombre de sessions révoquées, jamais le mot de passe ni l'adresse.

## Santé et journaux

- **Journaux** : `docker compose logs spendid`, en lignes JSON sans donnée personnelle ni montant. [`LOG_LEVEL`](./configuration#journaux) règle la quantité écrite. Docker les garde sans limite, sauf si son pilote de journalisation est configuré pour les faire tourner.
- **`GET /health`** répond `{"status":"ok"}` tant que le processus est vivant. Il ne vérifie pas la base de données. L'image a un contrôle de santé qui l'appelle.
- **`GET /ready`** répond 200 `{"status":"ready"}` quand la base de données répond en moins de 5 secondes et a toutes les migrations du serveur appliquées, et 503 `{"status":"unavailable"}` sinon. La cause n'est écrite que dans les journaux. Faites-le appeler par un répartiteur de charge ou un orchestrateur, toutes les quelques secondes au plus, puisque chaque appel interroge la base.

Le serveur lance lui-même ses tâches quotidiennes : il purge les données qui ont dépassé leur durée de conservation, [met de côté](./backup#photos-mises-de-cote) les photos auxquelles plus rien ne fait référence, et efface les comptes et les groupes vides arrivés à échéance. Seules les [sauvegardes](./backup#sauvegarder-chaque-jour) sont à activer par vous.

## Arrêter le serveur

`docker compose stop` et `docker compose down` envoient `SIGTERM` : le serveur cesse d'accepter des requêtes, ferme les flux temps réel ouverts, attend les requêtes en cours, ferme la base de données, puis quitte avec le code 0. Les données restent sur les volumes, sauf si vous ajoutez `--volumes`.

## Remplacer la clé secrète

Chaque moyen de paiement garde la version de la clé qui l'a chiffré. Pour remplacer `SECRET_KEY`, par exemple après une fuite :

1. Dans le fichier env, donnez à `SECRET_KEY_PREVIOUS` le secret actuel, à `SECRET_KEY` un nouveau, et augmentez `SECRET_KEY_VERSION` de un (`2` la première fois). Avec PostgreSQL, la nouvelle clé va dans `secrets/secret_key` au lieu de `SECRET_KEY`.
2. Recréez le serveur. Il chiffre avec la nouvelle clé et lit encore les moyens de paiement de l'ancienne :

   ```sh
   docker compose up --detach --wait --force-recreate
   ```

3. Passez chaque moyen de paiement à la nouvelle clé :

   ```sh
   docker compose exec spendid bun src/commands/reencrypt-payment-methods.ts
   ```

   La commande journalise leur nombre. Elle vérifie aussi que ceux qui sont déjà sur la nouvelle clé se déchiffrent, pour qu'une `SECRET_KEY` changée sans nouvelle `SECRET_KEY_VERSION` ne passe pas inaperçue. Un moyen de paiement qu'elle ne peut pas lire est laissé tel quel et nommé par son identifiant, avec sa cause ; la commande quitte alors avec le code 1.

4. Retirez `SECRET_KEY_PREVIOUS`, et recréez de nouveau le serveur.

Changer `SECRET_KEY` déconnecte toutes les sessions, puisqu'elle les signe aussi : chaque appareil se reconnecte. Terminez une rotation avant d'en commencer une autre : le serveur ne lit que la version actuelle et la précédente. Une sauvegarde faite avant la rotation a besoin de l'ancien secret pour restaurer ses moyens de paiement.
