# Auto-hébergement

Hébergez votre propre serveur spendid. Une instance est un conteneur qui sert l’application web et son API en HTTP, sur le port 3000. Elle garde ses données dans SQLite ou PostgreSQL, et les photos sur un volume.

**Vous débutez ? Suivez le [démarrage rapide](./quick-start)** : cinq étapes pour une instance qui fonctionne, avec SQLite.

## SQLite ou PostgreSQL

|            | [SQLite](./quick-start)                           | [PostgreSQL](./postgresql)                |
| ---------- | ------------------------------------------------- | ----------------------------------------- |
| Destiné à  | une famille ou une petite équipe                  | une instance avec beaucoup d’utilisateurs |
| Conteneurs | un                                                | deux                                      |
| Écritures  | une à la fois                                     | concurrentes                              |
| Sauvegarde | un fichier de base de données, avec `VACUUM INTO` | `pg_dump`                                 |

Le serveur se comporte de la même façon avec l’un ou l’autre. **Il n’y a pas de migration automatique de l’un vers l’autre** : choisissez avant d’inviter d’autres personnes. L’<a target="_blank" href="../api/explorer#tag/exports/GET/groups/{groupId}/export.json" v-pre>export JSON</a> d’un groupe, une route de l’API, n’en tient pas lieu : il ne contient ni compte, ni membre, ni moyen de paiement, ni photo, et son import dans une autre instance viendra dans une version ultérieure.

Gardez une base SQLite sur un disque local, car son journal d’écriture anticipée (WAL) ne fonctionne pas sur un système de fichiers en réseau, et ne partagez pas son fichier entre plusieurs serveurs.

::: warning Un serveur par instance
Faites tourner exactement un serveur par instance, avec PostgreSQL aussi : les flux temps réel, les limites de débit et les signaux de changement sont gardés dans sa mémoire.
:::

## Une fois l’instance en marche

- **L’ouvrir à d’autres** : [accès réseau](./network-access) compare un réseau privé, Tailscale, un tunnel Cloudflare avec Access et votre propre [reverse proxy](./reverse-proxy).
- **La configurer** : [configuration](./configuration) liste toutes les variables, et [fichiers Compose](./compose-files) montre ce que Docker démarre.
- **L’entretenir** : [sauvegarde et restauration](./backup), puis [maintenance](./maintenance) pour les mises à jour, les journaux et les mots de passe oubliés.
- **L’appeler** : la [référence de l’API](../api/reference).
