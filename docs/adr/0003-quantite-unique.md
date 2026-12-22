# 0003 — Un seul type de matériel, avec un comptage facultatif

- **Statut** : Accepté
- **Date** : 2026-12-23
- **Remplace** : les spécialisations « vrac » et « consommable » du plan initial, et le verrou d'inventaire

## Contexte

Trois types coexistaient. Sur le terrain, « vrac » ne servait qu'aux flights de
câbles et « consommable » qu'au barnier. Les deux répondent à la même question,
« combien il y en a ? », mais avaient chacun leurs tables, leurs routes, leur
écran et leur évènement de synchro. Il fallait aussi choisir un type avant de
pouvoir créer une fiche.

## Décision

Tout est du matériel ordinaire : une fiche, un objet. Une case **« Compter la
quantité »** en fait une fiche pour plusieurs objets.

| Point | Choix |
|---|---|
| Réglages | nombre attendu, seuil d'alerte, unité : tous facultatifs (`equipments_quantite`) |
| Quantité actuelle | somme de mouvements signés jamais modifiés, départ compris (`mouvements_quantite`) |
| Synchro | un évènement, `quantite_delta` ; `vrac_delta` et `conso_delta` restent acceptés |
| Exclusions | une fiche comptée n'a pas de modèle et n'est pas un flight |
| Verrou d'inventaire | supprimé |

## Raisons

- L'ancien stock des consommables était une valeur bornée à zéro. Deux saisies
  hors ligne arrivées dans un ordre ou dans l'autre donnaient deux résultats.
  Une somme ne dépend pas de l'ordre.
- Le verrou se prenait en ligne : on ne pouvait pas compter un flight de câbles
  sans réseau, là où on en a besoin. Il protégeait d'un écrasement que les
  mouvements additifs rendent impossible.

## Conséquences

- La quantité peut passer sous zéro si deux personnes retirent les mêmes objets
  hors ligne. On l'affiche : c'est un écart à vérifier, pas à masquer.
- Sans verrou, deux personnes qui recomptent **le même flight** en même temps
  corrigent deux fois le même manque. L'historique le montre.
- Changer le nombre attendu ne change plus la quantité actuelle.
- Arrêter de compter efface l'historique du comptage. Refusé si le matériel est
  alloué en plusieurs exemplaires à une prestation.
- La migration `0018` reprend toutes les quantités et l'historique du vrac. Le
  retour arrière garde les quantités, mais perd ce que l'ancien schéma ne savait
  pas dire : l'historique des consommables, le seuil d'un flight, une quantité
  négative (ramenée à zéro).
