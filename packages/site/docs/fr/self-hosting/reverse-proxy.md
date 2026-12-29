# Reverse proxy

::: warning spendid est en bêta
Exposer votre instance sur internet avec un reverse proxy est fortement déconseillé. Sur un réseau privé, un reverse proxy peut la servir en HTTPS.
:::

Avec votre propre domaine, placez un reverse proxy devant spendid : il détient le certificat, et les navigateurs atteignent l’instance en HTTPS. Cette page donne une configuration testée pour Caddy, nginx et Traefik. Sans domaine, voyez les autres moyens d’[accès réseau](./network-access).

| Proxy             | Ce qu’il lui faut pour spendid                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Caddy (conseillé) | rien de plus que la route : le HTTPS est automatique et le flux temps réel passe                                            |
| Traefik           | rien non plus pour le flux ; ne définissez jamais de délai d’écriture sur son entry point                                   |
| nginx             | mise en tampon et compression désactivées et délai de lecture de plus de 25 s sur `/v1/events`, corps de requête plus grand |

## Préparer spendid

1. Dans `.env`, indiquez l’adresse publique, et faites confiance à l’adresse du client que le proxy transmet, pour que les limites de débit comptent chaque client plutôt que le proxy :

   ```ini
   BASE_URL=https://spendid.example.com
   TRUST_PROXY=true
   ```

2. **Ne laissez que le proxy atteindre le port 3000.** Avec `TRUST_PROXY`, un client qui atteint directement le serveur peut choisir l’adresse sous laquelle il est compté, et Docker publie les ports sans tenir compte des règles des pare-feu tels que `ufw`. Par défaut, le port n’est publié que sur la machine :
   - pour un proxy installé sur la machine, laissez `SPENDID_BIND_ADDRESS` absente de `.env`, ou vide ;
   - pour un proxy dans un conteneur, faites de même, et attachez le proxy au réseau du projet, `spendid_default` : depuis son conteneur, il n’atteint pas le port publié sur la machine ;
   - pour un proxy sur une autre machine, donnez à `SPENDID_BIND_ADDRESS` une adresse du serveur que seul le proxy atteint, comme celle d’un VPN entre les deux.
3. Recréez le conteneur avec `docker compose up --detach --wait`.

Les exemples appellent le serveur `spendid:3000`, son nom sur le réseau du projet, et le domaine `spendid.example.com`. Mettez votre domaine, et `localhost:3000` pour un proxy installé sur la machine, ou l’adresse du serveur pour un proxy sur une autre.

## Caddy

`Caddyfile` :

<<< ../../en/self-hosting/reverse-proxy/Caddyfile{txt}

Rien d’autre n’est nécessaire : Caddy obtient le certificat, sert HTTP/2, vide aussitôt son tampon pour les réponses `text/event-stream` et ne leur impose aucun délai. Sa directive `encode` peut rester active : elle ne retient pas les événements.

## nginx

`nginx.conf`, à placer dans `/etc/nginx/conf.d/` :

<<< ../../en/self-hosting/reverse-proxy/nginx.conf{nginx}

Pour le HTTPS, remplacez `listen 80;` par `listen 443 ssl;`, ajoutez `http2 on;` et vos lignes `ssl_certificate` et `ssl_certificate_key` (par exemple avec Certbot), et redirigez le port 80 vers HTTPS dans un second bloc `server`. Gardez `proxy_read_timeout` au-dessus de 25 s.

## Traefik

Configuration statique, `traefik.yaml` :

<<< ../../en/self-hosting/reverse-proxy/traefik.yaml{yaml}

Configuration dynamique, `spendid.yaml` :

<<< ../../en/self-hosting/reverse-proxy/spendid.yaml{yaml}

Traefik vide aussitôt son tampon pour les réponses `text/event-stream`, et son middleware `compress` les laisse de côté. Le `readTimeout` de son entry point (60 s par défaut) ne couvre que la lecture de la requête, il ne coupe donc pas le flux ; ne définissez jamais `respondingTimeouts.writeTimeout` sur l’entry point qui sert spendid. Pour le HTTPS, ajoutez un entry point `websecure` sur `:443` avec un résolveur de certificats et dirigez-y le routeur : Traefik sert alors HTTP/2. Avec le fournisseur Docker, le même routeur, le même middleware et le même service se déclarent en labels sur le conteneur `spendid`.

## Ce que demande le flux temps réel

Les exemples ci-dessus respectent déjà cette section et les suivantes : lisez-les pour adapter votre propre configuration, ou un autre proxy.

`GET /v1/events` est un flux d’[événements envoyés par le serveur](https://html.spec.whatwg.org/multipage/server-sent-events.html) (SSE) : une longue réponse HTTP par appareil, qui lui signale qu’un de ses groupes a changé. Le serveur écrit un commentaire de battement toutes les 25 secondes et envoie `retry: 1000`, si bien qu’un flux coupé revient une seconde plus tard ; après une reconnexion, l’application se resynchronise, rien n’est perdu.

| Réglage                              | Valeur                                                             | Sans lui                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mise en tampon et compression        | toutes deux désactivées pour `/v1/events`                          | nginx avec les deux activées retient les événements, et même les en-têtes, dans son tampon de compression : l’application ne reçoit jamais de signal |
| Délai de lecture (depuis le serveur) | plus long que le battement de 25 s ; 60 s est la valeur habituelle | un délai plus court ferme chaque flux entre deux battements, et les clients se reconnectent en boucle                                                |
| Délai d’écriture (vers le client)    | aucun, le réglage par défaut des trois proxys                      | le flux est fermé à sa première écriture après le délai                                                                                              |
| Version HTTP vers les navigateurs    | HTTP/2, qui vient avec le TLS                                      | les navigateurs ouvrent au plus 6 connexions HTTP/1.1 par domaine, et chaque onglet tient un flux : le septième onglet ne se charge plus             |
| Version HTTP vers le serveur         | HTTP/1.1 avec keep-alive                                           | le réglage par défaut de nginx, HTTP/1.0, diffuse quand même mais ouvre une nouvelle connexion vers le serveur à chaque requête                      |

Le serveur envoie déjà `Cache-Control: no-cache` et `X-Accel-Buffering: no` sur le flux. Le second en-tête désactive la mise en tampon de nginx pour cette réponse même si votre configuration l’oublie, c’est pourquoi nginx diffuse même avec la mise en tampon et la compression activées, sauf si `proxy_ignore_headers` écarte cet en-tête. La limite des navigateurs en HTTP/1.1 n’est pas couverte par le test de fumée, qui parle HTTP/1.1 aux proxys.

## Corps des requêtes

Le serveur limite le corps de chaque requête, et répond 413 à un corps plus grand sans en lire plus que la limite : 1 Mio par défaut, 64 Kio sous `/auth`, la taille de la photo pour un envoi (`LIMIT_PHOTO_MB`, 5 Mio pour une photo de profil), et pour l’import d’un groupe, le plus grand, le plus gros export d’un groupe dans les limites de l’instance : environ 262 Mio avec les limites par défaut, davantage si vous augmentez `LIMIT_PARTICIPANTS` ou `LIMIT_EXPENSES` (voir [configuration](./configuration#stockage-et-limites)). nginx refuse par défaut tout corps de plus de 1 Mio, ce qui bloquerait les envois de photos et les imports avec sa propre réponse 413, si bien que l’exemple définit `client_max_body_size 262m`, le plus grand corps du serveur avec les limites par défaut : augmentez-le si vous les augmentez. Caddy et Traefik ne limitent pas les corps par défaut et laissent cela au serveur.

## Routes privées

Deux routes hors de l’API servent à la supervision, pas aux navigateurs ni à l’application :

| Route     | À travers le proxy | Pourquoi                                                                                                |
| --------- | ------------------ | ------------------------------------------------------------------------------------------------------- |
| `/health` | transmise          | elle dit seulement que le processus est vivant, et une sonde de disponibilité extérieure peut l’appeler |
| `/ready`  | reçoit un 404      | elle interroge la base de données à chaque appel, et dit si l’instance a un problème                    |

Chaque exemple répond lui-même 404 à `/ready`, sans rien transmettre. Un répartiteur de charge ou un orchestrateur l’appelle sur `spendid:3000`, depuis le réseau interne que le proxy partage avec le serveur (voir [la supervision](./maintenance#sante-et-journaux)).

## En-têtes de sécurité

Le serveur envoie ceux-ci sur chaque réponse, le proxy n’a donc qu’à les transmettre :

| En-tête                        | Valeur                                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`      | `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'` |
| `Referrer-Policy`              | `no-referrer`                                                                                        |
| `Permissions-Policy`           | `camera=(), geolocation=(), microphone=(), payment=(), usb=()`                                       |
| `Cross-Origin-Resource-Policy` | `same-site`                                                                                          |
| `X-Frame-Options`              | `DENY`                                                                                               |
| `X-Content-Type-Options`       | `nosniff`                                                                                            |

Ne les redéfinissez pas dans le proxy : une seconde `Content-Security-Policy` s’applique en plus de la première. Le [CORS](./configuration#serveur) est lui aussi traité par le serveur seul, le proxy n’a donc rien à régler.

Le seul en-tête laissé au proxy est `Strict-Transport-Security`, puisque le TLS s’arrête là. Chaque exemple le définit pour un an, sans `includeSubDomains` ; les navigateurs refusent alors le HTTP simple pour votre domaine pendant ce temps, retirez donc la ligne si vous risquez de le servir à nouveau sans TLS.

## Comment les exemples sont testés

Le test de fumée du projet (`bun run smoke:sse-proxy`) utilise chaque fichier tel quel. Il vérifie qu’un signal traverse le proxy, qu’un flux silencieux pendant 70 s reste ouvert, que les clients reprennent après un redémarrage du proxy ou du serveur, que `/ready` reste privée et que les en-têtes du serveur passent.
