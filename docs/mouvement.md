# Mouvement dans BPM Log

BPM bouge comme un bon fader : l'effet est sous le doigt tout de suite, la course est courte, ça s'arrête net, sans rebond. Un mouvement répond à une de ces trois questions, sinon il n'a rien à faire là : *mon geste est pris ?*, *d'où ça vient ?*, *c'est parti ?*

## Jetons (`src/theme.css`)

| Jeton | Valeur | Pour |
| --- | --- | --- |
| `--d-appui` | 100 ms | répondre au doigt |
| `--d-court` | 160 ms | fondus, couleurs, toutes les sorties |
| `--d-moyen` | 240 ms | ce qui traverse l'écran : page, feuille, pastille |
| `--courbe` | `cubic-bezier(0.2, 0, 0, 1)` | tout déplacement ; un fondu est linéaire |
| `--pas`, `--monte`, `--appui`, `--coche` | 24 px, 100 %, 0,97, 0,6 | distances et échelles, neutralisées en mouvement réduit |

## Ce qui bouge

| Où | Ce qu'on voit | Code |
| --- | --- | --- |
| Changement d'écran | glisse de 24 px : vers l'avant en entrant, à l'envers au retour ; fondu seul entre onglets | `AppLayout` |
| Barre d'onglets, modes d'une prestation | la pastille ou le trait glisse vers le choix | `.glisse` |
| Boutons | rétrécissent à 0,97 sous le doigt | `.appui` |
| + et − | fond et icône réagissent, le bouton garde sa taille | `.touche` |
| Chiffre pointé | arrive du bas s'il monte, du haut s'il baisse | `Saut` |
| Scan en prestation | résultat sous la barre, ligne éclairée 800 ms, vibration différente si refus | `PointageView`, `LigneAlloc` |
| Caméra | le cadre s'allume à la lecture | `QrScanner` |
| Chargement | silhouette de la liste, seulement après 150 ms | `Squelette` |
| Liste rechargée | reste affichée, estompée | `.rafraichit` |
| Bouton qui attend | un rond tourne, le bouton garde sa taille | `Button` |
| Toast, feuille | entrent d'en bas, repartent plus vite | `.toast`, `Feuille` |
| Réseau | bandeau au-dessus des onglets ; « 3 actions envoyées. » au retour | `OfflineIndicator` |
| Jauges de l'accueil | avancent depuis le dernier remplissage vu | `Jauge` |
| Tout est pointé, panne enregistrée | une coche se pose, vibration longue | `.coche` |

## Règles

- **Seulement `transform` et `opacity`** (une couleur à la rigueur). Exception : le pliage de `Repliable`. Son chevron tourne (`.tourne`), sauf en mouvement réduit.
- **Ne jamais faire attendre** : tout reste touchable pendant le mouvement.
- **Ne jamais déplacer un bouton qu'on est en train d'utiliser.** Un e2e le vérifie pendant la synchro.
- **Plus c'est fréquent, plus c'est discret.** Les + et − servent des centaines de fois par soirée.
- **Rien au chargement ni au retour du cache** si la valeur n'a pas changé.
- **Mouvement réduit** : plus aucun déplacement, les fondus restent. `animer()` s'en occupe côté JS.
- **Sorties** par minuterie (`usePresence`), pas par `transitionend`, qui peut ne jamais venir.

## Ce qu'on n'anime pas

Les lignes de liste en cascade, le contenu des modes de pointage, une vibration à chaque + ou −, les compteurs qui défilent.

`viewTransition` de react-router a été essayé puis écarté : processeur ralenti six fois, l'écran suivant ne répond au doigt qu'après 292 à 470 ms, contre 16 à 98 ms ainsi.

## Sources

[Apple, Motion](https://developer.apple.com/design/human-interface-guidelines/motion), [Material, motifs de transition](https://developer.android.com/codelabs/material-motion-android), [Emil Kowalski, animations d'interface](https://emilkowal.ski/ui/7-practical-animation-tips), [web.dev, performance](https://web.dev/articles/animations-guide).

## Pas vérifié

Un vrai téléphone, Safari et Firefox. Les vibrations n'existent que sur Android.
