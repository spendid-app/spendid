# Sauvegarde et restauration

Lancez les commandes de cette page depuis le dossier de votre `compose.yaml`. Elles sont les mêmes avec les deux bases de données, sauf mention contraire.

## Quoi sauvegarder

| Quoi                | Où cela se trouve                                                                    | Comment                                             |
| ------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------- |
| La base de données  | SQLite : `/data/spendid.db` sur `spendid-data`. PostgreSQL : le volume `pgdata`      | la commande de sauvegarde (SQLite) ou `pg_dump -Fc` |
| Les médias          | `/data/media` sur `spendid-data` (`STORAGE_DIR`) : photos de reçus, photos de profil | une archive du dossier                              |
| La clé secrète      | `SECRET_KEY` dans `.env`                                                             | à la main, **à part des deux autres**               |
| Votre configuration | `compose.yaml`, `.env` sans sa clé secrète, la config du proxy                       | à la main, quand vous la modifiez                   |

- **La clé secrète** chiffre les moyens de paiement. Une sauvegarde restaurée sans elle conserve tout le reste, mais plus aucun moyen de paiement ne peut être lu et tous les appareils se reconnectent. Gardez-la dans un gestionnaire de mots de passe, pas à côté des sauvegardes : qui détient les deux peut lire les moyens de paiement. Gardez `SECRET_KEY_VERSION` avec elle si vous avez déjà [fait une rotation de la clé](./maintenance#remplacer-la-cle-secrete).
- **Ne copiez jamais le fichier SQLite** d'un serveur en marche : une partie des dernières écritures est encore dans `spendid.db-wal`, et une copie faite pendant une écriture peut être corrompue.
- **Prenez d'abord la base, puis les médias.** Une photo envoyée entre les deux est alors un fichier en trop, que le serveur [met de côté](#photos-mises-de-cote) lui-même au bout d'un jour. Dans l'autre ordre, la base désignerait une photo absente de l'archive.
- L'export JSON d'un groupe est une fonctionnalité destinée à ses membres, pas une sauvegarde : il ne contient ni compte ni moyen de paiement.

## Sauvegarder chaque jour

Un service `backup` sauvegarde chaque jour la base puis les médias. Il n'est pas dans les fichiers Compose de l'installation : ajoutez-le en trois étapes.

1. À côté de votre `compose.yaml`, créez `backup.sh`, le script que lance le service ([sur GitHub](https://github.com/spendid-app/spendid/blob/v0.1.0/docker/backup.sh)) :

   ::: details backup.sh

   <<< ../../../../../docker/backup.sh{sh}

   :::

2. Dans `compose.yaml`, collez le bloc de votre base de données à la fin de `services:`, avant la ligne `volumes:`, en gardant son indentation :

   ::: code-group

   <<< ../../../../../docker/backup.sqlite.yaml{yaml} [SQLite]

   <<< ../../../../../docker/backup.postgresql.yaml{yaml} [PostgreSQL]

   :::

   Ajoutez ensuite le volume des sauvegardes à cette dernière liste `volumes:`, sur sa propre ligne, avec la même indentation que `spendid-data:` :

   ```yaml
   backups:
   ```

3. Démarrez le service :

   ```sh
   docker compose up --detach --wait
   ```

Pour le désactiver, lancez `docker compose rm --stop backup`, puis retirez son bloc de `compose.yaml`.

Ses réglages sont dans le bloc, sous `environment:` :

| Variable                | Valeur dans le bloc | Rôle                                                                          |
| ----------------------- | ------------------- | ----------------------------------------------------------------------------- |
| `BACKUP_TIME`           | `03:30`             | Heure de la sauvegarde, `HH:MM`                                               |
| `BACKUP_RETENTION_DAYS` | `14`                | Jours de conservation ; les plus anciennes sont supprimées après une réussite |
| `TZ`                    | `UTC`               | Fuseau horaire de `BACKUP_TIME`, comme `Europe/Paris`                         |

- **Ce qu'il écrit.** Chaque sauvegarde est un dossier du volume `backups` nommé d'après sa date, `20261203-033000`, avec `spendid.db` (SQLite) ou `spendid.dump` (PostgreSQL) et `media.tar` : la même disposition qu'avec les [commandes à la main](#sauvegarder-a-la-main), pour que la [restauration](#restaurer) soit la même. Les fichiers sont lisibles par leur seul propriétaire. **`SECRET_KEY` n'y est pas** : gardez-la à part, comme indiqué [plus haut](#quoi-sauvegarder).
- **Quelle image.** Avec SQLite, le service lance la commande de sauvegarde dans l'image spendid par défaut, au tag du serveur ; il a besoin d'un shell, que la variante distroless n'a pas : si `SPENDID_TAG` désigne un tag distroless, donnez à `SPENDID_BACKUP_TAG` le tag par défaut de la même version. Avec PostgreSQL, il lance `pg_dump --format=custom` dans l'image `postgres` de la base, épinglée par son empreinte (digest). Il n'installe rien et lance le script `backup.sh`, monté en lecture seule. Avec SQLite, la variable `DATABASE_URL` du service doit désigner le même fichier que celle de `.env`.
- **Quel dossier de médias.** `/data/media`, que `compose.yaml` définit comme `STORAGE_DIR` : une valeur dans `.env` n'a aucun effet. Pour garder les photos ailleurs, montez un volume sur `/data/media` dans les deux services `spendid` et `backup`, accessible en écriture à l'utilisateur `65532`. Un dossier monté ne peut pas être déplacé : dans les commandes de [restauration](#restaurer), mettez de côté son contenu plutôt que le dossier.
- **Quand il échoue.** L'erreur est dans ses journaux (`docker compose logs backup`), le service passe à `unhealthy` dans `docker compose ps` jusqu'à ce qu'une sauvegarde réussisse, et rien n'est supprimé : un dossier nommé d'après une date est toujours complet, et les plus anciens restent.

Lancez une sauvegarde tout de suite, pour tester le service ou avant une mise à jour ; la commande se termine avec le code 1 quand la sauvegarde échoue :

```sh
docker compose run --rm backup once
```

**Copiez ensuite les sauvegardes sur une autre machine**, par exemple chaque jour après `BACKUP_TIME` : une panne de disque emporte le volume `backups`, et `docker compose down --volumes` le supprime. Pendant que le service tourne, `docker compose cp` sort un dossier du volume :

<!-- not-run-in-ci -->

```sh
mkdir -p -m 700 "$HOME/spendid-backups"
docker compose cp backup:/backups/20261203-033000 "$HOME/spendid-backups/"
```

Les sauvegardes contiennent les données personnelles de vos utilisateurs : protégez-les comme vous protégez le serveur.

## Sauvegarder à la main

Le serveur continue de tourner. Utilisez ces commandes à la place du service, depuis cron par exemple : mettez-les dans un script qui commence par `set -eu`, pour qu'une étape qui échoue l'arrête avec une erreur.

### SQLite

La commande de sauvegarde du serveur écrit avec `VACUUM INTO` une copie cohérente de la base, lisible par son seul propriétaire ; elle refuse de remplacer un fichier qui existe. Écrivez la copie dans le conteneur, puis sortez-la :

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose exec -T spendid bun src/commands/backup-sqlite.ts /tmp/spendid-backup.db
docker compose cp spendid:/tmp/spendid-backup.db "$backup/spendid.db"
docker compose exec -T spendid bun --eval 'await Bun.file("/tmp/spendid-backup.db").delete()'
docker compose exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

Les trois premières commandes `docker compose` fonctionnent aussi avec l'image distroless ; l'archive des médias demande l'image par défaut. La commande de sauvegarde se termine avec le code 1 et dit pourquoi quand la copie échoue, ainsi que sur une base PostgreSQL.

### PostgreSQL

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose exec -T postgres \
  pg_dump --username=spendid --format=custom spendid > "$backup/spendid.dump"
docker compose exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

## Restaurer

Il vous faut la sauvegarde, la `SECRET_KEY` de l'instance et une image de spendid **de la même version ou d'une version plus récente** : le serveur applique les migrations plus récentes à son démarrage, et ne revient jamais en arrière.

Sur une nouvelle machine, suivez d'abord le [démarrage rapide](./quick-start) ou l'[installation avec PostgreSQL](./postgresql), sans démarrer le serveur, et mettez la clé secrète sauvegardée dans `.env` au lieu d'une nouvelle, avec sa `SECRET_KEY_VERSION` si vous avez déjà fait une rotation. Une sauvegarde faite avant une [rotation de la clé](./maintenance#remplacer-la-cle-secrete) a besoin de l'ancien secret dans `SECRET_KEY_PREVIOUS`.

Aucune des deux procédures ne supprime quoi que ce soit : la base et les médias actuels sont mis de côté, pour que vous puissiez y revenir.

Choisissez la sauvegarde à restaurer :

<!-- not-run-in-ci -->

```sh
backup="$HOME/spendid-backups/20260101-033000"
```

### Restaurer SQLite

Arrêtez le serveur :

```sh
docker compose stop spendid
```

Mettez les données actuelles de côté. Les fichiers `-wal` et `-shm` partent avec la base : laissés en place, ils seraient appliqués à la base restaurée.

```sh
docker compose run --rm --no-deps -T --user 0 --entrypoint sh spendid -c '
  old="/data/before-restore-$(date +%s)"
  mkdir "$old"
  for item in /data/spendid.db /data/spendid.db-wal /data/spendid.db-shm /data/media; do
    if [ -e "$item" ]; then mv "$item" "$old/"; fi
  done'
```

Remettez la base et les médias de la sauvegarde, au nom de l'utilisateur du serveur, puis démarrez-le :

```sh
docker compose run --rm --no-deps -T --user 0 --entrypoint sh spendid \
  -c 'cat > /data/spendid.db && chown 65532:65532 /data/spendid.db' < "$backup/spendid.db"
docker compose run --rm --no-deps -T --user 0 --entrypoint sh spendid \
  -c 'tar -C /data -xf - && chown -R 65532:65532 /data/media' < "$backup/media.tar"
docker compose up --detach --wait
```

Une fois l'instance [vérifiée](#tester-vos-restaurations), supprimez les données mises de côté :

<!-- not-run-in-ci -->

```sh
docker compose exec --user 0 spendid sh -c 'rm -r /data/before-restore-*'
```

### Restaurer PostgreSQL

Arrêtez le serveur, laissez PostgreSQL tourner, et mettez la base actuelle de côté sous un autre nom :

```sh
docker compose up --detach --wait postgres
docker compose stop spendid
docker compose exec -T postgres psql --username=spendid --dbname=postgres --set=ON_ERROR_STOP=1 \
  --command="ALTER DATABASE spendid RENAME TO spendid_before_restore_$(date +%s)" \
  --command="CREATE DATABASE spendid"
```

Restaurez le dump dans la nouvelle base vide :

```sh
docker compose exec -T postgres \
  pg_restore --username=spendid --dbname=spendid --exit-on-error --single-transaction < "$backup/spendid.dump"
```

Mettez les médias actuels de côté, remettez ceux de la sauvegarde, puis démarrez le serveur :

```sh
docker compose run --rm --no-deps -T --user 0 --entrypoint sh spendid -c '
  if [ -e /data/media ]; then mv /data/media "/data/media-before-restore-$(date +%s)"; fi
  tar -C /data -xf - && chown -R 65532:65532 /data/media' < "$backup/media.tar"
docker compose up --detach --wait
```

Une fois l'instance [vérifiée](#tester-vos-restaurations), supprimez ce qui a été mis de côté, avec les noms que montrent `psql --list` et le volume :

<!-- not-run-in-ci -->

```sh
docker compose exec postgres psql --username=spendid --dbname=postgres --list
docker compose exec postgres dropdb --username=spendid spendid_before_restore_1767225600
docker compose exec --user 0 spendid sh -c 'rm -r /data/media-before-restore-*'
```

## Tester vos restaurations

Une sauvegarde qui n'a jamais été restaurée peut ne pas fonctionner. De temps en temps, restaurez la dernière sur une autre machine, sans `SMTP_URL` ni `SMTP_FROM` pour qu'elle n'envoie aucun e-mail, et vérifiez que :

1. `curl --fail http://localhost:3000/health` répond `{"status":"ok"}` ;
2. vous pouvez vous connecter avec un compte existant ;
3. `GET /v1/groups` liste vos groupes, et `GET /v1/groups/{groupId}/balances` leurs soldes ;
4. une photo de reçu se télécharge (`GET /v1/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}`) ;
5. `GET /v1/users/me/payment-methods` ne montre aucun moyen de paiement avec `"unreadable": true`, ce qui prouve que vous avez gardé la bonne clé secrète.

Les routes sont dans la [référence de l'API](../api/reference).

## Après une restauration

Tout ce qui a été écrit après la sauvegarde est perdu : comptes, groupes, dépenses, photos. Ce qui touche aux accès revient aussi en arrière :

- une session ouverte depuis la sauvegarde n'est plus valide : son appareil se reconnecte ;
- une session déconnectée depuis la sauvegarde est **de nouveau valide**, tout comme un lien d'invitation révoqué depuis, et un ancien mot de passe ;
- un compte ou un groupe supprimé depuis est de retour.

Vérifiez les changements d'accès faits depuis la sauvegarde, et refaites-les.

**La synchronisation ne demande aucune étape.** Un journal restauré peut s'arrêter avant ce qu'un client a déjà vu, et les nouvelles écritures réutilisent alors des numéros qu'il connaît. Chaque entrée du journal a un identifiant aléatoire, `entryId`, et un client envoie celui qu'il détient, `sinceEntryId`, avec `since` à <a target="_blank" href="../api/explorer#tag/synchronization/GET/groups/{groupId}/changes" v-pre><code>GET /v1/groups/{groupId}/changes</code></a>. Quand le journal n'a pas d'entrée à ce numéro, ou en a une avec un autre identifiant, le serveur répond `resetRequired` : le client recharge le groupe depuis son instantané, puis renvoie ses modifications en attente.

## Photos mises de côté

Une fois par jour, le serveur déplace chaque fichier du dossier des médias âgé de plus d'un jour et que la base ne désigne pas vers `quarantine/`, un sous-dossier du dossier des médias, et journalise un avertissement avec leur nombre. Un fichier que la base désigne de nouveau est remis à sa place, avec un autre avertissement. Un fichier est effacé 30 jours après y avoir été déplacé. La quarantaine est dans les archives des médias, comme le reste du dossier.

Ainsi, un serveur démarré sur une base vide ou erronée, ou sur une base plus ancienne que le dossier des médias, n'efface pas les photos tout de suite. **Ces avertissements après une restauration ou un changement de configuration, ou des photos qui ne s'affichent plus, demandent une vérification sous 30 jours :** redémarrez le serveur sur la bonne base, et son prochain passage quotidien au plus tard remet les photos à leur place. Les photos dont personne ne remarque l'absence pendant 30 jours sont perdues.
