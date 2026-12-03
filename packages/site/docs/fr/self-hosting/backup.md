# Sauvegarde et restauration

Les commandes ci-dessous se lancent depuis le dossier `docker/` des sources, comme dans l'[installation](./installation).

## Quoi sauvegarder

| Quoi                | Où cela se trouve                                                                      | Comment                                 |
| ------------------- | -------------------------------------------------------------------------------------- | --------------------------------------- |
| La base de données  | SQLite : `/data/spendid.db` sur `spendid-data`. PostgreSQL : le volume `pgdata`        | `VACUUM INTO` (SQLite) ou `pg_dump -Fc` |
| Les médias          | `/data/media` sur `spendid-data` (`STORAGE_DIR`) : photos de reçus, photos de profil   | une archive du dossier                  |
| La clé secrète      | `SECRET_KEY` dans `minimal.env`, ou `secrets/secret_key`                               | à la main, **à part des deux autres**   |
| Votre configuration | `minimal.env` ou `complete.env`, les autres fichiers de `secrets/`, la config du proxy | à la main, quand vous la modifiez       |

- **La clé secrète** chiffre les moyens de paiement. Une sauvegarde restaurée sans elle conserve tout le reste, mais plus aucun moyen de paiement ne peut être lu et tous les appareils se reconnectent. Gardez-la dans un gestionnaire de mots de passe, pas à côté des sauvegardes : qui détient les deux peut lire les moyens de paiement. Gardez `SECRET_KEY_VERSION` avec elle si vous avez déjà [fait une rotation de la clé](./configuration#rotation-de-la-cle-secrete).
- **Ne copiez jamais le fichier SQLite** d'un serveur en marche : une partie des dernières écritures est encore dans `spendid.db-wal`, et une copie faite pendant une écriture peut être corrompue.
- **Prenez d'abord la base, puis les médias.** Une photo envoyée entre les deux est alors un fichier en trop, que le serveur supprime lui-même un jour plus tard. Dans l'autre ordre, la base désignerait une photo absente de l'archive.
- L'export JSON d'un groupe est une fonctionnalité destinée à ses membres, pas une sauvegarde : il ne contient ni compte ni moyen de paiement.

## Sauvegarder SQLite

Le serveur continue de tourner. `VACUUM INTO` écrit une copie cohérente de la base, que l'image envoie sur la sortie standard :

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose --file compose.minimal.yaml exec -T spendid bun -e '
  import { Database } from "bun:sqlite";
  import { rmSync } from "node:fs";

  const copy = "/tmp/spendid-backup.db";
  rmSync(copy, { force: true });
  const database = new Database("/data/spendid.db");
  database.run("PRAGMA busy_timeout = 5000");
  database.run("VACUUM INTO ?", [copy]);
  database.close();
  await Bun.write(Bun.stdout, Bun.file(copy));
  rmSync(copy);
' > "$backup/spendid.db"
docker compose --file compose.minimal.yaml exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

## Sauvegarder PostgreSQL

Le serveur continue de tourner :

```sh
backup="$HOME/spendid-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p -m 700 "$backup"
docker compose --file compose.yaml exec -T postgres \
  pg_dump --username=spendid --format=custom spendid > "$backup/spendid.dump"
docker compose --file compose.yaml exec -T spendid \
  sh -c 'mkdir -p /data/media && tar -C /data -cf - media' > "$backup/media.tar"
```

## Planifier

Mettez les commandes de votre base dans un script qui commence par `set -eu`, pour qu'une étape qui échoue l'arrête avec une erreur, et lancez-le avec cron depuis le dossier `docker/`, par exemple chaque nuit :

```txt
30 3 * * * cd /srv/spendid/docker && sh /srv/spendid-backup.sh >> /var/log/spendid-backup.log 2>&1
```

Copiez ensuite les sauvegardes sur une autre machine, supprimez les anciennes selon la durée de conservation que vous voulez, et vérifiez que la tâche tourne toujours : le journal indique quand elle échoue. Les sauvegardes contiennent les données personnelles de vos utilisateurs : protégez-les comme vous protégez le serveur.

## Restaurer

Il vous faut la sauvegarde, la `SECRET_KEY` de l'instance et une image de spendid **de la même version ou d'une version plus récente** : le serveur applique les migrations plus récentes à son démarrage, et ne revient jamais en arrière.

Sur une nouvelle machine, suivez d'abord l'[installation](./installation) sans démarrer le serveur, et mettez la clé secrète sauvegardée dans `minimal.env` ou `secrets/secret_key` au lieu d'en générer une. Une sauvegarde faite avant une [rotation de la clé](./configuration#rotation-de-la-cle-secrete) a besoin de l'ancien secret dans `SECRET_KEY_PREVIOUS`.

Aucune des deux procédures ne supprime quoi que ce soit : la base et les médias actuels sont mis de côté, pour que vous puissiez y revenir.

Choisissez la sauvegarde à restaurer :

<!-- not-run-in-ci -->

```sh
backup="$HOME/spendid-backups/20260101-033000"
```

### Restaurer SQLite

Arrêtez le serveur :

```sh
docker compose --file compose.minimal.yaml stop spendid
```

Mettez les données actuelles de côté. Les fichiers `-wal` et `-shm` partent avec la base : laissés en place, ils seraient appliqués à la base restaurée.

```sh
docker compose --file compose.minimal.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid -c '
  old="/data/before-restore-$(date +%s)"
  mkdir "$old"
  for item in /data/spendid.db /data/spendid.db-wal /data/spendid.db-shm /data/media; do
    if [ -e "$item" ]; then mv "$item" "$old/"; fi
  done'
```

Remettez la base et les médias de la sauvegarde, au nom de l'utilisateur du serveur, puis démarrez-le :

```sh
docker compose --file compose.minimal.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid \
  -c 'cat > /data/spendid.db && chown 65532:65532 /data/spendid.db' < "$backup/spendid.db"
docker compose --file compose.minimal.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid \
  -c 'tar -C /data -xf - && chown -R 65532:65532 /data/media' < "$backup/media.tar"
docker compose --file compose.minimal.yaml up --detach --wait
```

Une fois l'instance [vérifiée](#tester-vos-restaurations), supprimez les données mises de côté :

<!-- not-run-in-ci -->

```sh
docker compose --file compose.minimal.yaml exec --user 0 spendid sh -c 'rm -r /data/before-restore-*'
```

### Restaurer PostgreSQL

Arrêtez le serveur, laissez PostgreSQL tourner, et mettez la base actuelle de côté sous un autre nom :

```sh
docker compose --file compose.yaml up --detach --wait postgres
docker compose --file compose.yaml stop spendid
docker compose --file compose.yaml exec -T postgres psql --username=spendid --dbname=postgres --set=ON_ERROR_STOP=1 \
  --command="ALTER DATABASE spendid RENAME TO spendid_before_restore_$(date +%s)" \
  --command="CREATE DATABASE spendid"
```

Restaurez le dump dans la nouvelle base vide :

```sh
docker compose --file compose.yaml exec -T postgres \
  pg_restore --username=spendid --dbname=spendid --exit-on-error --single-transaction < "$backup/spendid.dump"
```

Mettez les médias actuels de côté, remettez ceux de la sauvegarde, puis démarrez le serveur :

```sh
docker compose --file compose.yaml run --rm --no-deps -T --user 0 --entrypoint sh spendid -c '
  if [ -e /data/media ]; then mv /data/media "/data/media-before-restore-$(date +%s)"; fi
  tar -C /data -xf - && chown -R 65532:65532 /data/media' < "$backup/media.tar"
docker compose --file compose.yaml up --detach --wait
```

Une fois l'instance [vérifiée](#tester-vos-restaurations), supprimez ce qui a été mis de côté, avec les noms que montrent `psql --list` et le volume :

<!-- not-run-in-ci -->

```sh
docker compose --file compose.yaml exec postgres psql --username=spendid --dbname=postgres --list
docker compose --file compose.yaml exec postgres dropdb --username=spendid spendid_before_restore_1767225600
docker compose --file compose.yaml exec --user 0 spendid sh -c 'rm -r /data/media-before-restore-*'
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
