"""Lecture d'un plan MVR (export Vectorworks) : quels objets, de quel genre, où.

Un MVR est un zip : `GeneralSceneDescription.xml` décrit la scène, à côté de modèles
3D (glTF) et de fiches de projecteurs (GDTF). Spécification : DIN SPEC 15801,
https://github.com/mvrdevelopment/spec. Rien n'est jamais extrait sur le disque.

Le fichier vient de l'extérieur : tailles bornées avant décompression, aucune
déclaration DOCTYPE admise (entités XML piégées).
"""

import functools
import io
import json
import math
import struct
import zipfile
import zlib
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from xml.etree import ElementTree

from app.models.enums import GenreObjetPlan
from app.services.recherche import normaliser

SCENE = "GeneralSceneDescription.xml"
#: Bornes : très au-dessus d'un vrai plan (Halloween GS : 56 fichiers, 11 Mo, 100 objets).
MAX_FICHIERS = 5_000
MAX_DECOMPRESSE = 200_000_000
MAX_SCENE = 20_000_000
MAX_OBJETS = 20_000
#: Position (mm) au-delà de laquelle le fichier est abîmé : 1 000 km.
MAX_POSITION = 1e9

#: Côté d'une dalle d'écran BPM, en mètres.
DALLE = 0.5

_BALISES = {
    "Truss": GenreObjetPlan.PONT,
    "Fixture": GenreObjetPlan.PROJECTEUR,
    "VideoScreen": GenreObjetPlan.ECRAN,
    "SceneObject": None,  # Vectorworks y met tout le reste : c'est le nom qui dit quoi
    "Support": GenreObjetPlan.AUTRE,
    "Projector": GenreObjetPlan.AUTRE,
}
#: Noms que Vectorworks donne à ses objets, en français puis en anglais.
_NOMS = {
    "mur led": GenreObjetPlan.ECRAN,
    "led wall": GenreObjetPlan.ECRAN,
    "led screen": GenreObjetPlan.ECRAN,
    "praticable": GenreObjetPlan.PRATICABLE,
    "stage deck": GenreObjetPlan.PRATICABLE,
    "haut-parleur": GenreObjetPlan.SON,
    "speaker": GenreObjetPlan.SON,
    "line-array": GenreObjetPlan.SON,
    "line array": GenreObjetPlan.SON,
    "speaker array": GenreObjetPlan.SON,
    "geometrie": GenreObjetPlan.DECOR,
    "geometry": GenreObjetPlan.DECOR,
    "": GenreObjetPlan.DECOR,
}

#: Colonnes u, v, w puis origine o, comme dans le fichier.
Vecteur = tuple[float, float, float]
Matrice = tuple[Vecteur, Vecteur, Vecteur, Vecteur]
IDENTITE: Matrice = ((1, 0, 0), (0, 1, 0), (0, 0, 1), (0, 0, 0))


class MvrInvalide(ValueError):
    """Le fichier n'est pas un plan lisible. Le message s'adresse à l'utilisateur."""


@dataclass(frozen=True)
class ObjetLu:
    uuid: str
    genre: GenreObjetPlan
    nom: str
    #: Nombre d'unités de matériel que l'objet représente : 1, ou le nombre de dalles
    #: d'un écran. 0 = écran dont les dimensions sont illisibles.
    quantite: int
    #: Position dans la scène, en millimètres.
    x: float
    y: float
    z: float


@dataclass(frozen=True)
class PlanLu:
    #: Logiciel et version qui ont exporté le plan.
    source: str
    objets: list[ObjetLu]
    #: Le MVR lui-même, sorti du zip qui l'emballait le cas échéant.
    contenu: bytes


def lire_mvr(contenu: bytes) -> PlanLu:
    """Lit un `.mvr`, ou un `.zip` qui en contient un seul. Lève `MvrInvalide`."""
    try:
        archive = _ouvrir(contenu)
        if SCENE not in archive.namelist():
            contenu = _mvr_emballe(archive)
            archive = _ouvrir(contenu)
        if SCENE not in archive.namelist():
            raise MvrInvalide("Ce fichier n'est pas un plan MVR.")
        return _lire_scene(archive, contenu)
    except MvrInvalide:
        raise
    except (
        zipfile.BadZipFile,
        zlib.error,
        ElementTree.ParseError,
        UnicodeDecodeError,
        NotImplementedError,  # compression inconnue
        RuntimeError,  # archive chiffrée
        EOFError,
        ValueError,  # décalages faux dans le répertoire de l'archive
        OSError,
    ) as err:
        raise MvrInvalide("Plan MVR illisible ou abîmé : refais l'export.") from err


def _ouvrir(contenu: bytes) -> zipfile.ZipFile:
    archive = zipfile.ZipFile(io.BytesIO(contenu))
    infos = archive.infolist()
    if len(infos) > MAX_FICHIERS or sum(i.file_size for i in infos) > MAX_DECOMPRESSE:
        raise MvrInvalide("Plan MVR trop volumineux une fois décompressé.")
    # zipfile décompresse bzip2 et LZMA sans borne, quelle que soit la taille annoncée.
    if any(i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) for i in infos):
        raise MvrInvalide(
            "Plan MVR refusé : compression non prise en charge. Refais le zip en "
            "compression standard (Deflate)."
        )
    return archive


def _lire(archive: zipfile.ZipFile, nom: str) -> bytes:
    """Contenu d'une entrée. `read()` sans taille décompresserait bien au-delà de celle
    annoncée avant de tronquer."""
    with archive.open(nom) as f:
        return f.read(archive.getinfo(nom).file_size)


def _mvr_emballe(archive: zipfile.ZipFile) -> bytes:
    noms = [
        n
        for n in archive.namelist()
        if n.lower().endswith(".mvr") and not n.startswith("__MACOSX/")
    ]
    if len(noms) != 1:
        raise MvrInvalide("Ce fichier n'est pas un plan MVR.")
    return _lire(archive, noms[0])


def _lire_scene(archive: zipfile.ZipFile, contenu: bytes) -> PlanLu:
    if archive.getinfo(SCENE).file_size > MAX_SCENE:
        raise MvrInvalide("Plan MVR trop volumineux une fois décompressé.")
    # La spécification impose l'UTF-8. Décoder d'abord évite qu'un autre encodage
    # cache un DOCTYPE à la vérification.
    texte = _lire(archive, SCENE).decode("utf-8-sig")
    if "<!DOCTYPE" in texte or "<!ENTITY" in texte:
        raise MvrInvalide("Plan MVR refusé : il contient une déclaration DOCTYPE.")
    racine = ElementTree.fromstring(texte)
    scene = racine.find("Scene")
    if scene is None:
        raise MvrInvalide("Ce plan MVR ne contient pas de scène.")

    symboles = {s.get("uuid"): s for s in scene.iterfind("AUXData/Symdef")}
    noms = set(archive.namelist())
    # Des milliers d'objets partagent le même modèle 3D : on ne le lit qu'une fois.
    taille = functools.cache(lambda nom: _taille_glb(archive, nom) if nom in noms else None)
    objets: list[ObjetLu] = []
    vus: set[str] = set()
    for noeud, matrice in _parcourir(scene):
        uuid = (noeud.get("uuid") or "").upper()[:64]
        # Sans identifiant unique, un objet ne se suit pas d'un export à l'autre.
        if not uuid or uuid in vus:
            n = len(objets)
            while (uuid := f"SANS-{n}") in vus:
                n += 1
        vus.add(uuid)
        objets.append(_objet(noeud, uuid, matrice, taille, symboles))
        if len(objets) > MAX_OBJETS:
            raise MvrInvalide("Ce plan contient trop d'objets.")
    source = " ".join(
        v for v in (racine.get("provider"), racine.get("providerVersion")) if v
    )
    return PlanLu(source=source[:120], objets=objets, contenu=contenu)


def _parcourir(scene: ElementTree.Element) -> Iterator[tuple[ElementTree.Element, Matrice]]:
    """Objets de la scène dans l'ordre du fichier, avec leur matrice absolue.

    Un groupe n'est pas du matériel : seul son contenu compte. Un projecteur ou un pont
    peut aussi porter des enfants. Itératif : l'imbrication vient du fichier.
    """
    pile = [(calque, IDENTITE) for calque in reversed(scene.findall("Layers/Layer"))]
    while pile:
        noeud, parent = pile.pop()
        matrice = _composer(parent, _matrice(noeud.findtext("Matrix")))
        if noeud.tag in _BALISES:
            yield noeud, matrice
        pile.extend((enfant, matrice) for enfant in reversed(noeud.findall("ChildList/*")))


def _objet(
    noeud: ElementTree.Element,
    uuid: str,
    matrice: Matrice,
    taille: "Taille",
    symboles: dict[str | None, ElementTree.Element],
) -> ObjetLu:
    nom = " ".join((noeud.get("name") or "").split())[:200]
    genre = _BALISES[noeud.tag] or _NOMS.get(normaliser(nom), GenreObjetPlan.AUTRE)
    quantite = 1
    if genre is GenreObjetPlan.ECRAN:
        quantite = _dalles(_dimensions(noeud, taille, symboles))
    # Des matrices finies peuvent déborder une fois composées ; NaN échoue aussi au test.
    x, y, z = (v if abs(v) < MAX_POSITION else 0.0 for v in matrice[3])
    return ObjetLu(
        uuid=uuid, genre=genre, nom=nom or "Sans nom", quantite=quantite, x=x, y=y, z=z
    )


# --- Matrices ----------------------------------------------------------------


def _matrice(texte: str | None) -> Matrice:
    """`{u}{v}{w}{o}`, trois nombres par accolade. Absente ou illisible : identité."""
    if not texte:
        return IDENTITE
    try:
        n = [float(v) for v in texte.replace("}{", ",").strip(" {}\n\t").split(",")]
    except ValueError:
        return IDENTITE
    if len(n) != 12 or not all(math.isfinite(v) for v in n):
        return IDENTITE
    return ((n[0], n[1], n[2]), (n[3], n[4], n[5]), (n[6], n[7], n[8]), (n[9], n[10], n[11]))


def _composer(parent: Matrice, enfant: Matrice) -> Matrice:
    if parent == IDENTITE:
        return enfant
    u, v, w, o = parent

    def tourner(p: Vecteur) -> Vecteur:
        return tuple(p[0] * u[k] + p[1] * v[k] + p[2] * w[k] for k in range(3))  # type: ignore

    ox, oy, oz = tourner(enfant[3])
    return (
        tourner(enfant[0]),
        tourner(enfant[1]),
        tourner(enfant[2]),
        (ox + o[0], oy + o[1], oz + o[2]),
    )


# --- Dimensions des écrans ---------------------------------------------------

#: Encombrement d'un modèle 3D de l'archive, d'après son nom.
Taille = Callable[[str], list[float] | None]


def _dalles(dimensions: list[float] | None) -> int:
    """Nombre de dalles d'un écran d'après sa face, soit ses deux plus grands côtés."""
    if dimensions is None:
        return 0
    largeur, hauteur = sorted(dimensions, reverse=True)[:2]
    if hauteur < DALLE / 2:
        return 0
    return round(largeur / DALLE) * round(hauteur / DALLE)


def _dimensions(
    noeud: ElementTree.Element,
    taille: Taille,
    symboles: dict[str | None, ElementTree.Element],
) -> list[float] | None:
    """Encombrement (m) d'un objet, lu dans ses modèles glTF. None s'il est illisible."""
    geometries = noeud.findall("Geometries/Geometry3D")
    for symbole in noeud.findall("Geometries/Symbol"):
        definition = symboles.get(symbole.get("symdef"))
        if definition is not None:
            geometries += definition.findall("ChildList/Geometry3D")
    tailles = [t for g in geometries if (t := taille(g.get("fileName") or "")) is not None]
    # Le cadre et l'image d'un écran se superposent : le plus grand donne la taille.
    return [max(t[k] for t in tailles) for k in range(3)] if tailles else None


def _taille_glb(archive: zipfile.ZipFile, nom: str) -> list[float] | None:
    """Taille de la boîte englobante, d'après l'en-tête JSON du glTF binaire."""
    if not nom.lower().endswith(".glb"):
        return None
    try:
        # Seul l'en-tête est décompressé, pas la géométrie.
        with archive.open(nom) as f:
            magie, _, _, longueur, bloc = struct.unpack("<4sIII4s", f.read(20))
            if magie != b"glTF" or bloc != b"JSON":
                return None
            gltf = json.loads(f.read(min(longueur, archive.getinfo(nom).file_size)))
        positions = [
            gltf["accessors"][p["attributes"]["POSITION"]]
            for m in gltf.get("meshes", [])
            for p in m["primitives"]
        ]
        if not positions:
            return None
        tailles = [
            float(max(p["max"][k] for p in positions) - min(p["min"][k] for p in positions))
            for k in range(3)
        ]
    except (struct.error, ValueError, KeyError, IndexError, TypeError, AttributeError):
        return None
    # Au-delà d'un kilomètre, le modèle est abîmé.
    return tailles if all(math.isfinite(t) and 0 <= t < 1000 for t in tailles) else None
