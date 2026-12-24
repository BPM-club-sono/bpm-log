"""Confiance des références proposées, règle par règle, sans base."""

import pytest

from app.services import propositions
from app.services.propositions import (
    Article,
    Comparateur,
    Declinaison,
    codes_equivalents,
)


def _article(ident: int, nom: str, **kw) -> Article:
    return Article(id=ident, fournisseur_id=1, nom=nom, **kw)


def _lu(articles, nom, lies=()):
    return [
        (p.article_id, p.declinaison_id, str(p.confiance), str(p.motif))
        for p in Comparateur(articles).proposer(nom, lies)
    ]


@pytest.mark.parametrize(
    "designation",
    ["angle M29S-C204 noir", "M29S-C204", "M29S Angle 3D à 90° C204 noir"],
)
def test_meme_code_de_piece_est_sur(designation):
    assert _lu([_article(1, designation)], "M29S-C204") == [(1, None, "sur", "code")]


def test_le_code_designe_la_declinaison():
    poutre = _article(
        1,
        "Poutres M29S noires",
        declinaisons=(
            Declinaison(10, "M29S-L050", "0,50 m"),
            Declinaison(11, "M29S-L100", "1,00 m"),
        ),
    )
    assert _lu([poutre], "M29S-L050") == [(1, 10, "sur", "code")]
    assert _lu([poutre], "M29S-L300") == []


def test_m29s_et_tpm29s_sont_deux_references():
    articles = [_article(1, "angle TPM29S-C204 noir"), _article(2, "angle M29S-C204 noir")]
    assert _lu(articles, "M29S-C204") == [(2, None, "sur", "code")]
    assert _lu(articles, "TPM29S-C204") == [(1, None, "sur", "code")]


def test_noir_avant_alu():
    articles = [_article(1, "angle M29S-C204 alu"), _article(2, "angle M29S-C204 noir")]
    assert [p[0] for p in _lu(articles, "M29S-C204")] == [2, 1]


@pytest.mark.parametrize("nom", ["MAC Aura XB", "Martin MAC Aura XB", "martin mac aura xb"])
def test_nom_identique_marque_comprise_ou_non(nom):
    assert _lu([_article(1, "MAC Aura XB", marque="Martin")], nom) == [(1, None, "sur", "nom")]
    assert _lu([_article(1, "Martin MAC Aura XB", marque="Martin")], nom) == [
        (1, None, "sur", "nom")
    ]


def test_modele_retenu_deja_lie():
    articles = [_article(1, "Lyre wash du loueur"), _article(2, "ACME 12")]
    assert _lu(articles, "ACME 12", lies=[(1, None)]) == [
        (1, None, "sur", "modele"),
        (2, None, "sur", "nom"),
    ]


def test_nom_proche_est_probable():
    article = _article(1, "MAC Aura XB", marque="Martin")
    assert _lu([article], "Martin MAC Aura") == [(1, None, "probable", "proche")]
    assert _lu([article], "Martin MAC Quantum") == []


def test_un_nombre_different_disqualifie():
    article = _article(1, "Atomic 300", marque="Martin")
    assert _lu([article], "Martin Atomic 3000") == []
    assert _lu([article], "Martin Atomic") == []


def test_la_marque_seule_ne_rapproche_pas():
    assert _lu([_article(1, "Atomic", marque="Martin")], "Martin") == []


@pytest.mark.parametrize(
    "texte",
    [
        "Références équivalentes : H30V-C007, M29S-C204",
        "Infos\nRéférences équivalentes :\nH30V-C007\nM29S-C204\nPoids : 3 kg",
    ],
)
def test_code_equivalent_est_probable(texte):
    article = _article(1, "angle TPM29S-C204 noir", infos=texte)
    assert _lu([article], "M29S-C204") == [(1, None, "probable", "equivalent")]


def test_les_equivalents_s_arretent_au_premier_texte_sans_code():
    texte = "Références équivalentes :\nH30V-C007\nLivré avec goupilles\nM29S-C204"
    assert codes_equivalents(texte) == {("h30v", "c007")}


def test_le_retire_n_est_plus_propose():
    retire = _article(1, "M29S-C204", retire=True)
    fiche = _article(
        2, "Poutres M29S", declinaisons=(Declinaison(9, "M29S-L050", "0,50 m", retiree=True),)
    )
    assert _lu([retire], "M29S-C204", lies=[(1, None)]) == []
    assert _lu([fiche], "M29S-L050", lies=[(2, 9)]) == []


def test_sur_avant_probable():
    articles = [
        _article(1, "autre", infos="Références équivalentes : M29S-C204"),
        _article(2, "M29S-C204 alu"),
    ]
    assert [p[0] for p in _lu(articles, "M29S-C204")] == [2, 1]


@pytest.mark.parametrize(
    "accessoire",
    [
        "Manchon pour angle M29S C203",
        "Manchons M29S-C203",
        "Housse de transport M29S-C203",
        "Embase pour angle M29S C203",
        "Semelle M29S-C203",
        "Book Corner M29S angle C203",
        "Support d'angle M29S-C203",
        "Jeu de goupilles M29S C203",
        "Pied pour M29S-C203",
        "Lyre ronde pour M29S-C203",
    ],
)
def test_un_accessoire_qui_cite_le_code_n_est_pas_la_piece(accessoire):
    assert _lu([_article(1, accessoire)], "M29S-C203") == []
    assert _lu([_article(1, accessoire)], "M29S-C203", lies=[(1, None)]) == [
        (1, None, "sur", "modele")
    ]


def test_accessoire_de_longueur_jamais_devant_la_poutre():
    embase = _article(1, "Embase pour poutre M29S longueur 1 m")
    poutre = _article(2, "poutre M29S alu", declinaisons=(Declinaison(20, "M29S-L100", "1 m"),))
    assert _lu([embase, poutre], "M29S-L100") == [(2, 20, "sur", "code")]


def test_la_piece_livree_avec_un_accessoire_reste_sure():
    assert _lu([_article(1, "Angle M29S-C203 avec manchons")], "M29S-C203") == [
        (1, None, "sur", "code")
    ]


def test_un_accessoire_cherche_sous_son_nom_reste_sur():
    assert _lu([_article(1, "Housse M29S")], "Housse M29S") == [(1, None, "sur", "nom")]


def test_la_declinaison_passe_avant_le_nom():
    nomme = _article(1, "Poutre M29S longueur 1 m noire")
    fiche = _article(2, "Poutres M29S alu", declinaisons=(Declinaison(20, "M29S-L100", "1 m"),))
    assert [p[0] for p in _lu([nomme, fiche], "M29S-L100")] == [2, 1]


def test_un_mot_courant_ne_fait_pas_relire_tout_le_catalogue(monkeypatch):
    comparateur = Comparateur(
        _article(i, f"Projecteur led n{i}", marque="Marque") for i in range(500)
    )
    lus = []
    vrai = propositions._mots
    monkeypatch.setattr(propositions, "_mots", lambda *a: lus.append(a) or vrai(*a))
    assert [p.article_id for p in comparateur.proposer("Projecteur led n7 lyre")] == [7]
    assert len(lus) == 1
