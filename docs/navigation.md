# Navigation de BPM Log

Comment l'app est rangée, pourquoi, et comment ça a été vérifié (décembre 2026).

## Le plan

| Onglet | On y trouve |
| --- | --- |
| **Accueil** | Prestations du moment et leur pointage, À traiter (pannes, stock bas), santé du parc, activité, Mon compte |
| **Prestations** | En cours et à venir, terminées, nouvelle prestation, fournisseurs |
| **Scanner** | Lire un code, ou pointer une prestation |
| **Parc** | Liste et recherche, ajout, Rangement (et ses lieux), Modèles, Étiquettes, Fiches techniques, Archives |
| **Pannes** | Déclarer, ouvertes, sans responsable, par avancement |

Les URL n'ont pas changé. `shared/onglets.ts` dit à quel onglet appartient chaque écran.

## Les règles suivies

- **Trois à cinq destinations** en bas, toujours visibles, avec un libellé ([Android](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns), [Apple](https://developer.apple.com/design/human-interface-guidelines/tab-bars)).
- **Une maison par fonction**, dans le domaine qu'elle concerne. Mon compte ne contient que ce qui est personnel.
- **Le même mot partout** : le raccourci, l'onglet et le titre portent le même nom.
- **Trois niveaux au plus**, et chaque écran profond nomme son parent dans le lien de retour.
- **L'exception ressort** : « Fonctionnel » n'a pas de badge dans les listes.

Scanner est un écart assumé à la règle d'Apple « la barre sert à naviguer, pas à agir » : c'est un écran à part entière, et le geste le plus fréquent sur le terrain.

## Ce qui a changé de place

| Fonction | Avant | Maintenant |
| --- | --- | --- |
| Prestations | Accueil | Onglet |
| Pannes, déclarer une panne | Accueil si une panne est ouverte ; scan ou fiche | Onglet, bouton en tête |
| Fournisseurs | Profil | Prestations |
| Emplacements | Profil | Parc, Rangement, « Gérer les lieux » |
| Référentiel | Parc | Parc, « Fiches techniques » |
| Profil | Onglet | Accueil, « Mon compte » |
| Pointage | Prestation, puis onglet | Aussi depuis Accueil et Scanner |

## Le test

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

### Limites

- Un modèle n'est pas un technicien pressé dans un local sombre. Ce test départage des structures, il ne remplace pas cinq personnes du club avec l'app en main.
- Six testeurs par variante : un écart de quelques points ne veut rien dire. L’écart avec l’ancienne navigation est net. Celui entre V1 et V4 l’est moins : V4 réussit plus souvent, sans être plus directe.
- V1 à V4 ont aussi de meilleurs libellés que V0 : le gain mêle structure et vocabulaire.
- L'ancienne navigation est pénalisée sur deux points : la santé du parc n’existait que dans la vue Maintenance, et le bouton « Activer » des notifications a dérouté les testeurs à qui on demandait de les couper.
