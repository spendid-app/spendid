# Auto-hébergement

Hébergez votre propre serveur spendid : un conteneur qui sert l'application web et son API, à partir d'une image publiée.

- [Installation](./installation) : démarrer le serveur avec SQLite ou PostgreSQL.
- [Accès réseau](./network-access) : atteindre l'instance depuis d'autres appareils, en HTTP simple sur un réseau privé ou en HTTPS avec Tailscale ou un tunnel Cloudflare.
- [Fichiers Compose](./compose-files) : ce que chacun démarre, avec son fichier env.
- [Exploitation](./operations) : le choix de la base, les variables d'environnement, le reverse proxy, les journaux, la réinitialisation des mots de passe et les mises à jour.
- [Configuration](./configuration) : chaque variable d'environnement, avec sa valeur par défaut, ses limites et les secrets donnés par fichier.
- [Reverse proxy](./reverse-proxy) : placer Caddy, nginx ou Traefik devant le serveur, avec les réglages qu'exige le flux temps réel.
- [Sauvegarde et restauration](./backup) : quoi sauvegarder, comment restaurer et comment le tester.
- [Référence de l'API](../api/reference) : comment appeler le serveur.
