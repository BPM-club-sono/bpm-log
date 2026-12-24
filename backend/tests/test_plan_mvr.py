"""Rapprochement avec le Parc et comparaison de deux exports, sans base."""

from dataclasses import dataclass, replace

import pytest

from app.models.enums import GenreObjetPlan as G
from app.services.plan_mvr import Rapprocheur, cle_pont_plan, cles_pont_parc, comparer


@pytest.mark.parametrize(
    ("nom", "cle"),
    [
        ("M29S-L100", ("m29s", "l100")),
        ("H30D-C003", ("h30d", "c003")),
        ("H30D-200", ("h30d", "l200")),
        ("Embase", None),
    ],
)
def test_cle_d_un_pont_du_plan(nom, cle):
    assert cle_pont_plan(nom) == cle


@pytest.mark.parametrize(
    ("nom", "cles"),
    [
        ("H30D-L200", {("h30d", "l200")}),
        ("H30V-L050 noire", {("h30v", "l050")}),
        ("H30V-C007 (2D)", {("h30v", "c007")}),
        ("M29S Longueur 1 m noire Sixty82", {("m29s", "l100")}),
        ("M29S Longueur 0,71 m noire Sixty82", {("m29s", "l071")}),
        ("M29S Angle 2D à 90° C203 noir Sixty82", {("m29s", "c203")}),
        ("M29S Angle 3D Té horizontal à 90° C317 noir Sixty82", {("m29s", "c317")}),
        ("TPM29S ou M29S Longueur 2 m alu Sixty82", {("tpm29s", "l200"), ("m29s", "l200")}),
        ("TPM29T ou M29T Longueur 1,00 m noire", {("tpm29t", "l100"), ("m29t", "l100")}),
        ("M29S Cercle ø 2,00 m en 4 morceaux noir", set()),
        ("TPM29T Embase acier 053 kg rectangulaire 1,00 × 0,35 m noire", set()),
        ("Tube manchonné ø 50 alu 2 m", set()),
        ("MH-100", set()),
    ],
)
def test_cles_d_un_modele_du_parc(nom, cles):
    assert cles_pont_parc(nom) == cles


@dataclass
class M:
    id: int
    nom: str
    marque: str | None = None


PARC = [
    M(1, "H30D-L200"),
    M(2, "H30V-L050 noire"),
    M(3, "H30V-L050"),
    M(4, "M29S Longueur 1 m noire Sixty82", "Sixty82"),
    M(5, "Dalle écran (50cm*50cm)"),
    M(6, "pratos"),
    M(7, "Atomic 3000", "Martin"),
    M(8, "Haut-parleur"),
    M(9, "pied praticable 1m"),
]


@pytest.mark.parametrize(
    ("genre", "nom", "attendu"),
    [
        (G.PONT, "H30D-200", 1),
        (G.PONT, "M29S-L100", 4),
        (G.PONT, "M29S-C416", None),
        (G.ECRAN, "Mur LED", 5),
        (G.PRATICABLE, "Praticable", 6),
        (G.PROJECTEUR, "Martin Atomic 3000", 7),
        (G.PROJECTEUR, "Martin Atomic 3000 DMX", None),  # proche, mais pas sûr
        (G.SON, "Haut-parleur", None),
    ],
)
def test_rapprocher(genre, nom, attendu):
    assert Rapprocheur(PARC, {}).trouver(genre, nom) == attendu


def test_a_egalite_le_plus_grand_stock_bpm():
    parc = [*PARC, M(10, "M29S Longueur 1 m alu")]

    def trouver(nom, stock):
        return Rapprocheur(parc, stock).trouver(G.PONT, nom)

    assert trouver("H30V-L050", {2: (6, 6), 3: (2, 2)}) == 3  # le nom exact d'abord
    assert trouver("M29S-L100", {4: (0, 9), 10: (1, 1)}) == 10
    assert trouver("M29S-L100", {4: (2, 2), 10: (1, 9)}) == 4
    assert trouver("M29S-L100", {4: (0, 6), 10: (0, 2)}) == 4  # tout est loué


@dataclass
class Obj:
    uuid: str
    nom: str
    x: float = 0
    y: float = 0
    z: float = 0
    genre: G = G.PONT


def _ecarts(avant, apres):
    return [(e.nom, e.ajoutes, e.retires, e.deplaces) for e in comparer(avant, apres)]


def test_comparer_identique():
    plan = [Obj("a", "L100"), Obj("b", "L100", 500)]
    assert _ecarts(plan, plan) == []
    assert _ecarts(plan, [replace(o, x=o.x + 1) for o in plan]) == []  # arrondi d'export


def test_comparer_ajout_retrait_deplacement():
    avant = [Obj("a", "L100"), Obj("b", "L200"), Obj("c", "L050", 100)]
    apres = [Obj("a", "L100"), Obj("c", "L050", 900), Obj("d", "L100", 2000)]
    assert _ecarts(avant, apres) == [("L050", 0, 0, 1), ("L100", 1, 0, 0), ("L200", 0, 1, 0)]


def test_comparer_identifiants_refaits():
    avant = [Obj("a", "L100"), Obj("b", "L100", 500), Obj("c", "L200")]
    apres = [Obj("x", "L100", 500), Obj("y", "L100", 40), Obj("z", "L200")]
    assert _ecarts(avant, apres) == [("L100", 0, 0, 1)]


def test_comparer_piece_remplacee_sous_le_meme_identifiant():
    assert _ecarts([Obj("a", "L100")], [Obj("a", "L200")]) == [("L100", 0, 1, 0), ("L200", 1, 0, 0)]


def test_comparer_tait_le_decor():
    assert _ecarts([], [Obj("a", "Géométrie", genre=G.DECOR)]) == []
