"""Répartition des pièces d'un plan entre BPM et les loueurs. Pur, sans base.

BPM d'abord : ce qui est déjà dans la prestation puis ce qui est libre à ces dates, plafonné
au besoin. Deux types du plan peuvent viser le même modèle : un choix fait à la main est
servi avant le calcul automatique, qui prend ce qui reste.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class Besoin:
    modele_id: int | None
    prevu: int
    #: Quantité BPM choisie à la main, None pour le calcul automatique.
    choix: int | None = None
    #: Type ignoré ou indicatif : il ne prend rien et ne demande rien.
    hors_compte: bool = False


@dataclass(frozen=True)
class Stock:
    """Les unités d'un modèle vues depuis la prestation."""

    #: Unités BPM déjà dans la prestation.
    dans_presta: int = 0
    #: Unités BPM qu'on peut encore ajouter à ces dates.
    libres: int = 0
    #: Unités louées déjà dans la prestation : il n'y a plus à les demander.
    louees: int = 0


@dataclass
class Part:
    bpm: int = 0
    bpm_max: int = 0
    #: Part de `bpm` déjà dans la prestation, et part que l'ajout prendra.
    deja: int = 0
    a_ajouter: int = 0
    loue: int = 0
    a_louer: int = 0
    #: Unités de la prestation que la répartition de tout le plan ne demande pas.
    en_trop: int = 0


def repartir(besoins: Sequence[Besoin], stocks: Mapping[int, Stock]) -> list[Part]:
    parts = [Part() for _ in besoins]
    comptes = [(b, p) for b, p in zip(besoins, parts, strict=True) if not b.hors_compte]
    modeles = {b.modele_id for b, _ in comptes if b.modele_id is not None}
    louees = Counter({m: stocks.get(m, Stock()).louees for m in modeles})
    for b, p in comptes:
        p.loue = min(b.prevu, louees[b.modele_id])
        louees[b.modele_id] -= p.loue

    total = {
        m: stocks.get(m, Stock()).dans_presta + stocks.get(m, Stock()).libres for m in modeles
    }
    reste = Counter(total)
    manuel: Counter = Counter()
    # Les choix à la main d'abord (tri stable : False avant True).
    for b, p in sorted(comptes, key=lambda bp: bp[0].choix is None):
        besoin = b.prevu - p.loue
        voulu = besoin if b.choix is None else min(b.choix, besoin)
        p.bpm = min(voulu, reste[b.modele_id])
        reste[b.modele_id] -= p.bpm
        if b.choix is not None:
            manuel[b.modele_id] += p.bpm

    dans_presta = Counter({m: stocks.get(m, Stock()).dans_presta for m in modeles})
    derniere: dict[int, Part] = {}
    for b, p in comptes:
        besoin = b.prevu - p.loue
        # Le plafond ignore le calcul automatique des autres lignes : il cède la place.
        autres = manuel[b.modele_id] - (p.bpm if b.choix is not None else 0)
        p.bpm_max = min(besoin, total.get(b.modele_id, 0) - autres)
        p.deja = min(p.bpm, dans_presta[b.modele_id])
        dans_presta[b.modele_id] -= p.deja
        p.a_ajouter = p.bpm - p.deja
        p.a_louer = besoin - p.bpm
        if b.modele_id is not None:
            derniere[b.modele_id] = p
    # Ce que toutes les lignes du modèle n'ont pas consommé est en trop, dit une seule fois.
    for modele_id, p in derniere.items():
        p.en_trop = dans_presta[modele_id] + louees[modele_id]
    return parts
