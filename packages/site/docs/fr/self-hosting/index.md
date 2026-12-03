# Auto-hébergement

Hébergez votre propre serveur spendid. Il est en cours de développement et pas encore publié : vous construisez l'image à partir des sources, et vous obtenez le serveur et son API, sans application web ni mobile pour l'instant.

Déjà disponible :

- [Configuration](./configuration) : chaque variable d'environnement, avec sa valeur par défaut, ses limites et les secrets donnés par fichier.

En anglais :

- [Installation](/self-hosting/installation) : construire l'image et la démarrer avec SQLite ou PostgreSQL.
- [Exploitation](/self-hosting/operations) : le choix de la base, les fichiers Compose, les variables d'environnement, le reverse proxy, les journaux, la réinitialisation des mots de passe et les mises à jour.
- [Reverse proxy](/self-hosting/reverse-proxy) : placer Caddy, nginx ou Traefik devant le serveur, avec les réglages qu'exige le flux temps réel.
- [Sauvegarde et restauration](/self-hosting/backup) : quoi sauvegarder, comment restaurer et comment le tester.
- [Référence de l'API](/api/reference) : comment appeler le serveur.
