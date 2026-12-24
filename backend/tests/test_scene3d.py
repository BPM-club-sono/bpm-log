"""La scène 3D d'un plan : repères, partage des géométries, fichiers abîmés."""

import json
import struct
from types import SimpleNamespace

import pytest
from mvr_factice import TRIANGLE, emballer, glb, glb_plein, mvr, objet

from app.services import scene3d
from app.services.mvr import MvrInvalide, lire_mvr


def _construire(contenu: bytes) -> dict:
    """Le JSON du glTF produit pour ce plan, avec son tampon sous `bin`."""
    lu = lire_mvr(contenu)
    octets = scene3d.construire(lu.contenu, lu.objets)
    magie, version, total, longueur, bloc = struct.unpack_from("<4sIII4s", octets)
    assert (magie, version, total, bloc) == (b"glTF", 2, len(octets), b"JSON")
    return json.loads(octets[20 : 20 + longueur]) | {"bin": octets[28 + longueur :]}


def _objets(scene: dict) -> dict[str, dict]:
    return {
        n["extras"]["uuid"]: n["extras"]
        | {"morceaux": [scene["nodes"][i] for i in n["children"]]}
        for i in scene["scenes"][0].get("nodes", [])
        if (n := scene["nodes"][i])
    }


def _points(scene: dict, uuid: str) -> list[tuple[float, ...]]:
    """Sommets d'un objet dans la scène (m, Y vers le haut), par morceau."""
    points = []
    for morceau in _objets(scene)[uuid]["morceaux"]:
        m = morceau["matrix"]
        primitive = scene["meshes"][morceau["mesh"]]["primitives"][0]
        acces = scene["accessors"][primitive["attributes"]["POSITION"]]
        vue = scene["bufferViews"][acces["bufferView"]]
        for i in range(acces["count"]):
            p = struct.unpack_from("<3f", scene["bin"], vue["byteOffset"] + 12 * i)
            points.append(
                tuple(
                    round(sum(m[4 * k + axe] * p[k] for k in range(3)) + m[12 + axe], 4)
                    for axe in range(3)
                )
            )
    return points


def _truss(uuid: str, matrice: str, geometries: str) -> str:
    return (
        f'<Truss name="P" uuid="{uuid}"><Matrix>{matrice}</Matrix>'
        f"<Geometries>{geometries}</Geometries></Truss>"
    )


DROIT = "{1,0,0}{0,1,0}{0,0,1}"
MODELE = '<Geometry3D fileName="m.glb"/>'


def test_millimetres_et_z_en_haut_deviennent_metres_et_y_en_haut():
    # Posé 3 m devant (y MVR) et 5 m en l'air (z MVR).
    plan = mvr(
        _truss("A", DROIT + "{2000,3000,5000}", MODELE), fichiers={"m.glb": glb_plein()}
    )
    scene = _construire(plan)
    assert _points(scene, "A") == [(2, 5, -3), (3, 5, -3), (2, 7, -3)]
    assert _objets(scene)["A"]["boite"] is False


def test_rotation_du_plan():
    # Quart de tour autour de la verticale : l'axe x du modèle part vers y (le fond).
    plan = mvr(
        _truss("A", "{0,1,0}{-1,0,0}{0,0,1}{0,0,0}", MODELE), fichiers={"m.glb": glb_plein()}
    )
    assert _points(_construire(plan), "A") == [(0, 0, 0), (0, 0, -1), (0, 2, 0)]


def test_symboles_imbriques_et_matrices_du_modele():
    noeuds = [{"translation": [0, 0, 1], "children": [1]}, {"mesh": 0, "scale": [2, 1, 1]}]
    symboles = (
        '<AUXData><Symdef uuid="S1"><ChildList><Symbol symdef="S2">'
        f"<Matrix>{DROIT}{{1000,0,0}}</Matrix></Symbol></ChildList></Symdef>"
        f'<Symdef uuid="S2"><ChildList><Geometry3D fileName="m.glb"><Matrix>{DROIT}'
        "{0,0,1000}</Matrix></Geometry3D></ChildList></Symdef></AUXData>"
    )
    plan = mvr(
        _truss("A", DROIT + "{0,0,0}", '<Symbol symdef="S1"/>') + "</ChildList></Layer></Layers>"
        + symboles + "<Layers><Layer><ChildList>",
        fichiers={"m.glb": glb_plein(noeuds=noeuds)},
    )  # fmt: skip
    assert _points(_construire(plan), "A") == [(1, 1, 1), (3, 1, 1), (1, 3, 1)]


def test_un_symbole_qui_se_contient_ne_boucle_pas():
    plan = mvr(
        _truss("A", DROIT + "{0,0,0}", '<Symbol symdef="S"/>')
        + '</ChildList></Layer></Layers><AUXData><Symdef uuid="S"><ChildList>'
        '<Symbol symdef="S"/><Symbol symdef="S"/></ChildList></Symdef></AUXData>'
        "<Layers><Layer><ChildList>"
    )
    assert _objets(_construire(plan))["A"]["boite"] is True


def test_une_geometrie_repetee_n_est_ecrite_qu_une_fois():
    # Même contenu sous deux noms, comme Vectorworks l'exporte ; et la seconde fois avec
    # des sommets en double, confondus à la lecture.
    double = glb_plein((*TRIANGLE, *TRIANGLE), (0, 4, 5))
    plan = mvr(
        objet("Truss", "P", "A", fichier="a.glb"),
        objet("Truss", "P", "B", (1000, 0, 0), fichier="b.glb"),
        objet("Truss", "P", "C", fichier="a.glb"),
        fichiers={"a.glb": glb_plein(), "b.glb": double},
    )
    scene = _construire(plan)
    assert len(scene["meshes"]) == 1
    assert len(_objets(scene)) == 3


GDTF = """<GDTF><FixtureType><Models>
<Model Name="Base" File="base" Length="0.4" Width="0.2" Height="0.1"/>
<Model Name="Tete" File="tete" Length="9" Width="9" Height="9"/>
<Model Name="Faisceau" File="" Length="1" Width="1" Height="1"/></Models>
<Geometries><Geometry Name="Autre" Model="Tete"/>
<Geometry Name="Corps" Model="Base" Position="{1,0,0,0}{0,1,0,0}{0,0,1,-0.05}{0,0,0,1}">
<Axis Name="Tete" Model="Tete" Position="{1,0,0,0}{0,1,0,0.5}{0,0,1,-1}{0,0,0,1}">
<Beam Name="B" Model="Faisceau"/></Axis></Geometry></Geometries>
<DMXModes><DMXMode Name="Std" Geometry="Corps"/></DMXModes></FixtureType></GDTF>"""


def _projecteur(uuid: str, fiche: str) -> str:
    return (
        f'<Fixture name="F" uuid="{uuid}"><Matrix>{DROIT}{{0,0,4000}}</Matrix>'
        f"<GDTFSpec>{fiche}</GDTFSpec><GDTFMode>Std</GDTFMode></Fixture>"
    )


def test_projecteur_monte_depuis_sa_fiche_gdtf():
    fiche = emballer(
        {"description.xml": GDTF.encode(), "models/gltf/tete.glb": glb_plein()}
    )
    scene = _construire(
        mvr(_projecteur("A", "Marque@F"), fichiers={"Marque@F.gdtf": fiche})
    )
    points = _points(scene, "A")
    # Le socle n'a pas de glTF : une boîte à ses dimensions. Le faisceau ne compte pas.
    assert len(_objets(scene)["A"]["morceaux"]) == 2
    socle, tete = points[:8], points[8:]
    assert (min(socle), max(socle)) == ((-0.2, 3.9, -0.1), (0.2, 4.0, 0.1))
    assert tete[0] == (0, 2.95, -0.5)
    assert _objets(scene)["A"]["boite"] is False


@pytest.mark.parametrize(
    "fiche",
    [
        b"rien",
        emballer({"description.xml": b"<GDTF/>"}),
        emballer({"description.xml": b"<!DOCTYPE a><GDTF/>"}),
        emballer({"autre.xml": b""}),
    ],
)
def test_fiche_gdtf_illisible_devient_une_boite(fiche):
    scene = _construire(mvr(_projecteur("A", "F.gdtf"), fichiers={"F.gdtf": fiche}))
    assert _objets(scene)["A"]["boite"] is True
    assert min(_points(scene, "A")) == (-0.15, 3.85, -0.15)


def test_projecteur_sans_fiche_devient_une_boite():
    scene = _construire(mvr(objet("Fixture", "F", "A"), objet("Truss", "P", "B")))
    assert [o["boite"] for o in _objets(scene).values()] == [True, True]
    assert len(scene["meshes"]) == 1


@pytest.mark.parametrize(
    "modele",
    [
        b"rien",
        glb(1, 1),  # en-tête seul, sans données
        glb_plein()[:-20],
        glb_plein(indices=(0, 1, 9)),
        glb_plein(((0, 0, 0), (float("nan"), 0, 0), (0, 1, 0))),
        glb_plein(((0, 0, 0), (1e30, 0, 0), (0, 1, 0))),
        glb_plein(noeuds=[{"mesh": 0, "matrix": [1e30] * 16}]),
        glb_plein(noeuds=[{"mesh": 7}]),
        glb_plein(noeuds=[{"children": [0]}]),
        glb_plein(buffers=[{"byteLength": 48, "uri": "https://ailleurs.example/x.bin"}]),
        glb_plein(accessors=[]),
        glb_plein(accessors="abc"),
        glb_plein(scenes=[{}]),
    ],
)
def test_modele_illisible_devient_une_boite_sans_perdre_le_reste(modele):
    scene = _construire(
        mvr(
            objet("Truss", "P", "A", fichier="a.glb"),
            objet("Truss", "P", "B", fichier="b.glb"),
            fichiers={"a.glb": modele, "b.glb": glb_plein()},
        )
    )
    assert {u: o["boite"] for u, o in _objets(scene).items()} == {"A": True, "B": False}


def test_un_decor_sans_modele_ne_laisse_pas_de_boite():
    scene = _construire(mvr(objet("SceneObject", "Géométrie", "A")))
    assert _objets(scene) == {}


@pytest.mark.parametrize(
    ("borne", "valeur"), [("MAX_TRIANGLES", 2), ("MAX_MORCEAUX", 2), ("MAX_SORTIE", 2_100)]
)
def test_au_dela_des_bornes_des_boites(monkeypatch, borne, valeur):
    monkeypatch.setattr(scene3d, borne, valeur)
    modeles = {f"{i}.glb": glb_plein(((0, 0, 0), (i + 1, 0, 0), (0, 1, 0))) for i in range(5)}
    scene = _construire(
        mvr(
            *(objet("Truss", "P", f"T{i}", fichier=f"{i}.glb") for i in range(5)),
            fichiers=modeles,
        )
    )
    boites = [o["boite"] for o in _objets(scene).values()]
    assert boites[0] is False
    assert boites[-1] is True


def test_ce_qui_n_est_pas_en_base_n_est_pas_montre():
    plan = mvr(objet("Truss", "P", "A"), objet("Truss", "P", "B"))
    connu = SimpleNamespace(
        uuid="B", genre=lire_mvr(plan).objets[0].genre, nom="Nom en base", quantite=1
    )
    octets = scene3d.construire(plan, [connu])
    assert b"Nom en base" in octets
    assert b'"uuid":"A"' not in octets


def test_plan_illisible():
    with pytest.raises(MvrInvalide):
        scene3d.construire(b"rien", [])
    with pytest.raises(MvrInvalide):
        scene3d.construire(emballer({"autre": b""}), [])
