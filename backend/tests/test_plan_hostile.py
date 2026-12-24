"""Petits fichiers piégés : aucun ne doit coûter bien plus que son poids, au dépôt comme à
la construction de la scène 3D."""

import asyncio
import json
import struct
import threading
import tracemalloc
from collections.abc import Iterator
from contextlib import contextmanager

import pytest
from mvr_factice import TRIANGLE, emballer, glb, glb_plein, mvr, objet

from app.routers import plans
from app.services import mvr as lecteur
from app.services import scene3d
from app.services.mvr import Budget, MvrInvalide, TropLourd, lire_mvr


@contextmanager
def _pic_sous(octets: int) -> Iterator[None]:
    tracemalloc.start()
    try:
        yield
        assert tracemalloc.get_traced_memory()[1] < octets
    finally:
        tracemalloc.stop()


def _scene(contenu: bytes) -> bytes:
    lu = lire_mvr(contenu)
    return scene3d.construire(lu.contenu, lu.objets)


def _un_modele(modele: bytes) -> bytes:
    return mvr(objet("Truss", "P", "A", fichier="m.glb"), fichiers={"m.glb": modele})


def _lire(modele: bytes, budget: Budget) -> scene3d.Modele3D:
    return scene3d.lire_glb(modele, budget, lambda positions, indices: 0)


def _accesseurs(**remplace: object) -> list[dict]:
    return [
        {"bufferView": 0, "componentType": 5126, "type": "VEC3", "count": 3} | remplace,
        {"bufferView": 1, "componentType": 5123, "type": "SCALAR", "count": 3},
    ]


def _symbole(balise: str, objets: int, citations: int) -> bytes:
    """`objets` objets sur un symbole qui se contient lui-même `citations` fois."""
    scene = (
        '<GeneralSceneDescription><Scene><AUXData><Symdef uuid="s"><ChildList>'
        + '<Symbol symdef="s"/>' * citations
        + "</ChildList></Symdef></AUXData><Layers><Layer><ChildList>"
        + "".join(
            f'<{balise} name="P" uuid="{i}"><Geometries><Symbol symdef="s"/></Geometries>'
            f"</{balise}>"
            for i in range(objets)
        )
        + "</ChildList></Layer></Layers></Scene></GeneralSceneDescription>"
    )
    return emballer({lecteur.SCENE: scene.encode()})


# --- Ce qui se cite soi-même ---------------------------------------------------


@pytest.mark.parametrize(
    "noeuds",
    [
        [{"children": [0] * 30_000}],
        [{"children": [1] * 30_000}, {"mesh": 0}],
        [{"children": [1]}, {"children": [0]}],
    ],
)
def test_noeud_gltf_cite_deux_fois(noeuds):
    plan = _un_modele(glb_plein(noeuds=noeuds))
    with _pic_sous(5_000_000):
        assert b'"boite":true' in _scene(plan)


@pytest.mark.parametrize("balise", ["Truss", "VideoScreen"])
def test_symbole_qui_se_contient_des_milliers_de_fois(balise):
    # L'arbre XML seul en prend 4 Mo.
    plan = _symbole(balise, objets=1, citations=20_000)
    with _pic_sous(20_000_000):
        assert b'"boite":true' in _scene(plan)


def test_le_travail_est_borne_pour_le_plan_et_non_par_objet(monkeypatch):
    monkeypatch.setattr(lecteur, "MAX_TRAVAIL", 1_000 * lecteur.COUT_VISITE)
    scene = lecteur.Scene(lecteur.ouvrir_archive(_symbole("Truss", 50, 10_000)))
    objets = list(scene.objets())
    assert len(objets) == 50
    for _, noeud, _ in objets:
        assert list(scene.modeles(noeud)) == []
    # Sans budget commun : 50 objets × 200 pas.
    assert scene.budget.reste == 0


# --- Des nombres qui n'en sont pas ---------------------------------------------


@pytest.mark.parametrize("cle", ["count", "byteOffset"])
@pytest.mark.parametrize("valeur", [float("nan"), float("inf"), -1, 3.0, True, "3", [3]])
def test_accesseur_au_nombre_faux(cle, valeur):
    modele = glb_plein(accessors=_accesseurs(**{cle: valeur}))
    budget = Budget(1_000_000)
    with pytest.raises((ValueError, TypeError)):
        _lire(modele, budget)
    assert 0 < budget.reste < 1_000_000
    assert b'"boite":true' in _scene(_un_modele(modele))


def test_nombre_trop_grand_pour_un_flottant():
    # `1e999` est du JSON valide, et Python le lit comme l'infini.
    modele = glb_plein(accessors=_accesseurs(count=123454321))
    modele = modele.replace(b"123454321", b"    1e999")
    with pytest.raises(ValueError, match="Accesseur"):
        _lire(modele, Budget(1_000_000))


# --- Gros modèles --------------------------------------------------------------


def test_lire_des_indices_ne_cree_pas_un_objet_python_chacun():
    n = 600_000
    modele = glb_plein(indices=(0, 1, 2) * (n // 3))
    with _pic_sous(20 * n):
        assert _lire(modele, Budget(20_000_000)).triangles == n // 3


def test_un_maillage_demesure_est_refuse_avant_d_etre_lu(monkeypatch):
    modele = glb_plein(indices=(0, 1, 2) * 100_000)
    monkeypatch.setattr(scene3d, "MAX_INDICES", 1_000)
    with _pic_sous(100_000), pytest.raises(TropLourd):
        _lire(modele, Budget(20_000_000))


def test_une_donnee_citee_mille_fois_compte_mille_fois():
    primitives = [{"attributes": {"POSITION": 0}, "indices": 1}] * 1_000
    modele = glb_plein(meshes=[{"primitives": primitives}])
    seule = Budget(10_000_000)
    _lire(glb_plein(), seule)
    citee = Budget(10_000_000)
    assert _lire(modele, citee).triangles == 1_000
    assert 10_000_000 - citee.reste > 20 * (10_000_000 - seule.reste)
    with pytest.raises(TropLourd):
        _lire(modele, Budget(200_000))


def test_un_seul_maillage_pour_mille_noeuds_ne_se_lit_qu_une_fois():
    ecrits = []
    noeuds = [{"mesh": 0}] * 1_000
    modele = glb_plein(noeuds=noeuds, scenes=[{"nodes": list(range(1_000))}])
    lu = scene3d.lire_glb(modele, Budget(10_000_000), lambda p, i: len(ecrits.append(p) or []))
    assert (len(ecrits), len(lu.morceaux)) == (1, 1_000)


def test_en_tete_json_trop_long_ou_trop_imbrique(monkeypatch):
    profond = b'{"nodes":' + b"[" * 200_000 + b"]" * 200_000 + b"}  "
    modele = struct.pack("<4sIII4s", b"glTF", 2, 0, len(profond), b"JSON") + profond
    for balise in ("Truss", "VideoScreen"):
        plan = mvr(objet(balise, "P", "A", fichier="m.glb"), fichiers={"m.glb": modele})
        assert b'"boite":true' in _scene(plan)
    monkeypatch.setattr(lecteur, "MAX_JSON", 100)
    with pytest.raises(TropLourd):
        _lire(glb_plein(), Budget(1_000_000))


# --- Fiches GDTF, XML et zip ---------------------------------------------------


def _fiche(geometries: str) -> bytes:
    return emballer(
        {
            "description.xml": (
                '<GDTF><FixtureType><Models><Model Name="m" Length="1" Width="1" Height="1"/>'
                f"</Models><Geometries>{geometries}</Geometries></FixtureType></GDTF>"
            ).encode()
        }
    )


def _projecteurs(n: int, fiche: bytes) -> bytes:
    """`n` projecteurs sur la même fiche, chacun dans un mode différent."""
    objets = "".join(
        f'<Fixture name="F" uuid="{i}"><GDTFSpec>F</GDTFSpec><GDTFMode>M{i}</GDTFMode></Fixture>'
        for i in range(n)
    )
    return mvr(objets, fichiers={"F.gdtf": fiche})


def test_une_fiche_relue_a_chaque_mode_compte_a_chaque_fois(monkeypatch):
    analyses = []
    vrai = scene3d.lire_xml
    monkeypatch.setattr(
        scene3d, "lire_xml", lambda *a: analyses.append(1) or vrai(*a)
    )
    monkeypatch.setattr(lecteur, "MAX_TRAVAIL", 2_000_000)
    plan = _projecteurs(300, _fiche('<Geometry Model="m"/>' * 1_000))
    scene = _scene(plan)
    assert len(analyses) < 20
    # Au-delà du budget, un projecteur devient une boîte : il ne disparaît pas.
    assert scene.count(b'"boite":false') > 0
    assert scene.count(b'"uuid"') == 300


def test_geometries_gdtf_innombrables():
    fiche = _fiche('<Geometry Model="m">' + '<Geometry Model="m"/>' * 20_000 + "</Geometry>")
    with _pic_sous(20_000_000):
        scene = _scene(_projecteurs(1, fiche))
    assert scene.count(b'"mesh"') <= scene3d.MAX_MODELES + 1


def test_xml_aux_balises_innombrables_refuse_avant_analyse(monkeypatch):
    plan = mvr("<a/>" * 100_000)
    monkeypatch.setattr(lecteur, "MAX_BALISES", 50_000)
    with _pic_sous(5_000_000), pytest.raises(MvrInvalide, match="volumineux"):
        lire_mvr(plan)


def test_archive_aux_fichiers_innombrables_refusee_avant_ouverture():
    archive = emballer({str(i): b"" for i in range(5_000)})
    with _pic_sous(100_000), pytest.raises(MvrInvalide, match="trop de fichiers"):
        lecteur.ouvrir_archive(archive, 100, 1_000)
    # Une fiche GDTF est un zip rangé dans le plan : son contenu ne compte pas pour le plan.
    assert lecteur.ouvrir_archive(archive, 5_000).namelist()


def test_plan_aux_types_innombrables_refuse(monkeypatch):
    monkeypatch.setattr(lecteur, "MAX_TYPES", 3)
    lire_mvr(mvr(*(objet("Truss", f"P{i % 3}", str(i)) for i in range(9))))
    with pytest.raises(MvrInvalide, match="types"):
        lire_mvr(mvr(*(objet("Truss", f"P{i}", str(i)) for i in range(4))))


@pytest.mark.parametrize("erreur", [MemoryError, RecursionError])
def test_dernier_filet(monkeypatch, erreur):
    def deborder(*_: object) -> None:
        raise erreur

    plan = _un_modele(glb_plein())
    lu = lire_mvr(plan)
    with monkeypatch.context() as m:
        m.setattr(scene3d, "lire_json", deborder)
        assert b'"boite":true' in scene3d.construire(lu.contenu, lu.objets)
    monkeypatch.setattr(lecteur, "lire_xml", deborder)
    with pytest.raises(MvrInvalide):
        lire_mvr(plan)


def test_dimensions_d_un_ecran_au_nan():
    modele = glb(5, 3).replace(b'"max": [5, 3, 0.08]', b'"max": [NaN,3, 0.08]')
    plan = mvr(objet("VideoScreen", "Mur", "A", fichier="m.glb"), fichiers={"m.glb": modele})
    assert lire_mvr(plan).objets[0].quantite == 0


# --- Un seul plan à la fois ----------------------------------------------------


async def test_un_seul_plan_lu_a_la_fois():
    ensemble, pire = 0, 0
    suite = threading.Event()

    def lire() -> None:
        nonlocal ensemble, pire
        ensemble += 1
        pire = max(pire, ensemble)
        suite.wait(0.02)
        ensemble -= 1

    await asyncio.gather(*(plans._lire_seul(lire) for _ in range(4)))
    assert pire == 1


def test_scene_valide_apres_un_modele_refuse():
    """Un modèle abandonné à mi-chemin ne décale pas la géométrie des suivants."""
    casse = glb_plein(
        noeuds=[{"mesh": 0}, {"mesh": 9}], scenes=[{"nodes": [0, 1]}]
    )
    grand = tuple((x * 5, y * 5, z) for x, y, z in TRIANGLE)
    octets = _scene(
        mvr(
            objet("Truss", "P", "A", fichier="a.glb"),
            objet("Truss", "P", "B", fichier="b.glb"),
            fichiers={"a.glb": casse, "b.glb": glb_plein(grand)},
        )
    )
    longueur = struct.unpack_from("<I", octets, 12)[0]
    gltf = json.loads(octets[20 : 20 + longueur])
    noeud = next(n for n in gltf["nodes"] if n.get("extras", {}).get("uuid") == "B")
    maillage = gltf["meshes"][gltf["nodes"][noeud["children"][0]]["mesh"]]
    acces = gltf["accessors"][maillage["primitives"][0]["attributes"]["POSITION"]]
    assert acces["max"] == [5, 10, 0]
