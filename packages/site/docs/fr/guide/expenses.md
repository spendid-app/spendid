# Dépenses

## Parcourir les dépenses

Un groupe s'ouvre sur ses dépenses, le jour le plus récent en premier. Chacune affiche son titre, son montant, qui l'a payée et sa date ; selon la largeur, la liste affiche aussi pour qui elle a été payée, sa catégorie et comment elle est répartie. Votre propre participant ressort en gras, ici comme partout ailleurs dans le groupe. Les dépenses sont regroupées par jour pour les 3 derniers jours, par semaine pour cette semaine et la précédente, par mois pour les 12 derniers mois, puis par année ; celles datées d'après aujourd'hui sont sous **À venir**. L'en-tête de chaque groupe donne ce qui a été dépensé aux dates qu'il indique, remboursements exclus, et reste en haut pendant que ses dépenses défilent, jusqu'à ce que le suivant le pousse. Laissez le pointeur sur une cellule pour lire ce qu'elle coupe, ou ce que la ligne n'affiche pas : ce que doit chaque participant, ce qu'a payé chaque payeur, la description de la dépense.

## Rechercher et filtrer les dépenses

La recherche, au-dessus de la liste, cherche chaque mot saisi dans le titre, la description, les payeurs et la catégorie, sans tenir compte des accents ni des majuscules. La touche **/** y place le curseur. **Filtres** ouvre un panneau avec :

- **Catégorie** : une ou plusieurs catégories, les dépenses sans catégorie ou les remboursements.
- **Participant** : les dépenses que l'un des participants choisis a payées ou partage.
- **Période** : ce mois-ci, le mois dernier, cette année, ou les dates de votre choix. L'une des deux dates peut rester vide.

Chaque option donne le nombre de dépenses qu'elle afficherait, sauf **Choisir les dates**, qui n'a pas encore de dates quand vous la choisissez. Le nombre sur le bouton compte les filtres actifs, et chacun s'affiche sous la recherche, où un clic le retire. La barre reste en haut pendant que la liste défile. L'en-tête d'un groupe de dépenses n'additionne alors que les dépenses affichées en dessous ; les soldes ne changent jamais avec les filtres.

La recherche et les filtres fonctionnent hors ligne, sur tout le groupe. Ils restent dans l'adresse de la page : ils sont donc toujours là après avoir ouvert une dépense, être passé à une autre section du groupe ou avoir rechargé la page ; rouvrir le groupe depuis la vue d'ensemble ou la barre latérale affiche toutes les dépenses. Si vous enregistrez une dépense qu'ils masquent, un message le dit et propose de toutes les afficher.

## Trier les dépenses

Dans le tableau, choisissez l'en-tête du titre, du montant, des payeurs, de la catégorie ou de la date pour trier selon cette colonne. Un deuxième clic inverse l'ordre, et un troisième remet le jour le plus récent en premier. Les en-têtes ne s'affichent que lorsque la date ordonne la liste. L'ordre reste dans l'adresse, comme les filtres. Sur un téléphone, la liste commence toujours par le jour le plus récent.

## Ouvrir, modifier, dupliquer ou supprimer une dépense

Choisissez une dépense pour ouvrir, dans une fenêtre au-dessus de la liste, sa description, ce que chaque participant a payé et doit, qui l'a ajoutée et qui l'a modifiée en dernier. **Modifier** et **Dupliquer** ouvrent le formulaire ci-dessous. **Supprimer** demande une confirmation, puis supprime la dépense pour tous les membres : c'est définitif.

Sur un grand écran, le bout d'une ligne propose de modifier, dupliquer ou supprimer la dépense : un bouton pour chaque action quand la liste est assez large, et un menu **⋯** sinon. Un clic droit ou un appui long sur une ligne, ou sur une tuile de téléphone, ouvre le même menu.

Au clavier, `↓` et `↑` passent d'une dépense à l'autre, et `↓` dans la recherche va à la première dépense trouvée. Sur la dépense qui a le focus, `Entrée` l'ouvre, `E` la modifie, `D` la duplique et `Suppr` la supprime, après la même confirmation. Ces touches ne font rien à une dépense sortie de l'écran : les flèches repartent alors de celles qui sont affichées.

## Ajouter ou modifier une dépense

**Ajouter une dépense**, dans l'en-tête du groupe, ouvre le formulaire dans une fenêtre au-dessus de la page, et la flèche à côté propose **Ajouter un remboursement**. Sur un téléphone, le bouton flottant **+** propose les deux ; **Modifier** et **Dupliquer** l'ouvrent rempli avec une dépense, un duplicata étant daté du jour.

- Un remboursement va d'un participant (**De**) à un autre (**À**), sans catégorie ni répartition.
- **Titre**, **Montant** et **Date** : le montant se tape comme l'écrit votre langue (`42.10` en anglais, `42,10` en français), sans plus de décimales que la devise n'en a. En anglais, la virgule convient aussi (`42,10`), mais `1,234` vaut mille deux cent trente-quatre. La date est celle du jour par défaut.
- **Catégorie** et **Description** : facultatives.
- **Payé par** : vous par défaut ; si vous n'êtes aucun des participants, choisissez qui a payé. **Plusieurs**, à côté du libellé, permet de cocher qui a payé et de donner à chacun son montant, dont la somme doit faire le total.
- **Payé pour** : cochez les participants concernés, puis choisissez la répartition, à côté du libellé : **Égale** (à parts égales), **Parts** (un nombre entier pour chacun, par exemple 2 pour un couple), **Montants** (dont la somme fait le total) ou **Pourcentages** (dont la somme fait 100 %). La part de chaque participant s'affiche pendant la saisie, calculée comme le fera le serveur, de même que ce qui reste à répartir ou de combien les montants dépassent.

Les participants archivés ne sont pas proposés pour une nouvelle dépense ; une dépense que vous modifiez garde ceux qu'elle nomme déjà.

## Enregistrer, même hors ligne

**Créer**, ou **Enregistrer** pour une dépense modifiée, met la dépense dans la liste tout de suite, même hors ligne. Tant que le serveur est injoignable, un message indique que la dépense est enregistrée sur cet appareil ; elle part au retour du réseau, quand vous revenez à la fenêtre ou à la prochaine ouverture de spendid, quelle que soit la page ouverte. Si quelqu'un d'autre a modifié la dépense entre-temps, ou si le groupe n'est plus disponible, un message indique que votre modification n'a pas été appliquée. Fermer la fenêtre ou la page avant, ou **Annuler**, abandonne ce que vous avez saisi.
