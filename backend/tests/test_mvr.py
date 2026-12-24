"""Lecture d'un MVR : genres, groupes, dalles d'écran, fichiers refusés."""

import io
import struct
import tracemalloc
import zipfile

import pytest
from mvr_factice import emballer, glb, mvr, objet

from app.models.enums import GenreObjetPlan
from app.services import mvr as lecteur
from app.services.mvr import MvrInvalide, lire_mvr


def test_genres_selon_balise_puis_nom():
    plan = lire_mvr(
        mvr(
            objet("Truss", "M29S-L100", "A"),
            objet("Fixture", "Atomic 3000", "B"),
            objet("SceneObject", "Praticable", "C"),
            objet("SceneObject", "Haut-parleur", "D"),
            objet("SceneObject", "Géométrie", "E"),
            objet("SceneObject", "Boule à facettes", "F"),
            objet("SceneObject", "", "G"),
        )
    )
    assert [(o.uuid, o.genre.value, o.nom) for o in plan.objets] == [
        ("A", "pont", "M29S-L100"),
        ("B", "projecteur", "Atomic 3000"),
        ("C", "praticable", "Praticable"),
        ("D", "son", "Haut-parleur"),
        ("E", "decor", "Géométrie"),
        ("F", "autre", "Boule à facettes"),
        ("G", "decor", "Sans nom"),
    ]
    assert plan.source == "Vectorworks 31.4"


def test_groupe_compte_son_contenu_et_cumule_les_positions():
    pont = objet("Truss", "H30D-200", "A", (10, 0, 5), enfants=objet("Fixture", "PAR", "B"))
    plan = lire_mvr(mvr(objet("GroupObject", "", "GRP", (100, 0, 0), enfants=pont)))
    assert [(o.uuid, o.x, o.y, o.z) for o in plan.objets] == [("A", 110, 0, 5), ("B", 110, 0, 5)]


def test_groupe_tourne_deplace_ses_enfants():
    enfant = objet("Truss", "H30D-200", "A", (10, 0, 0))
    groupe = (
        '<GroupObject uuid="G"><Matrix>{0,1,0}{-1,0,0}{0,0,1}{5,0,0}</Matrix>'
        f"<ChildList>{enfant}</ChildList></GroupObject>"
    )
    (o,) = lire_mvr(mvr(groupe)).objets
    assert (o.x, o.y, o.z) == (5, 10, 0)


@pytest.mark.parametrize(
    ("taille", "dalles"), [((1.5, 1.5), 9), ((0.5, 1.0), 2), ((0.5, 0.5), 1), ((3.0, 2.0), 24)]
)
def test_ecran_compte_en_dalles(taille, dalles):
    plan = lire_mvr(
        mvr(
            objet("SceneObject", "Mur LED", "A", fichier="e.glb"),
            fichiers={"e.glb": glb(*taille)},
        )
    )
    assert (plan.objets[0].genre, plan.objets[0].quantite) == (GenreObjetPlan.ECRAN, dalles)


@pytest.mark.parametrize("fichiers", [{}, {"e.glb": b"abime"}, {"e.glb": glb(0.02, 0.02)}])
def test_ecran_sans_dimensions_lisibles(fichiers):
    plan = lire_mvr(
        mvr(objet("SceneObject", "Mur LED", "A", fichier="e.glb"), fichiers=fichiers)
    )
    assert plan.objets[0].quantite == 0


def test_mvr_dans_un_zip():
    interne = mvr(objet("Truss", "M29S-L100", "A"))
    plan = lire_mvr(emballer({"Plan.mvr": interne, "__MACOSX/._Plan.mvr": b"x"}))
    assert len(plan.objets) == 1
    assert plan.contenu == interne


def test_uuid_en_double_ou_absent():
    plan = lire_mvr(
        mvr(
            objet("Truss", "M29S-L100", "A"),
            objet("Truss", "M29S-L100", "a"),
            objet("Truss", "M29S-L100", ""),
        )
    )
    assert len({o.uuid for o in plan.objets}) == 3


@pytest.mark.parametrize(
    "contenu",
    [
        b"",
        b"pas un zip",
        emballer({"lisezmoi.txt": b"rien"}),
        emballer({lecteur.SCENE: b"<pas-ferme>"}),
        emballer({lecteur.SCENE: b"<GeneralSceneDescription/>"}),
        emballer({lecteur.SCENE: "<a/>".encode("utf-16")}),
        mvr(objet("Truss", "M29S-L100", "A"), entete='<!DOCTYPE a [<!ENTITY b "c">]>'),
        mvr(objet("Truss", "M29S-L100", "A"))[:200],
    ],
)
def test_fichier_refuse(contenu):
    with pytest.raises(MvrInvalide):
        lire_mvr(contenu)


def test_archive_qui_gonfle_refusee(monkeypatch):
    monkeypatch.setattr(lecteur, "MAX_DECOMPRESSE", 10_000)
    with pytest.raises(MvrInvalide, match="volumineux"):
        lire_mvr(mvr(fichiers={"zeros.glb": b"\0" * 50_000}))


def test_imbrication_profonde():
    noeud = objet("Truss", "M29S-L100", "FOND")
    for i in range(3_000):
        noeud = f'<GroupObject uuid="{i}"><ChildList>{noeud}</ChildList></GroupObject>'
    assert [o.uuid for o in lire_mvr(mvr(noeud)).objets] == ["FOND"]


@pytest.mark.parametrize("compression", [zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA])
def test_compression_non_standard_refusee(compression):
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", compression) as z:
        z.writestr(lecteur.SCENE, "<a/>")
    with pytest.raises(MvrInvalide, match="compression"):
        lire_mvr(tampon.getvalue())


def test_taille_annoncee_mensongere_ne_gonfle_pas_la_memoire():
    d = bytearray(emballer({lecteur.SCENE: b" " * 100_000_000}))
    central = d.find(b"PK\x01\x02")
    d[22:26] = d[central + 24 : central + 28] = struct.pack("<I", 10)
    tracemalloc.start()
    try:
        with pytest.raises(MvrInvalide):
            lire_mvr(bytes(d))
        assert tracemalloc.get_traced_memory()[1] < 20_000_000
    finally:
        tracemalloc.stop()


def test_repertoire_au_decalage_faux_refuse():
    d = bytearray(mvr(objet("Truss", "M29S-L100", "A")))
    fin = d.rfind(b"PK\x05\x06")
    d[fin + 16 : fin + 20] = struct.pack("<I", 2**31)
    with pytest.raises(MvrInvalide):
        lire_mvr(bytes(d))


@pytest.mark.parametrize(
    "uuids", [("A" * 64 + "1", "A" * 64 + "2"), ("SANS-1", ""), ("", "SANS-0")]
)
def test_identifiants_qui_se_heurtent(uuids):
    plan = lire_mvr(mvr(*(objet("Truss", "M29S-L100", u) for u in uuids)))
    lus = [o.uuid for o in plan.objets]
    assert len(set(lus)) == 2
    assert all(len(u) <= 64 for u in lus)


def test_position_qui_deborde_ramenee_a_zero():
    groupe = (
        '<GroupObject uuid="G"><Matrix>{1e308,0,0}{0,1,0}{0,0,1}{0,0,0}</Matrix>'
        f'<ChildList>{objet("Truss", "M29S-L100", "A", (10, 2, 3))}</ChildList></GroupObject>'
    )
    (o,) = lire_mvr(mvr(groupe)).objets
    assert (o.x, o.y, o.z) == (0, 2, 3)


def test_modele_3d_partage_lu_une_fois(monkeypatch):
    lus = []
    ouvrir = zipfile.ZipFile.open

    def espion(self, nom, *args, **kw):
        lus.append(getattr(nom, "filename", nom))
        return ouvrir(self, nom, *args, **kw)

    contenu = mvr(
        *(objet("SceneObject", "Mur LED", f"u{i}", fichier="e.glb") for i in range(5)),
        fichiers={"e.glb": glb(1, 1)},
    )
    monkeypatch.setattr(zipfile.ZipFile, "open", espion)
    assert [o.quantite for o in lire_mvr(contenu).objets] == [4] * 5
    assert lus.count("e.glb") == 1
