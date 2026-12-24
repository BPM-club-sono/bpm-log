"""Répartition BPM / loueur d'un plan, sans base."""

from app.services.repartition import Besoin, Stock, repartir


def _parts(besoins, stocks):
    return [(p.bpm, p.bpm_max, p.a_louer) for p in repartir(besoins, stocks)]


def test_bpm_d_abord_plafonne_au_besoin():
    (p,) = repartir([Besoin(1, 4)], {1: Stock(dans_presta=1, libres=9)})
    assert (p.bpm, p.deja, p.a_ajouter, p.a_louer, p.en_trop) == (4, 1, 3, 0, 0)


def test_le_reste_va_au_loueur():
    assert _parts([Besoin(1, 4)], {1: Stock(libres=2)}) == [(2, 2, 2)]
    assert _parts([Besoin(None, 4)], {}) == [(0, 0, 4)]


def test_le_choix_a_la_main_ne_depasse_pas_ce_que_bpm_fournit():
    assert _parts([Besoin(1, 4, choix=1)], {1: Stock(libres=3)}) == [(1, 3, 3)]
    assert _parts([Besoin(1, 4, choix=4)], {1: Stock(libres=2)}) == [(2, 2, 2)]
    assert _parts([Besoin(1, 4, choix=0)], {1: Stock(libres=2)}) == [(0, 2, 4)]


def test_ce_qui_est_deja_loue_n_est_plus_a_demander():
    (p,) = repartir([Besoin(1, 4)], {1: Stock(libres=1, louees=2)})
    assert (p.loue, p.bpm, p.bpm_max, p.a_louer) == (2, 1, 1, 1)


def test_deux_types_sur_un_modele_le_choix_passe_avant_le_calcul():
    stock = {1: Stock(libres=3)}
    assert _parts([Besoin(1, 2), Besoin(1, 2)], stock) == [(2, 2, 0), (1, 2, 1)]
    assert _parts([Besoin(1, 2), Besoin(1, 2, choix=2)], stock) == [(1, 1, 1), (2, 2, 0)]


def test_hors_compte_ne_prend_ni_ne_demande_rien():
    a, b = repartir([Besoin(1, 2, hors_compte=True), Besoin(1, 2)], {1: Stock(libres=2)})
    assert (a.bpm, a.a_louer, b.bpm) == (0, 0, 2)


def test_en_trop_dit_une_seule_fois():
    parts = repartir([Besoin(1, 1), Besoin(1, 1, choix=0)], {1: Stock(dans_presta=3, louees=0)})
    assert [p.en_trop for p in parts] == [0, 2]
