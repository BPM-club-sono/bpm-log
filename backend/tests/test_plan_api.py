"""Plan MVR d'une prestation, par l'API : dépôt, associations, ajout, réimport."""

import uuid
from datetime import date
from pathlib import Path

import pytest
from conftest import make_equipment, surcharger_app
from mvr_factice import glb, mvr, objet
from sqlalchemy import func, select

from app.config import settings
from app.models import (
    AllocationPresta,
    EquipmentLocation,
    Fournisseur,
    Membre,
    Modele,
    Prestation,
)
from app.models.enums import (
    RoleMembre,
    StatutAllocation,
    StatutEquipment,
    StatutPrestation,
    TypePrestation,
)
from app.routers import plans
from app.services.plan_mvr import ecrire_fichier


async def _presta(db, **kw) -> Prestation:
    p = Prestation(nom="Soirée", type=TypePrestation.INTERNE, **kw)
    db.add(p)
    await db.flush()
    return p


async def _modele(db, nom: str, unites: int = 0, **kw) -> Modele:
    m = Modele(nom=nom)
    db.add(m)
    await db.flush()
    for i in range(unites):
        await make_equipment(db, f"{nom} {i + 1}", modele_id=m.id, **kw)
    return m


def _nom(base: str) -> str:
    """Nom qu'aucune donnée de la base de dev ne porte."""
    return f"{base} {uuid.uuid4().hex[:8]}"


def _ponts(nom: str, n: int, debut: int = 0) -> list[str]:
    return [
        objet("Truss", nom, f"{nom}-{i}", (i * 1000, 0, 0)) for i in range(debut, debut + n)
    ]


async def _deposer(api, presta, contenu: bytes, nom: str = "plan.mvr"):
    return await api.put(f"prestations/{presta.id}/plan", files={"fichier": (nom, contenu)})


async def _nb_allocs(db, presta) -> int:
    return await db.scalar(
        select(func.count())
        .select_from(AllocationPresta)
        .where(AllocationPresta.presta_id == presta.id)
    )


def _ligne(plan: dict, nom: str) -> dict:
    return next(li for li in plan["lignes"] if li["nom"] == nom)


def _compte(ligne: dict) -> tuple[int, int, int, int]:
    return ligne["prevu"], ligne["deja"] + ligne["loue"], ligne["a_ajouter"], ligne["a_louer"]


async def test_deposer_lire_ajouter_sans_doublon(api_import, db_session):
    nom = _nom("Pont")
    await _modele(db_session, nom, 3)
    p = await _presta(db_session)
    assert (await api_import.get(f"prestations/{p.id}/plan")).json() is None

    r = await _deposer(api_import, p, mvr(*_ponts(nom, 5), objet("SceneObject", "Géométrie", "G")))
    assert r.status_code == 200, r.text
    plan = r.json()
    assert (plan["nom_fichier"], plan["decor"], plan["ecarts"]) == ("plan.mvr", 1, None)
    assert _compte(_ligne(plan, nom)) == (5, 0, 3, 2)
    assert await _nb_allocs(db_session, p) == 0  # déposer ne touche pas à la prestation

    r = await api_import.post(f"prestations/{p.id}/plan/ajout")
    assert r.json()["ajoutes"] == 3
    assert _compte(_ligne(r.json()["plan"], nom)) == (5, 3, 0, 2)

    r = await api_import.post(f"prestations/{p.id}/plan/ajout")
    assert r.json()["ajoutes"] == 0
    assert await _nb_allocs(db_session, p) == 3


async def test_le_loue_n_est_jamais_ajoute_mais_compte_s_il_est_deja_la(api_import, db_session):
    nom = _nom("Pont")
    m = await _modele(db_session, nom)
    f = Fournisseur(nom=_nom("Loueur"))
    db_session.add(f)
    await db_session.flush()
    loues = [await make_equipment(db_session, f"{nom} {i}", modele_id=m.id) for i in range(2)]
    db_session.add_all(EquipmentLocation(equipment_id=e.id, fournisseur_id=f.id) for e in loues)
    p = await _presta(db_session)

    ligne = _ligne((await _deposer(api_import, p, mvr(*_ponts(nom, 2)))).json(), nom)
    assert _compte(ligne) == (2, 0, 0, 2)
    assert ligne["loueurs"] == [f.nom]
    assert (await api_import.post(f"prestations/{p.id}/plan/ajout")).json()["ajoutes"] == 0

    db_session.add(AllocationPresta(presta_id=p.id, equipment_id=loues[0].id))
    await db_session.flush()
    plan = (await api_import.get(f"prestations/{p.id}/plan")).json()
    assert _compte(_ligne(plan, nom)) == (2, 1, 0, 1)


async def test_hs_et_pris_aux_memes_dates_ne_comptent_pas(api_import, db_session):
    nom = _nom("Pont")
    m = await _modele(db_session, nom, 1)
    await make_equipment(
        db_session, f"{nom} HS", modele_id=m.id, statut_actuel=StatutEquipment.EN_PANNE
    )
    pris = await make_equipment(db_session, f"{nom} pris", modele_id=m.id)
    autre = await _presta(db_session, date_debut=date(2031, 10, 31))
    db_session.add(AllocationPresta(presta_id=autre.id, equipment_id=pris.id))
    p = await _presta(db_session, date_debut=date(2031, 10, 30), date_fin=date(2031, 11, 1))

    plan = (await _deposer(api_import, p, mvr(*_ponts(nom, 3)))).json()
    assert _compte(_ligne(plan, nom)) == (3, 0, 1, 2)
    assert plan["presta_datee"] is True


async def test_deux_types_du_plan_se_partagent_un_modele(api_import, db_session):
    m = await _modele(db_session, _nom("Lyre"), 3)
    a, b = _nom("ACME A"), _nom("ACME B")
    p = await _presta(db_session)
    await _deposer(
        api_import,
        p,
        mvr(*(objet("Fixture", n, f"{n}{i}") for n in (a, b) for i in range(2))),
    )
    for nom in (a, b):
        r = await api_import.put(
            f"prestations/{p.id}/plan/correspondances",
            json={"genre": "projecteur", "nom": nom, "modele_id": m.id},
        )
        assert r.status_code == 200, r.text
    comptes = sorted(_compte(_ligne(r.json(), n)) for n in (a, b))
    assert comptes == [(2, 0, 1, 1), (2, 0, 2, 0)]
    assert (await api_import.post(f"prestations/{p.id}/plan/ajout")).json()["ajoutes"] == 3


async def test_correspondance_memorisee_ignoree_puis_oubliee(api_import, db_session):
    m = await _modele(db_session, _nom("Lyre"), 1)
    nom = _nom("ACME")
    p1, p2 = await _presta(db_session), await _presta(db_session)
    contenu = mvr(objet("Fixture", nom, "A"))
    ligne = _ligne((await _deposer(api_import, p1, contenu)).json(), nom)
    assert (ligne["modele_id"], ligne["memorise"], ligne["a_louer"]) == (None, False, 1)

    async def choisir(**choix):
        r = await api_import.put(
            f"prestations/{p1.id}/plan/correspondances",
            json={"genre": "projecteur", "nom": nom, **choix},
        )
        assert r.status_code == 200, r.text
        return _ligne(r.json(), nom)

    assert (await choisir(modele_id=m.id))["modele_id"] == m.id
    # Retenu pour le plan d'une autre prestation.
    ligne = _ligne((await _deposer(api_import, p2, contenu)).json(), nom)
    assert (ligne["modele_id"], ligne["memorise"]) == (m.id, True)

    ligne = await choisir(ignorer=True)
    assert (ligne["ignore"], ligne["modele_id"], ligne["a_ajouter"]) == (True, None, 0)
    ligne = await choisir()
    assert (ligne["ignore"], ligne["memorise"]) == (False, False)


async def test_son_indicatif(api_import, db_session):
    p = await _presta(db_session)
    plan = (await _deposer(api_import, p, mvr(objet("SceneObject", "Haut-parleur", "A")))).json()
    ligne = _ligne(plan, "Haut-parleur")
    assert (ligne["genre"], ligne["modele_id"], ligne["prevu"]) == ("son", None, 1)
    r = await api_import.put(
        f"prestations/{p.id}/plan/correspondances",
        json={"genre": "son", "nom": "Haut-parleur", "ignorer": True},
    )
    assert r.status_code == 422


async def test_ecran_en_dalles_et_illisible(api_import, db_session):
    p = await _presta(db_session)
    nom = "Mur LED"
    contenu = mvr(
        objet("SceneObject", nom, "A", fichier="a.glb"),
        objet("SceneObject", nom, "B"),
        fichiers={"a.glb": glb(1.5, 1.5)},
    )
    ligne = _ligne((await _deposer(api_import, p, contenu)).json(), nom)
    assert (ligne["objets"], ligne["prevu"], ligne["illisibles"]) == (2, 9, 1)


async def test_reimport_dit_les_ecarts_et_ne_retire_rien(api_import, db_session):
    nom = _nom("Pont")
    await _modele(db_session, nom, 3)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 3)))
    await api_import.post(f"prestations/{p.id}/plan/ajout")
    fichiers = set(Path(settings.plans_dir).iterdir())

    r = await _deposer(api_import, p, mvr(*_ponts(nom, 1)), "plan v2.mvr")
    plan = r.json()
    assert plan["nom_fichier"] == "plan v2.mvr"
    assert plan["ecarts"] == [
        {"genre": "pont", "nom": nom, "ajoutes": 0, "retires": 2, "deplaces": 0}
    ]
    ligne = _ligne(plan, nom)
    assert _compte(ligne) == (1, 1, 0, 0)
    assert ligne["en_trop"] == 2
    assert await _nb_allocs(db_session, p) == 3
    # L'ancien fichier a laissé la place au nouveau.
    assert len(set(Path(settings.plans_dir).iterdir()) - fichiers) == 1
    assert len(fichiers - set(Path(settings.plans_dir).iterdir())) == 1

    assert (await _deposer(api_import, p, mvr(*_ponts(nom, 1)))).json()["ecarts"] == []


async def test_fichier_refuse_garde_le_plan_en_place(api_import, db_session):
    p = await _presta(db_session)
    nom = _nom("Pont")
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    r = await _deposer(api_import, p, b"pas un plan")
    assert r.status_code == 422
    assert "MVR" in r.json()["detail"]
    assert _ligne((await api_import.get(f"prestations/{p.id}/plan")).json(), nom)["prevu"] == 1


async def test_fichier_trop_lourd(api_import, db_session, monkeypatch):
    monkeypatch.setattr("app.routers.plans.MAX_OCTETS", 100)
    p = await _presta(db_session)
    assert (await _deposer(api_import, p, mvr(*_ponts("X", 1)))).status_code == 413


async def test_telecharger_puis_retirer(api_import, db_session):
    p = await _presta(db_session)
    contenu = mvr(*_ponts("X", 1))
    await _deposer(api_import, p, contenu, "C:\\plans\\Été.mvr")
    r = await api_import.get(f"prestations/{p.id}/plan/fichier")
    assert r.content == contenu
    assert (await api_import.delete(f"prestations/{p.id}/plan")).status_code == 204
    assert (await api_import.get(f"prestations/{p.id}/plan")).json() is None
    assert (await api_import.get(f"prestations/{p.id}/plan/fichier")).status_code == 404
    assert (await api_import.post(f"prestations/{p.id}/plan/ajout")).status_code == 404


async def test_supprimer_la_prestation_efface_le_fichier(api_import, db_session):
    p = await _presta(db_session)
    avant = set(Path(settings.plans_dir).glob("*"))
    await _deposer(api_import, p, mvr(*_ponts("X", 1)))
    (fichier,) = set(Path(settings.plans_dir).glob("*")) - avant
    assert (await api_import.delete(f"prestations/{p.id}")).status_code == 204
    assert not fichier.exists()


async def test_prestation_cloturee(api_import, db_session):
    nom = _nom("Pont")
    m = await _modele(db_session, nom, 1)
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts(nom, 1)))
    p.statut = StatutPrestation.TERMINEE
    await db_session.flush()
    assert (await api_import.post(f"prestations/{p.id}/plan/ajout")).status_code == 409
    assert m.id and await _nb_allocs(db_session, p) == 0


async def test_ajout_reprend_le_statut_derive(api_import, db_session):
    """Tout était sorti ; ajouter du matériel non sorti ramène « en préparation »."""
    nom = _nom("Pont")
    m = await _modele(db_session, nom, 2)
    p = await _presta(db_session, statut=StatutPrestation.EN_COURS)
    eq = await make_equipment(db_session, "Déjà sorti", modele_id=m.id)
    db_session.add(
        AllocationPresta(
            presta_id=p.id,
            equipment_id=eq.id,
            quantite_sortie=1,
            statut=StatutAllocation.SORTI,
        )
    )
    await db_session.flush()
    await _deposer(api_import, p, mvr(*_ponts(nom, 2)))
    assert (await api_import.post(f"prestations/{p.id}/plan/ajout")).json()["ajoutes"] == 1
    assert p.statut == StatutPrestation.EN_PREPARATION


@pytest.mark.parametrize(("methode", "suite"), [("PUT", ""), ("POST", "/ajout"), ("DELETE", "")])
async def test_un_tech_lit_mais_ne_modifie_pas(client, db_session, methode, suite):
    p = await _presta(db_session)
    tech = Membre(email=f"{uuid.uuid4().hex[:8]}@bpm.example", role=RoleMembre.TECH)
    db_session.add(tech)
    await db_session.flush()
    with surcharger_app(db_session, tech):
        url = f"/api/prestations/{p.id}/plan"
        assert (await client.get(url)).status_code == 200
        fichiers = {"fichier": ("p.mvr", b"x")} if methode == "PUT" else None
        assert (await client.request(methode, url + suite, files=fichiers)).status_code == 403


async def test_correspondance_au_nom_avec_caractere_nul_refusee(api_import, db_session):
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts("X", 1)))
    r = await api_import.put(
        f"prestations/{p.id}/plan/correspondances",
        json={"genre": "pont", "nom": "a\0b", "ignorer": True},
    )
    assert r.status_code == 422


def test_ecriture_interrompue_ne_laisse_rien(monkeypatch):
    def disque_plein(chemin: Path, contenu: bytes):
        chemin.touch()
        raise OSError(28, "No space left on device")

    Path(settings.plans_dir).mkdir(parents=True, exist_ok=True)
    avant = set(Path(settings.plans_dir).iterdir())
    monkeypatch.setattr(Path, "write_bytes", disque_plein)
    with pytest.raises(OSError):
        ecrire_fichier(b"x")
    assert set(Path(settings.plans_dir).iterdir()) == avant


async def test_scene_3d_du_plan(db_session, api_import):
    p = await _presta(db_session)
    nom = _nom("Pont")
    assert (await api_import.get(f"prestations/{p.id}/plan/scene")).status_code == 404
    await _deposer(api_import, p, mvr(*_ponts(nom, 2)))
    r = await api_import.get(f"prestations/{p.id}/plan/scene")
    assert r.status_code == 200
    assert r.headers["content-type"] == "model/gltf-binary"
    assert r.content.startswith(b"glTF")
    assert r.content.count(nom.encode()) == 2

    # Fichier perdu : la scène manque, le plan reste.
    for chemin in Path(settings.plans_dir).iterdir():
        chemin.unlink()
    r = await api_import.get(f"prestations/{p.id}/plan/scene")
    assert (r.status_code, "dépose-le à nouveau" in r.json()["detail"]) == (404, True)
    assert len((await api_import.get(f"prestations/{p.id}/plan")).json()["lignes"]) == 1


async def test_scene_calculee_une_fois_par_fichier_et_hors_transaction(
    db_session, api_import, monkeypatch
):
    p = await _presta(db_session)
    calculs = []
    vraie = plans.scene3d.construire

    def construire(contenu, objets):
        calculs.append(db_session.in_transaction())
        return vraie(contenu, objets)

    monkeypatch.setattr(plans.scene3d, "construire", construire)
    url = f"prestations/{p.id}/plan/scene"
    await _deposer(api_import, p, mvr(*_ponts("Avant", 1)))
    assert (await api_import.get(url)).content == (await api_import.get(url)).content
    assert calculs == [False]
    await _deposer(api_import, p, mvr(*_ponts("Apres", 1)))
    assert b"Apres" in (await api_import.get(url)).content
    assert calculs == [False, False]


async def test_scene_relue_une_fois_si_un_depot_remplace_le_fichier(
    db_session, api_import, monkeypatch
):
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr(*_ponts("Avant", 1)))
    essais = []
    vraie = plans._construire_scene

    def remplacee(chemin, objets):
        essais.append(chemin)
        if len(essais) == 1:
            raise FileNotFoundError
        return vraie(chemin, objets)

    monkeypatch.setattr(plans, "_construire_scene", remplacee)
    assert (await api_import.get(f"prestations/{p.id}/plan/scene")).status_code == 200
    assert len(essais) == 2


async def test_scene_d_un_plan_vide(db_session, api_import):
    p = await _presta(db_session)
    await _deposer(api_import, p, mvr())
    r = await api_import.get(f"prestations/{p.id}/plan/scene")
    assert (r.status_code, r.content[:4]) == (200, b"glTF")
