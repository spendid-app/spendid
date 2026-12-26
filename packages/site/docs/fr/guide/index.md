# Guide

Cette section expliquera comment utiliser spendid : créer un groupe, ajouter des dépenses, lire les soldes et se rembourser. Elle s'écrit au fil des fonctionnalités.

## Créer un groupe

Choisissez **Create a group** dans la barre latérale ou dans la vue d'ensemble, puis remplissez le formulaire :

- **Titre** : jusqu'à 80 caractères.
- **Icône** : facultative. Le bouton à côté du titre ouvre les icônes par catégorie, avec une recherche.
- **Devise** : tous les montants du groupe sont dans cette devise. Elle peut changer tant que le groupe n'a aucune dépense.
- **Description** : jusqu'à 1024 caractères, facultative.
- **Participants** : vous êtes le premier, sous le nom de votre compte. Ajoutez les autres par leur nom ; vous pouvez alors changer votre nom, ou choisir **This is me** sur un autre participant. Si vous tenez les comptes sans partager les dépenses, appuyez sur **Me** pour n'être aucun des participants : le vôtre peut alors être retiré. Deux participants ne peuvent pas porter le même nom, majuscules comprises.

**Create** l'ouvre. Si la connexion échoue, envoyez à nouveau le formulaire tel quel : il ne crée le groupe qu'une fois. Si vous le modifiez ou le fermez d'abord, vérifiez la liste de vos groupes : le premier s'y trouve peut-être déjà, et le créer à nouveau en ferait un second.

## Parcourir les dépenses

Un groupe s'ouvre sur ses dépenses, le jour le plus récent en premier. Chacune affiche son titre, son montant, qui l'a payée et sa date ; selon la largeur, la liste affiche aussi pour qui elle a été payée, sa catégorie et comment elle est répartie. Votre propre participant ressort en gras, ici comme partout ailleurs dans le groupe. L'en-tête de chaque jour donne ce qui a été dépensé ce jour-là, remboursements exclus, et reste en haut pendant que ses dépenses défilent, jusqu'à ce que le jour suivant le pousse. Laissez le pointeur sur une cellule pour lire ce qu'elle coupe, ou ce que la ligne n'affiche pas : ce que doit chaque participant, ce qu'a payé chaque payeur, la description de la dépense.

Sur un grand écran, le bout d'une ligne propose de modifier, dupliquer ou supprimer la dépense : un bouton pour chaque action quand la liste est assez large, et un menu **⋯** sinon. Un clic droit ou un appui long sur une ligne, ou sur une tuile de téléphone, ouvre le même menu.

Choisissez une dépense pour ouvrir, dans une fenêtre au-dessus de la liste, sa description, ce que chaque participant a payé et doit, qui l'a ajoutée et qui l'a modifiée en dernier. **Edit** et **Duplicate** ouvrent le formulaire ci-dessous. **Delete** demande une confirmation, puis supprime la dépense pour tous les membres : c'est définitif.

## Ajouter ou modifier une dépense

**Add an expense**, dans l'en-tête du groupe, ouvre le formulaire dans une fenêtre au-dessus de la page, et la flèche à côté propose **Add a reimbursement**. Sur un téléphone, le bouton flottant **+** propose les deux ; **Edit** et **Duplicate** l'ouvrent rempli avec une dépense, un duplicata étant daté du jour.

- Un remboursement va d'un participant (**From**) à un autre (**To**), sans catégorie ni répartition.
- **Title**, **Amount** et **Date** : le montant se tape comme l'écrit votre langue (`42.10` en anglais, `42,10` en français), sans plus de décimales que la devise n'en a. En anglais, la virgule convient aussi (`42,10`), mais `1,234` vaut mille deux cent trente-quatre. La date est celle du jour par défaut.
- **Category** et **Description** : facultatives.
- **Paid by** : vous par défaut ; si vous n'êtes aucun des participants, choisissez qui a payé. **Several**, à côté du libellé, permet de cocher qui a payé et de donner à chacun son montant, dont la somme doit faire le total.
- **Paid for** : cochez les participants concernés, puis choisissez la répartition, à côté du libellé : **Even** (à parts égales), **Shares** (un nombre entier pour chacun, par exemple 2 pour un couple), **Amounts** (dont la somme fait le total) ou **Percentages** (dont la somme fait 100 %). La part de chaque participant s'affiche pendant la saisie, calculée comme le fera le serveur, de même que ce qui reste à répartir ou de combien les montants dépassent.

Les participants archivés ne sont pas proposés pour une nouvelle dépense ; une dépense que vous modifiez garde ceux qu'elle nomme déjà.

**Create**, ou **Save** pour une dépense modifiée, met la dépense dans la liste tout de suite, même hors ligne. Tant que le serveur est injoignable, un message indique que la dépense est enregistrée sur cet appareil ; elle part au retour du réseau, quand vous revenez à la fenêtre ou à la prochaine ouverture de spendid, quelle que soit la page ouverte. Si quelqu'un d'autre a modifié la dépense entre-temps, ou si le groupe n'est plus disponible, un message indique que votre modification n'a pas été appliquée. Fermer la fenêtre ou la page avant, ou **Cancel**, abandonne ce que vous avez saisi.

## Lire les soldes et rembourser

L'onglet **Balance** donne le solde de chaque participant : ce qu'il a payé moins ce qu'il doit. Un solde positif lui est dû, un solde négatif est ce qu'il doit. En dessous, ou à côté quand l'écran est assez large, **Reimbursements** indique qui paie qui et combien pour ramener chaque solde à zéro ; **All** et **Mine**, à côté du titre, affichent tous les remboursements ou seulement ceux que vous payez ou recevez, si vous êtes l'un des participants. Sur une grande fenêtre, le solde s'affiche dans le panneau à côté des dépenses.

**Mark as reimbursed**, sur un remboursement, ouvre le formulaire d'un nouveau remboursement rempli avec ses participants et son montant : baissez le montant pour un paiement partiel, et le reste demeure dans la liste.

Si un autre membre enregistre au même moment un remboursement entre les deux mêmes participants, le vôtre est retenu et le groupe affiche le sien : **Add mine** enregistre aussi le vôtre, **Drop mine** y renonce.

## Gérer les participants

**Participants**, une section du groupe à côté du solde, liste ses participants ; sur un téléphone, elle est dans le menu **⋯** de l'en-tête. Hors téléphone, le bouton des participants, dans l'en-tête du groupe, l'ouvre aussi. Un participant lié à un compte affiche la photo de ce compte, ou des initiales en couleur s'il n'en a pas, et le nom du compte sous le sien. Les deux sont relus à chaque ouverture de la liste ; sans connexion, la liste affiche les derniers lus, ou les initiales du participant. Un badge signale celui dont le compte possède le groupe, et les participants archivés, listés en dernier. Votre propre participant est marqué **(me)**.

- **Add participant**, sous la liste (**Add** quand la place manque), en crée un. Deux participants actifs ne peuvent pas porter le même nom, quelle que soit la casse.
- Le crayon à côté d'un nom le transforme en champ : appuyez sur Entrée pour renommer le participant dans toutes les dépenses qui le nomment, ou sur Échap pour annuler.
- Un participant sans compte propose **Archive**, en bouton sur sa ligne ou, quand la place manque, dans son menu **⋯** : le participant n'est plus proposé pour les nouvelles dépenses, mais garde ses dépenses et son solde. Un participant archivé peut être réactivé ; si un participant actif a pris son nom entre-temps, donnez-lui-en un autre.
- **Delete**, à côté, supprime définitivement un participant, après confirmation. C'est refusé pour un participant qu'une dépense nomme : archivez-le plutôt.

Un participant lié à un compte n'est ni archivé ni supprimé. Le propriétaire du groupe peut choisir **Unlink the account** : le membre garde son accès, sans être l'un des participants. **Remove the account** lui retire son accès : le compte quitte le groupe et n'y a plus accès, et son participant reste, sans compte. Ce changement et les deux ci-dessous demandent une connexion ; les autres se font aussi hors ligne, et partent avec la synchronisation suivante.

Vous n'êtes pas obligé d'être l'un des participants. **This is not me**, sur votre propre participant, le laisse dans le groupe avec ses dépenses et sans compte ; vous restez membre, avec les mêmes droits. **This is me**, sur un participant actif sans compte, en fait le vôtre. **Other members**, sous les participants, liste les membres qui n'en sont aucun, sous le nom de leur compte. Dans la vue d'ensemble, un tiret remplace votre solde dans un groupe où vous n'êtes pas participant, et le groupe ne compte dans aucun total.

## Modifier les réglages d'un groupe

**Settings**, une section du groupe à côté du solde, est dans le menu **⋯** de l'en-tête sur un téléphone. Chaque membre peut modifier ce qui suit, même hors ligne :

- **General** : le titre, l'icône, la devise et la description ; **Save** les applique pour tous les membres. La devise est verrouillée dès que le groupe a une dépense. Elle le reste quand toutes les dépenses ont été supprimées : le serveur refuse alors le changement, et le groupe garde sa devise.
- **Categories** : chacune indique son nombre de dépenses. Le champ sous la liste en ajoute une, avec son icône. Le crayon à côté d'une catégorie change son nom et son icône ; la corbeille la supprime, après confirmation, et ses dépenses restent sans catégorie : la confirmation dit combien. Deux catégories ne peuvent pas porter le même nom, quelle que soit la casse, et un groupe en a au plus 1000.

**Actions** contient ce qui demande une connexion ; hors ligne, ses boutons sont inutilisables :

- **Archive** déplace le groupe dans les groupes archivés de votre vue d'ensemble, pour vous seulement ; **Restore** l'en ressort.
- **Transfer** fait d'un autre membre le propriétaire du groupe ; vous en restez membre. Seul le propriétaire peut le faire.
- **Leave** vous retire l'accès au groupe : votre participant, si vous en avez un, reste, sans compte. Les changements faits hors ligne sont d'abord envoyés. Le propriétaire transfère la propriété avant de partir, sauf s'il est le dernier membre.
- **Delete** supprime définitivement le groupe pour tous les membres. Seul le propriétaire peut le faire, en tapant le titre du groupe.

## Inviter dans le groupe

**Invite**, dans l'en-tête du groupe, ou sur un téléphone sous la liste des participants, montre à chaque membre son lien d'invitation et son QR code. Chacun peut être copié, ou partagé là où l'appareil propose le partage. Qui ouvre le lien peut [rejoindre le groupe](#rejoindre-un-groupe).

Le propriétaire peut choisir **Regenerate the link**, en ligne : l'ancien lien et son QR code cessent de fonctionner.

## Gérer son compte

**Settings**, dans le menu de votre compte, contient ce qui vous appartient plutôt qu'à un groupe, en quatre onglets. Ses changements demandent une connexion, sauf le thème, qui reste sur cet appareil.

- **Profile** : votre photo, une image JPEG, PNG ou WebP d'au plus 5 Mio, que les membres de vos groupes peuvent voir ; sans photo, vos initiales vous représentent. Appuyez sur vos initiales pour ajouter une photo, ou sur l'un des deux boutons ronds d'une photo pour la changer ou la retirer. Une photo choisie peut être déplacée, agrandie et pivotée avant **Apply**. **Display name** est le nom de votre compte ; vos participants gardent le nom qu'ils ont dans chaque groupe. **Save** applique la photo et le nom ; **Cancel** rétablit ceux qui sont enregistrés.
- **Preferences** : la langue et le thème. Le thème est celui de cet appareil ; la langue est aussi celle des e-mails que le serveur vous envoie. Le menu de votre compte ne change les deux que sur cet appareil ; **Preferences** signale alors que votre compte utilise une autre langue, et propose d'utiliser celle de l'appareil.
- **Account** : votre mot de passe et la suppression de votre compte. **Change**, à côté de **Password**, demande le mot de passe actuel, puis deux fois le nouveau. Tous les autres appareils sont déconnectés.
- **About** : l'adresse et la version du serveur, ce qu'il propose (inscription, e-mails, notifications push) et ses limites, la licence, le code source et la documentation.

**Delete**, à côté de **Delete my account**, demande une confirmation, puis déconnecte tous les appareils. Le compte est supprimé 30 jours plus tard : se connecter avant annule la suppression, et rien d'autre ne le fait. Vos participants et vos dépenses restent dans leurs groupes, sans compte. Si vous étiez propriétaire d'un groupe, son plus ancien autre membre en devient le propriétaire.

**Sign out**, dans le menu de votre compte, retire de cet appareil la copie de vos groupes. Si le serveur n'a pas reçu toutes vos modifications, une confirmation dit combien seraient perdues : choisissez **Cancel** et reconnectez-vous au serveur pour les envoyer.

## Rejoindre un groupe

Ouvrez le lien d'invitation, ou scannez son QR code. Déjà dans l'application, par exemple dans l'application installée, qui n'a pas de barre d'adresse, choisissez **Join a group** dans la barre latérale ou dans la vue d'ensemble, puis collez le lien : **Continue** ouvre la même page que le lien. Un texte qui n'est pas un lien d'invitation de votre serveur est refusé, avec la raison ; le lien d'un autre serveur s'ouvre dans un navigateur. Sans session, connectez-vous ou inscrivez-vous d'abord : l'invitation s'ouvre juste après. Sur un serveur où l'inscription se fait sur invitation, le lien tient lieu de code d'invitation. Si le serveur vous demande de confirmer votre adresse e-mail, faites-le, puis connectez-vous depuis la page où vous vous êtes inscrit, ou ouvrez de nouveau le lien.

Dites ensuite qui vous êtes : l'un des participants sans compte, **Someone else** pour ajouter un participant à votre nom, ou **No one** pour gérer le groupe sans partager ses dépenses. **Join** ouvre le groupe. Si une autre personne a pris le même participant entre-temps, choisissez de nouveau. Un membre qui ouvre le lien arrive directement dans le groupe.

Un lien qui ne fonctionne plus a été remplacé par le propriétaire du groupe : demandez le lien actuel à un membre.
