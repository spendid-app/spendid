# Référence de l'API

<script setup>
import { VPButton } from "vitepress/theme";
</script>

Tout ce que fait un client passe par cette API HTTP. Les routes et les schémas de l'explorateur sont générés à partir du document OpenAPI que produisent les routes mêmes du serveur (`packages/client/openapi.json`, OpenAPI 3.1), dont les descriptions sont en anglais. Un serveur en marche le sert à `GET /v1/doc`. La collection [Bruno](https://www.usebruno.com) du dépôt, `bruno/spendid`, contient une requête pour chaque route.

<div class="api-explorer-button">
  <VPButton theme="brand" href="./explorer" target="_blank">
    <span class="vp-external-link-icon">Ouvrir l'explorateur de l'API</span>
  </VPButton>
</div>

## Bases

- L'API versionnée est sous `/v1`. Les corps sont en JSON, sauf les envois de photos, qui sont en `multipart/form-data`.
- Les identifiants sont des UUID. Un client crée les identifiants de ce qu'il ajoute, de préférence en UUIDv7.
- Les montants sont des entiers dans l'unité mineure de la devise du groupe : `1200` vaut 12,00 EUR.
- Une erreur répond avec un <a href="./explorer#models/ErrorBody" target="_blank"><code>ErrorBody</code></a> : un <a href="./explorer#models/ErrorCode" target="_blank"><code>code</code></a> stable sur lequel agir et un `message` destiné à une personne.
- Les écritures d'un groupe passent par une seule route, <a href="./explorer#tag/synchronization/POST/groups/{groupId}/mutations" target="_blank" v-pre><code>POST /v1/groups/{groupId}/mutations</code></a>, qui peut être rejouée sans risque : chaque mutation porte son propre `mutationId`.
- L'activité d'un groupe, <a href="./explorer#tag/synchronization/GET/groups/{groupId}/activity" target="_blank" v-pre><code>GET /v1/groups/{groupId}/activity</code></a>, renvoie son journal du plus récent au plus ancien, page par page avec `before`, sans l'état des entités : chaque entrée nomme son auteur et les participants qu'elle concerne, par leur nom, pour qu'un client l'affiche sans copie du groupe. Un compte qui a quitté le groupe ou a été supprimé apparaît comme le participant auquel il était lié, sous le nom actuel de ce participant. Avec `expenseId`, seules sont renvoyées les entrées de cette dépense.
- L'activité récente, <a href="./explorer#tag/synchronization/GET/users/me/activity" target="_blank" v-pre><code>GET /v1/users/me/activity</code></a>, renvoie les entrées de tous les groupes du compte dans un seul fil, du plus récent au plus ancien, page par page avec le curseur opaque `before` : chaque entrée est celle de l'activité de son groupe, avec l'identifiant et le titre du groupe. Seuls comptent les groupes dont le compte est membre : un groupe qu'il a archivé, un groupe supprimé et un groupe qu'il a quitté ou dont il a été retiré n'apparaissent pas.
- La liste des groupes, <a href="./explorer#tag/groups/GET/groups" target="_blank" v-pre><code>GET /v1/groups</code></a>, donne à chaque groupe un `summary` : le solde du membre et le total dépensé hors remboursements, en chaînes décimales, le nombre de participants actifs avec les cinq premiers d'entre eux, et l'entrée la plus récente de l'activité, `null` s'il n'y en a pas. Un client affiche la liste sans copie de chaque groupe ; le résumé ne fait jamais partie du groupe qu'il synchronise.
- Les routes de synchronisation (instantané, changements et mutations), l'activité, l'activité récente et la liste des groupes acceptent un en-tête `x-spendid-client: <platform>/<major>.<minor>.<patch>`, et répondent 426 à une version plus ancienne que [`MIN_CLIENT_VERSION`](../self-hosting/configuration#serveur).
- Les requêtes sont validées strictement, mais les réponses peuvent s'enrichir d'une version du serveur à l'autre : un client ignore un champ qu'il ne connaît pas, garde une valeur d'énumération qu'il ne connaît pas au lieu d'échouer, et ne vérifie ni longueurs ni bornes. Un nouveau type de changement ou de répartition attend la version de l'app qui le connaît : une app plus ancienne ne reçoit aucun changement de ce type, et lit une dépense répartie ainsi comme répartie par `amounts`.
- <a href="./explorer#tag/instance/GET/server" target="_blank"><code>GET /v1/server</code></a> renvoie la version du serveur, son mode d'inscription, s'il envoie des e-mails, ses services de notification et ses limites, et son `MIN_CLIENT_VERSION` (`null` sans lui), sans session et même à un client trop ancien pour les routes de synchronisation : une app la lit pour demander à son utilisateur de se mettre à jour.
- `GET /health`, hors de `/v1`, répond `{"status":"ok"}` sans session. `GET /ready` sert à la supervision, sur le réseau interne : voir [santé, journaux et arrêt](../self-hosting/operations#sante-journaux-et-arret).

## Authentification

Chaque route de `/v1`, sauf `GET /v1/doc` et `GET /v1/server`, demande une session. Les comptes et les sessions sont sous `/auth`, hors de `/v1` : le document décrit les routes qu'appellent les clients, sous <a href="./explorer#tag/authentication/POST/auth/sign-up/email" target="_blank">Authentication</a>, avec la racine de l'instance pour serveur, et pas les autres.

| Route                               | Corps                                                       | Effet                                                                                         |
| ----------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `POST /auth/sign-up/email`          | `email`, `password`, `name`, `locale?`, `registrationCode?` | Crée un compte, voir [inscription](../self-hosting/configuration#inscription)                 |
| `POST /auth/sign-in/email`          | `email`, `password`                                         | Ouvre une session                                                                             |
| `POST /auth/sign-out`               | aucun                                                       | Ferme la session actuelle                                                                     |
| `GET /auth/list-sessions`           |                                                             | Liste les sessions du compte                                                                  |
| `POST /auth/revoke-session`         | `token`                                                     | Ferme l'une d'elles                                                                           |
| `POST /auth/change-password`        | `currentPassword`, `newPassword`                            | Change le mot de passe et ferme les autres sessions                                           |
| `POST /auth/request-password-reset` | `email`                                                     | Envoie un lien de réinitialisation ; demande l'[e-mail](../self-hosting/configuration#e-mail) |

Un mot de passe compte de 10 à 128 caractères. Avec l'e-mail configuré, un compte confirme son adresse avant de pouvoir se connecter.

Une session dure 90 jours, prolongée chaque jour où elle sert : un appareil inutilisé pendant 90 jours se reconnecte. Une session qui prend fin, qu'elle soit déconnectée, révoquée, remplacée par un changement ou une réinitialisation du mot de passe, ou expirée, ferme aussi le flux d'événements de son appareil (`GET /v1/events`).

Une connexion, ainsi qu'une inscription qui ne demande pas de confirmation, répondent avec le jeton de session dans l'en-tête de réponse `set-auth-token`. Les scripts et les applications le renvoient avec chaque requête :

```txt
Authorization: Bearer <token>
```

Un navigateur reçoit la même session sous la forme d'un cookie `Secure` et `HttpOnly`. Les écritures ne sont acceptées que depuis les [origines autorisées](../self-hosting/configuration#serveur), et les routes qui utilisent ou permettent de deviner un mot de passe sont limitées en débit : elles répondent 429 avec `retry-after`, comme les arrivées dans un groupe, les imports, les exports et les envois d'images (voir les [limites](../self-hosting/configuration#serveur)).
