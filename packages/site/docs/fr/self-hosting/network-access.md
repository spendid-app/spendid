# Accès réseau

Après l'[installation](./installation), l'instance ne fonctionne que dans un navigateur de sa propre machine, à `http://localhost:3000`. Il y a plusieurs façons de l'utiliser depuis d'autres appareils :

| Moyen                                                 | Qui atteint l'instance         | HTTPS | Ce qu'il faut                            |
| ----------------------------------------------------- | ------------------------------ | ----- | ---------------------------------------- |
| [HTTP simple](#http-simple-sur-un-reseau-prive)       | les appareils du même réseau   | non   | rien                                     |
| [Tailscale](#https-avec-tailscale)                    | les appareils de votre tailnet | oui   | un compte Tailscale, sur chaque appareil |
| [Tunnel Cloudflare](#https-avec-un-tunnel-cloudflare) | tout internet                  | oui   | un compte Cloudflare et un domaine       |
| Votre propre [reverse proxy](./reverse-proxy)         | quiconque atteint le proxy     | oui   | un domaine et un port ouvert             |

## Donner à BASE_URL l'adresse que vous ouvrez

`BASE_URL` est l'adresse que l'on tape dans le navigateur : le même protocole, le même nom ou la même adresse IP, et le même port. Quand une page est ouverte à une autre adresse, le serveur refuse ses inscriptions, ses connexions et ses modifications, et la page dit qu'elle n'est pas à l'adresse du serveur.

Le protocole de `BASE_URL` décide aussi du cookie de session : `Secure` avec `https://`, et les navigateurs ne le gardent alors qu'en HTTPS, sans `Secure` avec `http://`. Quand il change, chacun se reconnecte.

Ce qu'un navigateur n'a pas encore envoyé reste à l'adresse où il a été saisi : avant de changer `BASE_URL`, ouvrez spendid en ligne sur chaque appareil.

Après une modification du fichier env, recréez le conteneur :

```txt
docker compose --file <file> up --detach --wait
```

## HTTP simple sur un réseau privé

Donnez à `BASE_URL` l'adresse de la machine sur le réseau, avec le port, par exemple dans `minimal.env` :

```txt
BASE_URL=http://192.168.1.10:3000
```

Attribuez à cette machine une adresse fixe dans votre routeur, sans quoi l'adresse changera un jour. Ouvrez ensuite `http://192.168.1.10:3000` sur un autre appareil du réseau.

Cet accès a des limites :

- **Les échanges passent en clair.** Quiconque est sur le réseau peut lire les mots de passe, le cookie de session et les dépenses. Réservez-le à un réseau dont vous connaissez les appareils, ou à un VPN qui chiffre les échanges, comme WireGuard. N'ouvrez jamais le port sur internet.
- **L'application web ne peut être ni installée ni ouverte hors ligne.** Les navigateurs ne le permettent qu'en HTTPS. Une page déjà ouverte garde vos modifications quand la connexion tombe, et les envoie à son retour.
- **Les navigateurs réservent certains boutons au HTTPS.** Le QR code d'une invitation ne peut être ni copié ni partagé ; son lien peut être copié.

## HTTPS avec Tailscale

[Tailscale](https://tailscale.com) relie vos appareils dans un réseau privé, le tailnet, et donne à la machine du serveur un nom et un certificat. Rien n'est ouvert sur internet.

1. Installez Tailscale sur la machine du serveur et sur chaque appareil qui utilise spendid.
2. Dans la [page DNS](https://login.tailscale.com/admin/dns) de la console d'administration, activez MagicDNS, puis les certificats HTTPS. Les noms des machines qui obtiennent un certificat sont publiés dans des journaux publics : choisissez-en un qui ne révèle rien de privé.
3. Sur la machine du serveur, partagez le port 3000 en HTTPS :

```txt
tailscale serve --bg 3000
tailscale serve status
```

4. La seconde commande affiche l'adresse, comme `https://server.tailnet-name.ts.net`. Indiquez-la dans le fichier env, et faites confiance à l'adresse du client que Tailscale transmet :

```txt
BASE_URL=https://server.tailnet-name.ts.net
TRUST_PROXY=true
```

5. Dans le fichier Compose, ne publiez le port que sur la machine, pour que personne ne contourne Tailscale : `"127.0.0.1:3000:3000"` au lieu de `"3000:3000"`. Recréez ensuite le conteneur.

Le partage reprend après un redémarrage de la machine. `tailscale serve reset` y met fin.

## HTTPS avec un tunnel Cloudflare

Un [tunnel Cloudflare](https://developers.cloudflare.com/tunnel/) publie l'instance sous votre domaine sans ouvrir de port : `cloudflared`, sur votre machine, appelle Cloudflare, qui transmet les requêtes. Cloudflare déchiffre les échanges au passage, et peut donc les lire.

1. Ajoutez votre domaine à Cloudflare.
2. Dans le tableau de bord, sous **Networking** > **Tunnels**, créez un tunnel, et lancez sur la machine du serveur la commande d'installation qu'il affiche.
3. Ajoutez une route de type **Published application** : un sous-domaine, votre domaine, et `http://localhost:3000` comme URL du service.
4. Indiquez l'adresse dans le fichier env, et faites confiance à l'adresse du client que Cloudflare transmet :

```txt
BASE_URL=https://spendid.example.com
TRUST_PROXY=true
```

5. Dans le fichier Compose, ne publiez le port que sur la machine : `"127.0.0.1:3000:3000"` au lieu de `"3000:3000"`. Recréez ensuite le conteneur.

Avant de donner l'adresse :

- N'importe qui peut désormais atteindre la page : donnez à [`REGISTRATION`](./configuration#inscription) la valeur `invite` ou `closed`.
- Bloquez `/ready` par une règle de sécurité de Cloudflare : elle [n'est pas destinée au public](./reverse-proxy#routes-privees).
- Laissez désactivées les options de Cloudflare qui ajoutent des scripts aux pages, comme Rocket Loader : la [politique de sécurité](./reverse-proxy#en-tetes-de-securite) de spendid les bloque.
- Créez un tunnel nommé, comme ci-dessus. Un tunnel rapide (`trycloudflare.com`) ne transporte pas le [flux temps réel](./reverse-proxy#ce-que-demande-le-flux-temps-reel).
- Cloudflare refuse une requête de plus de 100 Mo avec ses offres Free et Pro, ce que seul l'import d'un très gros groupe atteint.
