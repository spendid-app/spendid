# Spécification fonctionnelle

Le workflow général est celui de Tricount, sans chercher la copie exacte : on liste ses groupes, **on entre dans un groupe**, et c'est là qu'on crée une dépense. Un bouton d'ajout global qui demande le groupe ensuite, comme Splitwise, viendra plus tard.

### Carte de navigation

```text
Connexion / inscription  (mobile : choix du serveur avant)
└─ Liste des groupes  (archivés repliés en bas)
   ├─ Créer un groupe
   ├─ Rejoindre par lien ou QR  → aperçu → « Qui es-tu ? »
   ├─ Paramètres utilisateur
   │  ├─ Profil, langue, thème
   │  ├─ Moyens de paiement
   │  ├─ Notifications
   │  ├─ Compte : mot de passe, export, suppression
   │  └─ Serveur et à propos
   └─ Groupe
      ├─ Onglet Dépenses  (liste, recherche, filtres)  → Détail → Formulaire de dépense
      ├─ Onglet Soldes
      ├─ Onglet Remboursements  → Marquer comme remboursé
      ├─ Onglet Stats
      ├─ Participants
      ├─ Invitation  (lien, QR code, régénérer)
      ├─ Fil d'activité
      └─ Paramètres du groupe  (titre, icône, description, catégories, archiver, quitter, supprimer)
```

### Écrans

| Écran | Contenu | Actions | États à prévoir |
| --- | --- | --- | --- |
| Connexion, inscription | e-mail, mot de passe, nom ; sur mobile, URL du serveur | se connecter, créer un compte, mot de passe oublié (si SMTP) | erreur d'identifiants, inscription fermée ou sur code, serveur injoignable, version incompatible |
| Liste des groupes | icône, titre, mon solde, dernière activité | créer, rejoindre, ouvrir, archiver | vide (invitation à créer ou rejoindre), hors-ligne (copie locale), groupes avec modifications en attente |
| Création et édition d'un groupe | titre, icône emoji, description, devise, participants initiaux | enregistrer | devise verrouillée s'il y a des dépenses |
| Onglet Dépenses | dépenses par date décroissante, groupées par jour, titre, payeur(s), montant, catégorie | ajouter, ouvrir, rechercher, filtrer | vide, aucun résultat, éléments « en attente » ou en conflit |
| Détail d'une dépense | tous les champs, parts résolues, photos | modifier, supprimer, voir les photos | supprimée par un autre membre |
| Formulaire de dépense | titre, montant, date, payeur(s), personnes concernées, mode de répartition, catégorie, description, photos | enregistrer, annuler | erreurs de validation en direct (somme, pourcentages), brouillon conservé si l'appli est fermée |
| Onglet Soldes | un solde par participant, positif si on lui doit | filtrer, ouvrir un participant | aucune dépense, soldes tous à zéro |
| Onglet Remboursements | plan proposé : qui paie qui et combien | marquer comme remboursé, voir les moyens de paiement du bénéficiaire | tout est réglé |
| Stats | totaux par catégorie, par mois, par participant ; période tout, année ou mois | changer de période | pas assez de données |
| Participants | liste, qui est lié à un compte, « moi » | ajouter, renommer, archiver ; retirer un compte du groupe (owner) | participant utilisé : suppression refusée ; réactivation refusée si le nom est pris |
| Invitation | lien, QR code | copier, partager, régénérer (en ligne seulement) | lien révoqué |
| Rejoindre | titre du groupe, participants libres | choisir qui je suis ou créer un participant | lien invalide, participant déjà pris, déjà membre |
| Conflit de synchronisation | ma version et celle du serveur | garder la mienne, prendre la leur | dépense supprimée entre-temps |
| Moyens de paiement | IBAN, téléphone, PayPal, lien personnel | ajouter, modifier, supprimer | valeur masquée par défaut |

### Règles métier

| Sujet | Règle |
| --- | --- |
| Création d'un groupe | Le créateur est `owner` et son participant est créé et lié automatiquement (son nom de compte). Les catégories par défaut sont copiées dans le groupe : Courses, Restaurant, Logement, Transport, Voyage, Loisirs, Santé, Cadeaux, Factures, Autre |
| Devise du groupe | Unique, choisie à la création (ISO 4217), modifiable tant qu'il n'y a aucune dépense, ensuite verrouillée. Tous les montants du groupe sont dans cette devise ; il n'y a pas de conversion |
| Dépense : champs | Titre de 1 à 128 caractères, montant strictement positif jusqu'à 10^12 unités mineures, date au jour près (sans fuseau, aujourd'hui par défaut), au moins un payeur, au moins une personne concernée |
| Payeurs | Un montant par payeur ; la somme des payeurs vaut le montant total |
| Longueurs et plafonds | Titre de groupe 1 à 80, nom de participant 1 à 60, nom de catégorie 1 à 40, titre de dépense 1 à 128, description 1 à 1024, nom affiché 1 à 60 caractères ; poids de part de 1 à 1000, pourcentage de 1 à 10 000 points de base |
| Répartition | Égale : tous les concernés. Parts : poids entiers. Montants : leur somme vaut le total. Pourcentages : leur somme vaut 100 %. Le reste est réparti au plus grand reste. Le client n'envoie que les entrées (mode, poids, pourcentages ou montants) ; le serveur calcule et stocke les parts, et son résultat fait foi |
| Modification et suppression | Tout membre peut modifier ou supprimer toute dépense, comme dans Tricount ; le fil d'activité garde la trace (titre, montant, champs modifiés). La suppression est logique : la dépense disparaît des écrans et des soldes mais reste en base jusqu'à la purge des tombstones (90 jours). Pas de restauration depuis l'interface en v1 |
| Remboursement | Une dépense de type `reimbursement` : un payeur, un bénéficiaire, un montant. Depuis l'onglet Remboursements, « marquer comme remboursé » préremplit le montant proposé, que l'on peut réduire pour un paiement partiel. Un remboursement est exclu des statistiques par catégorie. Si un autre remboursement du même payeur au même bénéficiaire a été créé depuis la dernière synchronisation du client, le serveur répond « conflit : doublon possible » (`possible_duplicate`) et l'utilisateur choisit de garder le sien ou de l'abandonner |
| Soldes | Solde = payé moins dû, dans la devise du groupe ; positif = on lui doit |
| Participants | Nom unique dans le groupe, sans tenir compte de la casse. Un participant utilisé par une dépense ne se supprime pas : on l'archive (il n'apparaît plus pour les nouvelles dépenses). Un participant lié à un compte ne se supprime pas tant que le compte est membre. La réactivation d'un participant archivé est refusée si son nom est pris (`name_taken`) |
| Rejoindre | Le lien montre le titre et les participants non liés ; on choisit qui on est, ou on crée un participant. Un participant ne peut être réclamé que par un compte : si quelqu'un l'a pris entre-temps, on choisit à nouveau. Un membre déjà dans le groupe est simplement redirigé |
| Quitter un groupe | Un membre peut partir : son participant reste, délié de tout compte. Le `owner` ne peut partir qu'après avoir transféré la propriété à un membre, ou s'il est le dernier membre (le groupe vide est alors nettoyé après le délai) |
| Supprimer un groupe | `owner` seulement, en tapant le titre pour confirmer ; suppression logique ; les anciens membres reçoivent 410 `group_deleted` à leur prochaine synchronisation et leur client purge sa copie (en prévenant si des modifications étaient en attente) |
| Retirer un membre | `owner` seulement, en ligne : le compte quitte le groupe, son participant reste, délié. Le client du compte retiré reçoit 404 et signale « accès perdu » |
| Archiver | Par utilisateur : le groupe passe en bas de sa liste sans toucher aux autres |
| Hors-ligne | On peut créer et modifier dépenses, participants et catégories ; chaque élément en attente porte un badge et une bannière signale le mode hors-ligne. **Les actions destructrices ou de sécurité exigent le réseau** : supprimer ou quitter un groupe, régénérer le lien, transférer la propriété, retirer un membre, supprimer son compte |
| Recherche | Locale, sur titre, description, payeur et catégorie ; filtres par catégorie, participant et période |
| Stats | Totaux par catégorie, par mois (barres), payé et dû par participant ; période tout, année ou mois ; les remboursements sont exclus des totaux par catégorie |
| Fil d'activité | Dépense ajoutée, modifiée ou supprimée, participant arrivé ou parti, tiré du journal de synchronisation (chaque entrée garde un résumé : titre, montant, champs modifiés) |
| Limites | 100 participants par groupe, 10 000 dépenses par groupe, 5 photos par dépense, 5 Mio par photo ; ce sont des valeurs par défaut, réglables par l'admin (variables `LIMIT_*`) et servies aux clients par `GET /v1/server` |
| Photo de profil | Facultative, jpeg, png ou webp, 5 Mio au plus, réencodée et réduite par sharp (EXIF supprimé). Visible des membres des groupes communs ; sans photo, initiales colorées. Modifiable en ligne seulement, depuis le profil |
