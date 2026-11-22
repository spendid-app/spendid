# Sécurité et vie privée

### Modèle de menace

On protège : les données d'un groupe contre les non-membres, les moyens de paiement contre toute fuite de base ou de sauvegarde, les comptes contre le vol de session et le bourrage d'identifiants. On ne prétend pas protéger contre l'administrateur de l'instance : il peut lire la base. Les montants et titres de dépenses ne sont donc pas chiffrés de bout en bout (ce serait incompatible avec la recherche, les exports et la restauration simple) ; c'est un choix documenté dans la page de vie privée du site.

### Authentification et sessions

- Mots de passe hachés par better-auth (scrypt), longueur minimale 10, pas de règles de composition. Vérification d'e-mail seulement si un SMTP est configuré. Limitation de débit sur connexion, inscription et réinitialisation (par IP et par compte, en mémoire puis en base si plusieurs instances).
- Web : cookie de session `HttpOnly`, `Secure`, `SameSite=Lax`, vérification d'`Origin` sur toute écriture. Mobile : jeton bearer stocké dans le keystore (flutter\_secure\_storage). Chaque appareil a sa session révocable depuis les réglages ; changer le mot de passe révoque les autres.
- Les inscriptions peuvent être fermées ou soumises à un code d'invitation défini par variable d'environnement. Il n'y a pas de rôle administrateur dans l'appli en v1 : l'administration passe uniquement par les variables d'environnement.

### Autorisations

- Tout accès à une route `/groups/{id}/...` passe par un middleware d'appartenance qui renvoie 404 (pas 403) aux non-membres, pour ne pas révéler l'existence d'un groupe, sauf 410 `group_deleted` pour les anciens membres d'un groupe supprimé (ils le connaissaient). Tous les membres modifient les dépenses ; supprimer le groupe, régénérer le lien et retirer des comptes sont réservés au owner.
- Le lien d'invitation est un jeton aléatoire de 128 bits, sans expiration (décision) ; il peut être régénéré par le owner, ce qui invalide l'ancien. Rejoindre est limité en débit.
- Risques acceptés en v1 : un lien d'invitation divulgué donne les droits d'un membre (le owner peut régénérer le lien et retirer des comptes ; la suppression logique des dépenses limite les dégâts) ; un participant sans compte est réclamé par la première personne qui rejoint (comme dans Tricount).
- Médias servis par une route authentifiée (jamais d'URL publique devinable), avec `Content-Disposition` et `X-Content-Type-Options: nosniff`. Les images sont réencodées par sharp (EXIF supprimé, dimensions plafonnées) : on ne sert jamais le fichier d'origine.

### Moyens de paiement (IBAN, téléphone, PayPal, lien)

Ce sont les données les plus sensibles de l'appli, d'où des règles plus strictes que le reste :

- Stockage chiffré : AES-256-GCM, nonce aléatoire de 96 bits, la clé dérivée (HKDF) de la variable `SECRET_KEY` avec un contexte propre aux moyens de paiement ; `key_version` permet la rotation. La base ou une sauvegarde volée ne révèle donc rien sans `SECRET_KEY`, qui doit être conservée séparément des sauvegardes.
- Appartiennent à un compte, pas à un groupe. Hors du journal de synchronisation, hors du snapshot, hors des exports et sauvegardes JSON de groupe, hors des journaux applicatifs et des rapports d'erreur (liste de champs à masquer dans LogLayer).
- Visibilité par défaut : seuls les membres d'un groupe dont le plan de remboursement contient un virement à destination de ce compte peuvent lire ses moyens de paiement, et seulement sur demande explicite (`GET` à la demande, pas de préchargement). Chaque lecture par un autre compte est inscrite dans un journal d'accès consultable par le propriétaire.
- Pas de lecture hors ligne : la réponse n'est mise en cache ni dans Dexie ni dans Drift.
- Validation : IBAN (clé mod 97), téléphone E.164, PayPal (e-mail ou nom), lien en https uniquement, domaines non résolus ni suivis par le serveur. Affichage masqué par défaut avec action « afficher » et « copier ».

### Application web

- En-têtes par le reverse proxy fourni en exemple et par Hono (`secureHeaders`) : CSP stricte (pas d'inline, `default-src 'self'`), `Referrer-Policy: no-referrer`, `Permissions-Policy` minimale, HSTS conseillé.
- Pas de `v-html` sur des données utilisateur (règle de lint). Les liens externes en `rel="noopener noreferrer"`.
- Service worker : ne met en cache que les ressources statiques et ne conserve aucune réponse d'API contenant un moyen de paiement.

### Données personnelles et RGPD

- Données collectées : e-mail, nom affiché, contenu des groupes, appareils (nom, plate-forme, point de terminaison push). Aucune télémétrie, aucun traceur, y compris dans l'appli mobile (le flavor foss n'embarque aucune bibliothèque Google).
- Suppression de compte : délai de grâce de 30 jours (annulable), puis suppression du compte, des appareils et des moyens de paiement ; le participant lié dans chaque groupe est conservé pour ne pas fausser les soldes, anonymisé en « Ancien membre ».
- Export : l'utilisateur peut télécharger ses données (profil, groupes, dépenses) en JSON.

### Chaîne d'approvisionnement et secrets

- Images Docker épinglées par version et par condensé, `bun install --frozen-lockfile`, `pub get` avec lockfile, Dependabot ou Renovate, `bun audit` et `osv-scanner` en CI.
- Aucun secret dans le dépôt ; les variables sensibles (`SECRET_KEY`, mot de passe de base, SMTP) se passent aussi par fichier (`*_FILE`) pour Docker secrets. Rotation de `SECRET_KEY` documentée (commande de rechiffrement).
- Politique de signalement : `SECURITY.md` avec une adresse de contact et la fonction de signalement privé de GitHub.
- Tests de sécurité automatiques : un test d'intégration parcourt toutes les routes de l'OpenAPI avec un compte non membre et exige 404/403, un autre vérifie qu'aucune réponse de synchronisation ni export ne contient de moyen de paiement.
