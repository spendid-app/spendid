# Accès réseau

::: warning spendid est en bêta
N’exposez pas votre instance sur internet sans protection. Gardez-la sur un réseau privé, le vôtre ou un [tailnet](#https-avec-tailscale), ou derrière [Cloudflare Access](#https-avec-un-tunnel-cloudflare).
:::

Par défaut, les fichiers Compose publient le port sur `127.0.0.1` : seule la machine du serveur atteint l’instance, à `http://localhost:3000`. Il y a plusieurs façons de l’utiliser depuis d’autres appareils :

| Moyen                                                                       | Qui atteint l’instance           | HTTPS | Ce qu’il faut                            |
| --------------------------------------------------------------------------- | -------------------------------- | ----- | ---------------------------------------- |
| [HTTP simple](#http-simple-sur-un-reseau-prive)                             | les appareils du même réseau     | non   | un réglage qui ouvre le port             |
| [Tailscale](#https-avec-tailscale)                                          | les appareils de votre tailnet   | oui   | un compte Tailscale, sur chaque appareil |
| [Tunnel Cloudflare](#https-avec-un-tunnel-cloudflare) avec Access           | les personnes que vous autorisez | oui   | un compte Cloudflare et un domaine       |
| [Reverse proxy](./reverse-proxy) <Badge type="danger" text="Déconseillé" /> | quiconque atteint le proxy       | oui   | un domaine et un port ouvert             |

## Donner à BASE_URL l’adresse que vous ouvrez

`BASE_URL` est l’adresse que l’on tape dans le navigateur : le même protocole, le même nom ou la même adresse IP, et le même port. Quand une page est ouverte à une autre adresse, le serveur refuse ses inscriptions, ses connexions et ses modifications, et la page dit qu’elle n’est pas à l’adresse du serveur.

Le protocole de `BASE_URL` décide aussi du cookie de session : `Secure` avec `https://`, et les navigateurs ne le gardent alors qu’en HTTPS, sans `Secure` avec `http://`. Quand il change, chacun se reconnecte.

Ce qu’un navigateur n’a pas encore envoyé reste à l’adresse où il a été saisi : avant de changer `BASE_URL`, ouvrez spendid en ligne sur chaque appareil.

Après une modification de `.env`, recréez le conteneur :

```sh
docker compose up --detach --wait
```

## HTTP simple sur un réseau privé

Dans `.env`, donnez à `BASE_URL` l’adresse de la machine sur le réseau, avec le port, et ouvrez le port avec `SPENDID_BIND_ADDRESS` :

```ini
BASE_URL=http://192.168.1.10:3000
SPENDID_BIND_ADDRESS=0.0.0.0
```

`SPENDID_BIND_ADDRESS` est l’adresse de la machine sur laquelle Docker publie le port, et `0.0.0.0` les désigne toutes. Sans elle, un téléphone sur le même Wi-Fi ne peut pas ouvrir l’instance, même avec la bonne `BASE_URL`.

Attribuez à cette machine une adresse fixe dans votre routeur, sans quoi l’adresse changera un jour. [Recréez le conteneur](#donner-a-base-url-l-adresse-que-vous-ouvrez), puis ouvrez `http://192.168.1.10:3000` sur un autre appareil du réseau.

Sur une machine qu’internet atteint aussi, `0.0.0.0` ouvrirait le port à tout le monde : donnez plutôt à `SPENDID_BIND_ADDRESS` l’adresse privée de la machine, comme son adresse dans votre VPN. Le serveur ne répond alors plus à `localhost` : utilisez cette adresse dans les commandes de ces pages.

Cet accès a des limites :

- **Les échanges passent en clair.** Quiconque est sur le réseau peut lire les mots de passe, le cookie de session et les dépenses. Réservez-le à un réseau dont les appareils sont de confiance, ou à un VPN qui chiffre les échanges, comme WireGuard. N’ouvrez jamais le port sur internet.
- **Les navigateurs réservent certains boutons au HTTPS.** Le code QR d’une invitation ne peut être ni copié ni partagé ; son lien peut être copié.

## HTTPS avec Tailscale

[Tailscale](https://tailscale.com) relie vos appareils dans un réseau privé, le tailnet, et donne à la machine du serveur un nom et un certificat. Rien n’est ouvert sur internet.

1. Installez Tailscale sur la machine du serveur et sur chaque appareil qui utilise spendid.
2. Dans la [page DNS](https://login.tailscale.com/admin/dns) de la console d’administration, activez MagicDNS, puis les certificats HTTPS. Les noms des machines qui obtiennent un certificat sont publiés dans des journaux publics : choisissez-en un qui ne révèle rien de privé.
3. Sur la machine du serveur, partagez le port 3000 en HTTPS :

```sh
tailscale serve --bg 3000
tailscale serve status
```

4. La seconde commande affiche l’adresse, comme `https://server.tailnet-name.ts.net`. Indiquez-la dans `.env`, et faites confiance à l’adresse du client que Tailscale transmet :

```ini
BASE_URL=https://server.tailnet-name.ts.net
TRUST_PROXY=true
```

5. Si `.env` définit `SPENDID_BIND_ADDRESS`, retirez-la : Tailscale atteint le port sur la machine même, et personne ne le contourne. Recréez ensuite le conteneur.

Le partage reprend après un redémarrage de la machine. `tailscale serve reset` y met fin.

## HTTPS avec un tunnel Cloudflare

Un [tunnel Cloudflare](https://developers.cloudflare.com/tunnel/) publie l’instance sous votre domaine sans ouvrir de port : `cloudflared`, sur votre machine, appelle Cloudflare, qui transmet les requêtes. Cloudflare déchiffre les échanges au passage, et peut donc les lire.

Tant que spendid est en bêta, placez [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/), de Cloudflare Zero Trust, devant lui : Access demande une connexion avant qu’une requête n’atteigne votre serveur, et ne laisse passer que les personnes que vous désignez.

1. Ajoutez votre domaine à Cloudflare.
2. Dans le tableau de bord, sous **Networking** > **Tunnels**, créez un tunnel, et lancez sur la machine du serveur la commande d’installation qu’il affiche.
3. Pour que les personnes désignées puissent se connecter avec un code envoyé à leur adresse e-mail, ajoutez **One-time PIN** sous **Zero Trust** > **Integrations** > **Identity providers**.
4. Protégez l’adresse avant de la publier. Sous **Zero Trust** > **Access controls** > **Applications**, choisissez **Create new application**, puis **Self-hosted and private**, et **Add public hostname** avec le sous-domaine et le domaine de l’instance. Donnez-lui une règle d’accès (policy) dont l’action est **Allow**, avec une règle **Include** de sélecteur **Emails** qui liste l’adresse de chaque personne.
5. Dans le tunnel, ajoutez une route de type **Published application** : le même sous-domaine et le même domaine, et `http://localhost:3000` comme URL du service.
6. Indiquez l’adresse dans `.env`, et faites confiance à l’adresse du client que Cloudflare transmet :

```ini
BASE_URL=https://spendid.example.com
TRUST_PROXY=true
```

7. Si `.env` définit `SPENDID_BIND_ADDRESS`, retirez-la : `cloudflared` atteint le port sur la machine même. Recréez ensuite le conteneur.

Ouvrez l’adresse dans une fenêtre privée : la page de connexion de Cloudflare doit s’afficher avant spendid.

Avec Access :

- Ajoutez l’adresse e-mail d’un nouveau membre à la règle d’accès avant de lui envoyer un lien d’invitation.
- Une session Access dure 24 heures par défaut, et vous pouvez l’allonger. Quand elle se termine, rechargez la page pour vous reconnecter.
- La connexion d’Access est faite pour un navigateur : un script qui appelle l’API, et l’application Android en développement, demandent une configuration en plus pour la passer.

Avant de donner l’adresse :

- Donnez à [`REGISTRATION`](./configuration#inscription) la valeur `invite` ou `closed`, comme seconde barrière.
- Bloquez `/ready` par une règle de sécurité de Cloudflare : elle [n’est pas destinée au public](./reverse-proxy#routes-privees).
- Laissez désactivées les options de Cloudflare qui ajoutent des scripts aux pages, comme Rocket Loader : la [politique de sécurité](./reverse-proxy#en-tetes-de-securite) de spendid les bloque.
- Créez un tunnel nommé, comme ci-dessus. Un tunnel rapide (`trycloudflare.com`) ne transporte pas le [flux temps réel](./reverse-proxy#ce-que-demande-le-flux-temps-reel).
- Cloudflare refuse une requête de plus de 100 Mo avec ses offres Free et Pro, ce que seul l’import d’un très gros groupe atteint.
