# Reverse proxy

spendid écoute en HTTP simple, sur le port 3000. En production, placez devant lui un reverse proxy qui assure le TLS et sert votre domaine. N'importe quel proxy convient à l'API ; le flux temps réel demande quelques réglages, décrits ci-dessous avec un exemple fonctionnel pour Caddy, nginx et Traefik.

Les exemples appellent le conteneur du serveur `spendid` et le domaine `spendid.example.com` : remplacez les deux par les vôtres. Chaque fichier est utilisé tel quel par le test de fumée du projet (`bun run smoke:sse-proxy`), qui vérifie qu'un signal traverse le proxy, qu'un flux silencieux pendant 70 s reste ouvert, et que les clients reprennent après un redémarrage du proxy ou du serveur.

## Ce que demande le flux temps réel

`GET /v1/events` est un flux d'[événements envoyés par le serveur](https://html.spec.whatwg.org/multipage/server-sent-events.html) (SSE) : une longue réponse HTTP par appareil, qui lui signale qu'un de ses groupes a changé. Le serveur écrit un commentaire de battement toutes les 25 secondes et envoie `retry: 1000`, si bien qu'un flux coupé revient une seconde plus tard ; après une reconnexion, l'application se resynchronise, rien n'est perdu.

| Réglage                              | Valeur                                                             | Sans lui                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mise en tampon et compression        | toutes deux désactivées pour `/v1/events`                          | nginx avec les deux activées retient les événements, et même les en-têtes, dans son tampon de compression : l'application ne reçoit jamais de signal |
| Délai de lecture (depuis le serveur) | plus long que le battement de 25 s ; 60 s est la valeur habituelle | un délai plus court ferme chaque flux entre deux battements, et les clients se reconnectent en boucle                                                |
| Délai d'écriture (vers le client)    | aucun, le réglage par défaut des trois proxys                      | le flux est fermé à sa première écriture après le délai                                                                                              |
| Version HTTP vers les navigateurs    | HTTP/2, qui vient avec le TLS                                      | les navigateurs ouvrent au plus 6 connexions HTTP/1.1 par domaine, et chaque onglet tient un flux : le septième onglet ne se charge plus             |
| Version HTTP vers le serveur         | HTTP/1.1 avec keep-alive                                           | le réglage par défaut de nginx, HTTP/1.0, diffuse quand même mais ouvre une nouvelle connexion vers le serveur à chaque requête                      |

Le serveur envoie déjà `Cache-Control: no-cache` et `X-Accel-Buffering: no` sur le flux. Le second en-tête désactive la mise en tampon de nginx pour cette réponse même si votre configuration l'oublie, c'est pourquoi nginx diffuse même avec la mise en tampon et la compression activées, sauf si `proxy_ignore_headers` écarte cet en-tête. La limite des navigateurs en HTTP/1.1 n'est pas couverte par le test de fumée, qui parle HTTP/1.1 aux proxys.

## Corps des requêtes

Le serveur limite le corps de chaque requête, et répond 413 à un corps plus grand sans en lire plus que la limite : 1 Mio par défaut, 64 Kio sous `/auth`, la taille de la photo pour un envoi (`LIMIT_PHOTO_MB`, 5 Mio pour une photo de profil), et pour l'import d'un groupe, le plus grand, le plus gros export d'un groupe dans les limites de l'instance : environ 262 Mio avec les limites par défaut, davantage si vous augmentez `LIMIT_PARTICIPANTS` ou `LIMIT_EXPENSES` (voir [configuration](./configuration.md#stockage-et-limites)). nginx refuse par défaut tout corps de plus de 1 Mio, ce qui bloquerait les envois de photos et les imports avec sa propre réponse 413, si bien que l'exemple définit `client_max_body_size 262m`, le plus grand corps du serveur avec les limites par défaut : augmentez-le si vous les augmentez. Caddy et Traefik ne limitent pas les corps par défaut et laissent cela au serveur.

## Routes privées

Deux routes hors de l'API servent à la supervision, pas aux navigateurs ni à l'application :

| Route     | À travers le proxy | Pourquoi                                                                                                |
| --------- | ------------------ | ------------------------------------------------------------------------------------------------------- |
| `/health` | transmise          | elle dit seulement que le processus est vivant, et une sonde de disponibilité extérieure peut l'appeler |
| `/ready`  | répondue par 404   | elle interroge la base de données à chaque appel, et dit si l'instance a un problème                    |

Chaque exemple ci-dessous répond lui-même 404 à `/ready`, sans rien transmettre. Un répartiteur de charge ou un orchestrateur l'appelle sur `spendid:3000`, depuis le réseau interne que le proxy partage avec le serveur (voir [la supervision](./operations#sante-journaux-et-arret)). Le test de fumée vérifie que chaque proxy la garde privée.

## En-têtes de sécurité

Le serveur envoie ceux-ci sur chaque réponse, le proxy n'a donc qu'à les transmettre :

| En-tête                        | Valeur                                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`      | `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'` |
| `Referrer-Policy`              | `no-referrer`                                                                                        |
| `Permissions-Policy`           | `camera=(), geolocation=(), microphone=(), payment=(), usb=()`                                       |
| `Cross-Origin-Resource-Policy` | `same-site`                                                                                          |
| `X-Frame-Options`              | `DENY`                                                                                               |
| `X-Content-Type-Options`       | `nosniff`                                                                                            |

Ne les redéfinissez pas dans le proxy : une seconde `Content-Security-Policy` s'applique en plus de la première. Le [CORS](./configuration#serveur) est lui aussi traité par le serveur seul, le proxy n'a donc rien à régler.

Le seul en-tête laissé au proxy est `Strict-Transport-Security`, puisque le TLS s'arrête là. Chaque exemple le définit pour un an, sans `includeSubDomains` ; les navigateurs refusent alors le HTTP simple pour votre domaine pendant ce temps, retirez donc la ligne si vous risquez de le servir à nouveau sans TLS. Le test de fumée vérifie que chaque proxy transmet les en-têtes du serveur sans les modifier.

## Caddy

`Caddyfile` :

<<< ../../en/self-hosting/reverse-proxy/Caddyfile{txt}

Rien d'autre n'est nécessaire : Caddy obtient le certificat, sert HTTP/2, vide aussitôt son tampon pour les réponses `text/event-stream` et ne leur impose aucun délai. Sa directive `encode` peut rester active : elle ne retient pas les événements.

## nginx

`nginx.conf`, à placer dans `/etc/nginx/conf.d/` :

<<< ../../en/self-hosting/reverse-proxy/nginx.conf{nginx}

Pour le HTTPS, remplacez `listen 80;` par `listen 443 ssl;`, ajoutez `http2 on;` et vos lignes `ssl_certificate` et `ssl_certificate_key` (par exemple avec Certbot), et redirigez le port 80 vers HTTPS dans un second bloc `server`. Gardez `proxy_read_timeout` au-dessus de 25 s.

## Traefik

Configuration statique, `traefik.yaml` :

<<< ../../en/self-hosting/reverse-proxy/traefik.yaml{yaml}

Configuration dynamique, `spendid.yaml` :

<<< ../../en/self-hosting/reverse-proxy/spendid.yaml{yaml}

Traefik vide aussitôt son tampon pour les réponses `text/event-stream`, et son middleware `compress` les laisse de côté. Le `readTimeout` de son entry point (60 s par défaut) ne couvre que la lecture de la requête, il ne coupe donc pas le flux ; ne définissez jamais `respondingTimeouts.writeTimeout` sur l'entry point qui sert spendid. Pour le HTTPS, ajoutez un entry point `websecure` sur `:443` avec un résolveur de certificats et dirigez-y le routeur : Traefik sert alors HTTP/2. Avec le fournisseur Docker, le même routeur, le même middleware et le même service se déclarent en labels sur le conteneur `spendid`.
