# Navigation de BPM Log

Comment l'app est rangée, pourquoi, et comment ça a été vérifié (décembre 2026).

## Le plan

| Onglet | On y trouve |
| --- | --- |
| **Accueil** | Prestations du moment et leur pointage, À traiter (pannes, stock bas), santé du parc, activité, Mon compte |
| **Prestations** | En cours et à venir, terminées, nouvelle prestation |
| **Scanner** | Lire un code, ou pointer une prestation |
| **Parc** | Liste, recherche, filtres, ajout ; et derrière **Gérer** : Étiquettes, Rangement, Lieux, Modèles, Catégories et champs, Connecteurs, Fournisseurs |
| **Pannes** | Déclarer, ouvertes, sans responsable, par avancement |

Les URL n'ont pas changé ; `/gestion`, `/prestations/nouvelle`, `/prestations/:id/ajouter`, `/prestations/:id/modifier`, `/prestations/:id/plan` et `/fournisseurs/:id/catalogue` sont nouvelles. `shared/onglets.ts` dit à quel onglet appartient chaque écran.

`/prestations/:id/plan` (plan Vectorworks) est réservé aux ordinateurs (1024 px et plus) : sur téléphone, la prestation n'y mène pas, et l'adresse dit de l'ouvrir sur un ordinateur.

## Les règles suivies

- **Trois à cinq destinations** en bas, toujours visibles, avec un libellé ([Android](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns), [Apple](https://developer.apple.com/design/human-interface-guidelines/tab-bars)).
- **Une maison par fonction**, dans le domaine qu'elle concerne. Mon compte ne contient que ce qui est personnel.
- **Le même mot partout** : le raccourci, l'onglet et le titre portent le même nom.
- **Trois niveaux au plus**, et chaque écran profond nomme son parent dans le lien de retour.
- **Le fréquent à l'écran, le rare derrière une porte nommée** : la liste du matériel monte le plus haut possible, ce qui sert une fois par mois est dans Gérer.
- **On filtre par ce qu'est l'objet** (Lights, Son, Structure › Prolyte…), jamais par la façon dont on le compte. Tout tient dans un menu ouvert par l'icône à droite de la recherche : choisir une catégorie y fait apparaître ses sous-catégories, l'état se cumule, et le bouton du bas dit combien de fiches restent. Sur la page, seuls les filtres actifs s'affichent, et se retirent d'un toucher.
- **Un écran par tâche** : une prestation s'ouvre sur ses étapes, et chaque étape a son écran. Rien n'est verrouillé, seule la prochaine est signalée.
- **Une pile par modèle, partout** : Parc, contenu d'un flight, Rangement et prestations montrent les unités d'un modèle sur une ligne avec leur nombre, qui se déplie. Sur l'inventaire réel, le Parc passe d'environ 1140 lignes à 240. Chercher une unité précise la montre directement. Une pile dépliée l'est encore au retour d'une fiche.
- **L'exception ressort** : « Fonctionnel » n'a pas de badge dans les listes.

Scanner est un écart assumé à la règle d'Apple « la barre sert à naviguer, pas à agir » : c'est un écran à part entière, et le geste le plus fréquent sur le terrain.

## Ce qui a changé de place

| Fonction | Avant | Maintenant |
| --- | --- | --- |
| Prestations | Accueil | Onglet |
| Pannes, déclarer une panne | Accueil si une panne est ouverte ; scan ou fiche | Onglet, bouton en tête |
| Fournisseurs | Profil | Parc, Gérer |
| Emplacements | Profil | Parc, Gérer (et depuis Rangement), « Gérer les lieux » |
| Référentiel | Parc | Parc, Gérer, « Catégories et champs » et « Connecteurs » |
| Profil | Onglet | Accueil, « Mon compte » |
| Pointage | Prestation, puis onglet | Aussi depuis Accueil et Scanner |

## Premier test : les cinq onglets

Test d'arborescence simulé : des modèles Claude Haiku, sans connaître la structure ni les réponses, ont cherché 24 fonctions décrites par une situation (« Un spot ne s'allume plus, préviens l'équipe »). Ils ne voyaient que les libellés, écran par écran. Six testeurs par variante, 42 au total. **Trajet direct** : trouvé sans revenir en arrière.

| Variante | Tour 1, réussite | Tour 1, direct | Tour 2, réussite | Tour 2, direct |
| --- | --- | --- | --- | --- |
| V0, ancienne navigation | 64 % | 39 % | 70 % | 54 % |
| V1, par objet | 88 % | 77 % | 85 % | 81 % |
| V2, par moment du travail | 85 % | 71 % | | |
| V3, par fréquence | 92 % | 64 % | | |
| **V4, retenue** (V1 corrigée) | | | **93 %** | **81 %** |

Les deux tours utilisent des consignes différentes.

Ce que le premier tour a appris, et qui fait V4 : on cherche les fournisseurs dans Prestations ; on ouvre Scanner pour charger le camion ; « Gérer les emplacements » se confondait avec le contenu du rangement.

Deux corrections viennent du second tour et **n'ont pas été retestées** : le bandeau dit « actions refusées » au lieu de « non synchronisées », et Parc affiche la part du matériel en état.

## Second test : où ranger ce qui sert rarement

V4 posait quatre tuiles en haut du Parc (Rangement, Modèles, Étiquettes, Fiches techniques) et Fournisseurs dans Prestations. Trouvable, mais le premier matériel n'apparaissait qu'à 356 px de haut, pour des écrans rarement ouverts : le premier test mesurait si on trouve, pas la place prise. Quatre autres placements ont été dessinés, puis testés avec des tâches nouvelles, quatre testeurs Haiku par version. Les chiffres portent sur les huit tâches de placement (32 essais par version).

| Version | Trouvé | Trajet direct |
| --- | --- | --- |
| V4, tuiles en haut du Parc | 26 sur 32 | 21 |
| **P1, page « Gérer » ouverte depuis le Parc, retenue** | **30 sur 32** | **25** |
| P2, vues à la place du titre (Matériel, Rangement, Modèles…) | 30 sur 32 | 25 |
| P3, chaque fonction dans son moment (Scanner, Ajouter, Prestation) | 18 sur 32 | 2 |
| P4, page « Le club » à côté de Mon compte | 19 sur 32 | 0 |

- **P1 et P2 sont à égalité au test.** P1 est retenue parce que, sur un écran de 390 px, P2 coupe « Étiquettes » et cache « Fournisseurs », ce que le test en texte ne montre pas.
- **P3 et P4 échouent pour la même raison** : tout ce qui touche au matériel se cherche d'abord dans Parc.
- Fournisseurs se trouve mieux dans Gérer (8 sur 8) que dans Prestations (5 sur 8).
- **Filtres** : les cinq tâches du type « montre seulement les ponts Prolyte » échouaient toutes avec Standard, Vrac, Consommables : 0 sur 20, contre 15 sur 20 avec les catégories (P1).
- Après le test, l'affichage des filtres a changé et **n'a pas été retesté** : toutes les catégories sont visibles sur deux lignes, puis une seule ligne une fois le choix fait. Premier matériel à 248 px, 204 px avec un filtre.
- Ensuite, les catégories sont passées dans le menu des filtres, **sans nouveau test** : premier matériel à 144 px, contre un toucher de plus pour filtrer.
- Reste à traiter : pour enregistrer un matériel neuf, 17 testeurs sur 20 ouvrent d'abord Scanner, où rien ne le propose.

## Troisième test : l'intérieur d'une prestation

Le détail mélangeait totaux, recherche, résultats et liste, avec quatre onglets au même rang. Trois structures ont été codées dans la vraie app, sur les mêmes lignes et les mêmes données, puis comparées à l'écran d'origine. Cinq testeurs Haiku par version, onze tâches décrites par une situation (« Le camion part, la caisse avec les micros vient d'y monter »), ordre différent d'un testeur à l'autre. Ils pilotaient l'app elle-même, ne voyaient que l'écran affiché, et ignoraient quelle version ils avaient. Seule la première action enregistrée comptait.

| Version | 11 tâches | 8 tâches faisables partout | dont trajet direct | Gestes |
| --- | --- | --- | --- | --- |
| V0, écran d'origine | 34 sur 54 | 34 sur 39 | 33 | 1,9 |
| A, trois onglets Matériel, Sortie, Retour | 46 sur 55 | 31 sur 40 | 29 | 2,2 |
| **B, une page d'étapes, un écran par tâche, retenue** | **54 sur 55** | **39 sur 40** | **37** | 2,1 |
| C, une liste à trois colonnes Prévu, Sorti, Rentré | 51 sur 55 | 36 sur 40 | 29 | 2,7 |

« Gestes » : moyenne des tâches réussies. V0 compte 54 essais, un testeur n'a pas fini une tâche.

- **Trois tâches étaient impossibles avant** : changer une quantité prévue, corriger les dates, supprimer une prestation. L'API savait le faire, aucun écran ne le proposait. D'où la colonne des huit autres tâches, seule comparaison à armes égales avec V0.
- **Clore avec un objet volé** départage le plus : 5 sur 5 avec B, 2 ou 3 sur 5 ailleurs. Quand « Clôturer » n'est pas visible d'emblée, on ouvre la fiche de l'objet et on y écrit « volé ».
- **« Une location vient d'arriver »** reste le point faible : 4 sur 5 avec B, 1 à 3 ailleurs. On la cherche dans Retour.
- Corrigé ensuite, **pas retesté** : l'étape de sortie annonce « 3 locations à recevoir », et la quantité d'un lot est un vrai champ de saisie (les testeurs ne voyaient pas que « 12 » se modifiait).
- Pour « 20 câbles au lieu de 12 », un premier appui sur + suffisait à réussir : le test dit qu'on trouve où agir, pas qu'on va au bout.

### Après usage : regarder autant qu'ajouter

La version testée séparait la liste et l'ajout. À l'usage, on venait surtout voir ce qu'il y a, et rien ne permettait d'y chercher : on ne découvrait qu'un matériel était déjà là qu'en touchant « Ajouter ». Les tâches du test disaient toutes d'ajouter ou de retirer, aucune de vérifier : il ne pouvait pas le montrer. Changé, **pas retesté** :

- **Une recherche, deux réponses** : « Dans la prestation », puis « À ajouter depuis le parc ». On dose sur les deux, et ce qu'on ajoute garde sa place jusqu'à la recherche suivante.
- **La liste est rangée par catégorie**, avec le nombre d'objets ; un flight va avec le gros de son contenu.
- **Filtre et « + » placés comme au Parc.** Le « + » ouvre tout le parc à parcourir ; une coche marque ce qui est déjà pris.
- **Le même menu de filtres qu'au Parc**, avec les questions de l'écran. Sur la liste : HS, pas encore sorti, dehors. À l'ajout : disponible, pas encore prévu, déjà prévu. Partout : la catégorie et le fournisseur. Tout se cumule, et une option qui ne trierait rien n'est pas proposée.
- **BPM d'office au Parc et à l'ajout** : près de la moitié des fiches sont louées. Pas de fournisseur veut dire BPM. Une recherche dit combien de résultats sont chez un autre fournisseur. La liste d'une prestation, elle, montre toujours tout ce qui est prévu.
- Un filtre actif se lit et se retire sur la page. La liste dit aussi combien d'objets il masque.
- À l'ajout, « disponible » se juge quand on filtre ou qu'on cherche : la ligne qu'on vient d'ajouter ne disparaît pas sous le doigt.

### Limites

- Un modèle n'est pas un technicien pressé dans un local sombre. Ce test départage des structures, il ne remplace pas cinq personnes du club avec l'app en main.
- Quatre à six testeurs par variante : un écart de quelques points ne veut rien dire. L’écart avec l’ancienne navigation est net. Celui entre V1 et V4 l’est moins : V4 réussit plus souvent, sans être plus directe.
- V1 à V4 ont aussi de meilleurs libellés que V0 : le gain mêle structure et vocabulaire.
- L'ancienne navigation est pénalisée sur deux points : la santé du parc n’existait que dans la vue Maintenance, et le bouton « Activer » des notifications a dérouté les testeurs à qui on demandait de les couper.
