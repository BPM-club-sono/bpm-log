"""Lecture d'un plan MVR (export Vectorworks) : quels objets, de quel genre, où.

Un MVR est un zip : `GeneralSceneDescription.xml` décrit la scène, à côté de modèles
3D (glTF) et de fiches de projecteurs (GDTF). Spécification : DIN SPEC 15801,
https://github.com/mvrdevelopment/spec. Rien n'est jamais extrait sur le disque.

Le fichier vient de l'extérieur : tailles bornées avant décompression, aucune
déclaration DOCTYPE admise (entités XML piégées). Un petit fichier peut aussi citer mille
fois la même chose, ou se citer lui-même : tout ce qui se répète est pris sur un `Budget`
commun au plan, et rien n'est mis en attente avant d'être visité.
"""

import functools
import io
import json
import math
import struct
import zipfile
import zlib
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any
from xml.etree import ElementTree

from app.models.enums import GenreObjetPlan
from app.services.recherche import normaliser

SCENE = "GeneralSceneDescription.xml"
TROP_DE_FICHIERS = "Plan MVR refusé : il contient trop de fichiers."
TROP_VOLUMINEUX = "Plan MVR trop volumineux une fois décompressé."
#: Bornes : très au-dessus d'un vrai plan, assez basses pour que le pire fichier se lise en
#: quelques secondes et 300 Mo (`tests/test_plan_hostile.py`).
MAX_FICHIERS = 5_000
#: La même chose avant d'ouvrir l'archive, en comptant aussi le contenu des fiches GDTF, qui
#: sont des zips dans le zip.
MAX_ENTREES = 50_000
MAX_DECOMPRESSE = 200_000_000
#: Le MVR lui-même, sorti du zip qui l'emballe.
MAX_MVR = 25_000_000
MAX_SCENE = 8_000_000
#: Balises, et à part attributs, d'un XML : un élément pèse en mémoire bien plus que son texte.
MAX_BALISES = 300_000
MAX_OBJETS = 10_000
#: Objets, groupes et tout ce que les calques contiennent.
MAX_NOEUDS = 40_000
#: Types d'objets différents : chacun est comparé à tout le catalogue des loueurs.
MAX_TYPES = 500
#: Modèles 3D d'un seul objet, symboles imbriqués compris.
MAX_MODELES = 200
#: En-tête JSON d'un modèle 3D.
MAX_JSON = 2_000_000
#: Texte d'une matrice : douze ou seize nombres.
MAX_MATRICE = 1_000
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


#: Travail admis pour un plan, et ce que coûte chaque chose, en octets simplement copiés.
MAX_TRAVAIL = 250_000_000
COUT_VISITE = 400
COUT_FICHIER = 4_000
COUT_OCTET_JSON = 5
COUT_BALISE = 100


class MvrInvalide(ValueError):
    """Le fichier n'est pas un plan lisible. Le message s'adresse à l'utilisateur."""


class TropLourd(ValueError):
    """Le budget du plan ne permet pas cette lecture : l'objet se passe de son modèle."""


class Budget:
    """Travail que la lecture d'un plan peut encore coûter, payé avant d'être fait. Une même
    donnée relue compte à chaque fois. Un refus ne coûte rien : le reste du plan garde ses
    chances."""

    def __init__(self, reste: int) -> None:
        self.reste = reste

    def prendre(self, n: int) -> None:
        if n > self.reste:
            raise TropLourd("Trop de géométrie.")
        self.reste -= n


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
    with refuser_abime():
        archive = ouvrir_archive(contenu)
        if SCENE not in archive.namelist():
            contenu = _mvr_emballe(archive)
            archive = ouvrir_archive(contenu)
        return _lire_scene(Scene(archive), contenu)


@contextmanager
def refuser_abime() -> Iterator[None]:
    """Un fichier abîmé, de quelque façon que ce soit, devient `MvrInvalide`."""
    try:
        yield
    except MvrInvalide:
        raise
    except (
        zipfile.BadZipFile,
        zlib.error,
        ElementTree.ParseError,
        UnicodeDecodeError,
        NotImplementedError,  # compression inconnue
        RuntimeError,  # archive chiffrée ; en dernier filet, RecursionError
        EOFError,
        ValueError,  # décalages faux dans le répertoire de l'archive
        KeyError,
        struct.error,
        OSError,
        MemoryError,  # dernier filet : les bornes passent avant
    ) as err:
        raise MvrInvalide("Plan MVR illisible ou abîmé : refais l'export.") from err


def ouvrir_archive(
    contenu: bytes, max_fichiers: int = MAX_FICHIERS, max_entrees: int = MAX_ENTREES
) -> zipfile.ZipFile:
    # `ZipFile` décrit toutes les entrées en mémoire dès l'ouverture : on les compte avant.
    if contenu.count(b"PK\1\2") > max_entrees:
        raise MvrInvalide(TROP_DE_FICHIERS)
    archive = zipfile.ZipFile(io.BytesIO(contenu))
    infos = archive.infolist()
    if len(infos) > max_fichiers:
        raise MvrInvalide(TROP_DE_FICHIERS)
    if sum(i.file_size for i in infos) > MAX_DECOMPRESSE:
        raise MvrInvalide(TROP_VOLUMINEUX)
    # zipfile décompresse bzip2 et LZMA sans borne, quelle que soit la taille annoncée.
    if any(i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) for i in infos):
        raise MvrInvalide(
            "Plan MVR refusé : compression non prise en charge. Refais le zip en "
            "compression standard (Deflate)."
        )
    return archive


def lire_entree(archive: zipfile.ZipFile, nom: str, maximum: int) -> bytes:
    """Contenu d'une entrée. `read()` sans taille décompresserait bien au-delà de celle
    annoncée avant de tronquer."""
    taille = archive.getinfo(nom).file_size
    if taille > maximum:
        raise MvrInvalide(TROP_VOLUMINEUX)
    with archive.open(nom) as f:
        return f.read(taille)


def _mvr_emballe(archive: zipfile.ZipFile) -> bytes:
    noms = [
        n
        for n in archive.namelist()
        if n.lower().endswith(".mvr") and not n.startswith("__MACOSX/")
    ]
    if len(noms) != 1:
        raise MvrInvalide("Ce fichier n'est pas un plan MVR.")
    return lire_entree(archive, noms[0], MAX_MVR)


class Scene:
    """La scène d'un plan, avec le budget de tout ce qu'on y lira."""

    def __init__(self, archive: zipfile.ZipFile) -> None:
        if SCENE not in archive.namelist():
            raise MvrInvalide("Ce fichier n'est pas un plan MVR.")
        self.archive = archive
        self.budget = Budget(MAX_TRAVAIL)
        self.racine = lire_xml(archive, SCENE, MAX_SCENE, MAX_BALISES)
        scene = self.racine.find("Scene")
        if scene is None:
            raise MvrInvalide("Ce plan MVR ne contient pas de scène.")
        self._calques = scene.findall("Layers/Layer")
        self._symboles = {s.get("uuid"): s for s in scene.iterfind("AUXData/Symdef")}
        self._contenus: dict[str | None, list[ElementTree.Element]] = {}

    def objets(self) -> Iterator[tuple[str, ElementTree.Element, Matrice]]:
        """Chaque objet avec son identifiant et sa matrice absolue, dans l'ordre du fichier."""
        vus: set[str] = set()
        libre = 0
        for noeud, matrice in _parcourir(self._calques):
            uuid = (noeud.get("uuid") or "")[:64].upper()[:64]
            # Sans identifiant unique, un objet ne se suit pas d'un export à l'autre.
            if not uuid or uuid in vus:
                libre = max(libre, len(vus))
                while (uuid := f"SANS-{libre}") in vus:
                    libre += 1
            vus.add(uuid)
            if len(vus) > MAX_OBJETS:
                raise MvrInvalide("Ce plan contient trop d'objets.")
            yield uuid, noeud, matrice

    def modeles(self, noeud: ElementTree.Element) -> Iterator[tuple[str, Matrice]]:
        """Fichiers 3D d'un objet, chacun avec sa matrice dans le repère de l'objet.

        S'arrête sans rien dire quand le budget est épuisé."""
        pile = [(iter(noeud.findall("Geometries/*")), IDENTITE)]
        for _ in range(MAX_MODELES):
            while pile and (geometrie := next(pile[-1][0], None)) is None:
                pile.pop()
            if not pile or self.budget.reste < COUT_VISITE:
                return
            self.budget.prendre(COUT_VISITE)
            # Rien d'autre qu'une matrice n'est attendu ici : inutile d'aller la chercher
            # au bout d'une longue liste, à chaque passage.
            texte = next((e.text for e in geometrie[:4] if e.tag == "Matrix"), None)
            matrice = composer(pile[-1][1], _matrice(texte))
            if geometrie.tag == "Geometry3D":
                yield geometrie.get("fileName") or "", matrice
            elif geometrie.tag == "Symbol":
                # Un symbole peut en contenir d'autres, et lui-même si le fichier est faux.
                pile.append((iter(self._contenu(geometrie.get("symdef"))), matrice))

    def _contenu(self, symdef: str | None) -> list[ElementTree.Element]:
        if symdef not in self._contenus:
            definition = self._symboles.get(symdef)
            self._contenus[symdef] = (
                [] if definition is None else definition.findall("ChildList/*")
            )
        return self._contenus[symdef]


def lire_xml(
    archive: zipfile.ZipFile,
    nom: str,
    max_octets: int,
    max_balises: int,
    budget: Budget | None = None,
) -> ElementTree.Element:
    octets = lire_entree(archive, nom, max_octets)
    balises, attributs = octets.count(b"<"), octets.count(b"=")
    if max(balises, attributs) > max_balises:
        raise MvrInvalide(TROP_VOLUMINEUX)
    if budget is not None:
        budget.prendre(len(octets) + COUT_BALISE * (balises + attributs))
    # La spécification impose l'UTF-8. Décoder d'abord évite qu'un autre encodage
    # cache un DOCTYPE à la vérification.
    octets.decode("utf-8")
    if b"<!DOCTYPE" in octets or b"<!ENTITY" in octets:
        raise MvrInvalide("Plan MVR refusé : il contient une déclaration DOCTYPE.")
    # Par petits bouts : l'analyse garde la main sur tout le process tant qu'elle tourne.
    analyseur = ElementTree.XMLParser(encoding="utf-8")
    vue = memoryview(octets)
    for i in range(0, len(vue), 65_536):
        analyseur.feed(vue[i : i + 65_536])
    return analyseur.close()


def _lire_scene(scene: Scene, contenu: bytes) -> PlanLu:
    noms = set(scene.archive.namelist())
    # Des milliers d'objets partagent le même modèle 3D : on ne le lit qu'une fois.
    taille = functools.cache(
        lambda nom: _taille_glb(scene.archive, nom, scene.budget) if nom in noms else None
    )
    objets = [_objet(noeud, uuid, m, taille, scene) for uuid, noeud, m in scene.objets()]
    if len({(o.genre, o.nom) for o in objets}) > MAX_TYPES:
        raise MvrInvalide("Ce plan contient trop de types d'objets différents.")
    source = " ".join(
        v[:120]
        for v in (scene.racine.get("provider"), scene.racine.get("providerVersion"))
        if v
    )
    return PlanLu(source=source[:120], objets=objets, contenu=contenu)


def _parcourir(
    calques: list[ElementTree.Element],
) -> Iterator[tuple[ElementTree.Element, Matrice]]:
    """Objets de la scène dans l'ordre du fichier, avec leur matrice absolue.

    Un groupe n'est pas du matériel : seul son contenu compte. Un projecteur ou un pont
    peut aussi porter des enfants. Itératif : l'imbrication vient du fichier.
    """
    pile = [(iter(calques), IDENTITE)]
    for _ in range(MAX_NOEUDS):
        while pile and (noeud := next(pile[-1][0], None)) is None:
            pile.pop()
        if not pile:
            return
        matrice = composer(pile[-1][1], _matrice(noeud.findtext("Matrix")))
        if noeud.tag in _BALISES:
            yield noeud, matrice
        pile.append((iter(noeud.findall("ChildList/*")), matrice))
    raise MvrInvalide("Ce plan contient trop d'objets.")


def _objet(
    noeud: ElementTree.Element,
    uuid: str,
    matrice: Matrice,
    taille: "Taille",
    scene: Scene,
) -> ObjetLu:
    nom = " ".join((noeud.get("name") or "")[:1_000].split())[:200]
    genre = _BALISES[noeud.tag] or _NOMS.get(normaliser(nom), GenreObjetPlan.AUTRE)
    quantite = 1
    if genre is GenreObjetPlan.ECRAN:
        quantite = _dalles(_dimensions(noeud, taille, scene))
    # Des matrices finies peuvent déborder une fois composées ; NaN échoue aussi au test.
    x, y, z = (v if abs(v) < MAX_POSITION else 0.0 for v in matrice[3])
    return ObjetLu(
        uuid=uuid, genre=genre, nom=nom or "Sans nom", quantite=quantite, x=x, y=y, z=z
    )


# --- Matrices ----------------------------------------------------------------


def _matrice(texte: str | None) -> Matrice:
    """`{u}{v}{w}{o}`, trois nombres par accolade. Absente ou illisible : identité."""
    if not texte or len(texte) > MAX_MATRICE:
        return IDENTITE
    try:
        n = [float(v) for v in texte.replace("}{", ",").strip(" {}\n\t").split(",")]
    except ValueError:
        return IDENTITE
    if len(n) != 12 or not all(math.isfinite(v) for v in n):
        return IDENTITE
    return ((n[0], n[1], n[2]), (n[3], n[4], n[5]), (n[6], n[7], n[8]), (n[9], n[10], n[11]))


def composer(parent: Matrice, enfant: Matrice) -> Matrice:
    if parent is IDENTITE:
        return enfant
    if enfant is IDENTITE:
        return parent
    (ux, uy, uz), (vx, vy, vz), (wx, wy, wz), (ox, oy, oz) = parent
    (ax, ay, az), (bx, by, bz), (cx, cy, cz), (px, py, pz) = enfant
    return (
        (ax * ux + ay * vx + az * wx, ax * uy + ay * vy + az * wy, ax * uz + ay * vz + az * wz),
        (bx * ux + by * vx + bz * wx, bx * uy + by * vy + bz * wy, bx * uz + by * vz + bz * wz),
        (cx * ux + cy * vx + cz * wx, cx * uy + cy * vy + cz * wy, cx * uz + cy * vz + cz * wz),
        (
            px * ux + py * vx + pz * wx + ox,
            px * uy + py * vy + pz * wy + oy,
            px * uz + py * vz + pz * wz + oz,
        ),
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
    noeud: ElementTree.Element, taille: Taille, scene: Scene
) -> list[float] | None:
    """Encombrement (m) d'un objet, lu dans ses modèles glTF. None s'il est illisible."""
    tailles = [t for nom, _ in scene.modeles(noeud) if (t := taille(nom)) is not None]
    # Le cadre et l'image d'un écran se superposent : le plus grand donne la taille.
    return [max(t[k] for t in tailles) for k in range(3)] if tailles else None


def lire_json(texte: bytes) -> Any:
    """JSON d'un glTF. `NaN` et `Infinity` n'en sont pas, mais Python les accepte : toute
    comparaison avec eux est fausse, une borne ne les arrête pas."""

    def refuser(constante: str) -> None:
        raise ValueError(f"{constante} dans un glTF.")

    if len(texte) > MAX_JSON:
        raise TropLourd("En-tête de modèle trop long.")
    return json.loads(texte, parse_constant=refuser)


def _taille_glb(archive: zipfile.ZipFile, nom: str, budget: Budget) -> list[float] | None:
    """Taille de la boîte englobante, d'après l'en-tête JSON du glTF binaire."""
    if not nom.lower().endswith(".glb"):
        return None
    try:
        budget.prendre(COUT_FICHIER)
        # Seul l'en-tête est décompressé, pas la géométrie.
        with archive.open(nom) as f:
            magie, _, _, longueur, bloc = struct.unpack("<4sIII4s", f.read(20))
            if magie != b"glTF" or bloc != b"JSON" or longueur > MAX_JSON:
                return None
            budget.prendre(longueur * COUT_OCTET_JSON)
            gltf = lire_json(f.read(longueur))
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
    except (
        struct.error,
        ValueError,
        KeyError,
        IndexError,
        TypeError,
        AttributeError,
        OverflowError,
        RecursionError,
    ):
        return None
    # Au-delà d'un kilomètre, le modèle est abîmé.
    return tailles if all(math.isfinite(t) and 0 <= t < 1000 for t in tailles) else None
