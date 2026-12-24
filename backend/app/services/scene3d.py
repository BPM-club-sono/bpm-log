"""La scène 3D d'un plan MVR, en un seul glTF binaire prêt à afficher.

Le navigateur ne lit jamais le MVR : tout passe par `services/mvr.py`, et il ne reçoit que
ce que ce module écrit, à savoir des triangles vérifiés, sans texture ni lien vers
l'extérieur. Une géométrie répétée n'y figure qu'une fois.

glTF : mètres, Y vers le haut. MVR et GDTF : Z vers le haut, en millimètres pour l'un, en
mètres pour l'autre.

Un fichier hostile se défend par sa taille : le travail est pris sur le budget du plan
(`mvr.Budget`) avant d'être fait, et une géométrie est écrite dans la sortie dès qu'elle est
lue, au lieu d'attendre en mémoire.
"""

import json
import math
import re
import struct
import zipfile
import zlib
from array import array
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from hashlib import blake2b
from typing import Any, Protocol
from xml.etree import ElementTree

from app.models.enums import GenreObjetPlan
from app.services.mvr import (
    COUT_FICHIER,
    COUT_OCTET_JSON,
    COUT_VISITE,
    IDENTITE,
    MAX_MATRICE,
    MAX_MODELES,
    MAX_POSITION,
    Budget,
    Matrice,
    Scene,
    TropLourd,
    composer,
    lire_entree,
    lire_json,
    lire_xml,
    ouvrir_archive,
    refuser_abime,
)

#: Bornes, là encore très au-dessus d'un vrai plan. Au-delà, les objets restants deviennent
#: des boîtes.
MAX_TRIANGLES = 5_000_000
MAX_MORCEAUX = 30_000
#: Un seul maillage : le trier ne rend pas la main au reste de l'API.
MAX_INDICES = 3_000_000
#: Géométrie de la scène produite, en octets.
MAX_SORTIE = 16_000_000
#: Un modèle 3D, une fiche GDTF, et la description que celle-ci contient.
MAX_GLB = 16_000_000
MAX_GDTF = 20_000_000
MAX_DESCRIPTION = 4_000_000
MAX_BALISES_GDTF = 100_000
MAX_FICHIERS_GDTF = 1_000
#: Nœuds d'un modèle, géométries d'un projecteur.
MAX_NOEUDS = 2_000
#: Coordonnée (m) au-delà de laquelle un modèle est abîmé.
MAX_COORDONNEE = 10_000

#: Ouvrir une fiche GDTF, en octets (voir `mvr.MAX_TRAVAIL`).
COUT_GDTF = 40_000

#: Côté (m) de la boîte qui remplace un objet sans modèle 3D lisible.
COTE_BOITE = 0.3

_ILLISIBLE = (
    struct.error,
    ValueError,  # dont MvrInvalide, TropLourd, JSON et UTF-8 faux
    KeyError,
    IndexError,
    TypeError,
    AttributeError,
    OverflowError,
    EOFError,
    OSError,
    RuntimeError,
    zipfile.BadZipFile,
    zlib.error,
    ElementTree.ParseError,
    RecursionError,  # derniers filets : les bornes passent avant
    MemoryError,
)

#: Matrice glTF, 16 nombres colonne par colonne.
Matrice4 = tuple[float, ...]
UNITE: Matrice4 = (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)


@dataclass(frozen=True)
class Modele3D:
    """Un modèle dont la géométrie est déjà dans la sortie."""

    #: Matrice et numéro de maillage de chaque morceau.
    morceaux: tuple[tuple[Matrice4, int], ...] = ()
    triangles: int = 0


VIDE = Modele3D()

#: Reçoit des sommets (x, y, z à la suite) et les indices de leurs triangles ; rend le numéro
#: du maillage écrit.
Ecrire = Callable[[array, array], int]


class _Objet(Protocol):
    uuid: str
    genre: GenreObjetPlan
    nom: str
    quantite: int


def construire(contenu: bytes, objets: Iterable[_Objet]) -> bytes:
    """glTF binaire du plan. Un nœud par objet, qui porte ce qu'en sait la base (`extras`).

    Lève `MvrInvalide` si le fichier lui-même ne se lit plus.
    """
    connus = {o.uuid: o for o in objets}
    sortie = _Sortie()
    with refuser_abime():
        scene = Scene(ouvrir_archive(contenu))
        modeles = _Modeles(scene, sortie.maillage)
        for uuid, noeud, matrice in scene.objets():
            objet = connus.get(uuid)
            if objet is None:
                continue
            morceaux = list(_morceaux(scene, modeles, noeud))
            boite = not morceaux or not sortie.accepte(morceaux)
            if boite:
                # Un décor vide ne manque à personne.
                if objet.genre is GenreObjetPlan.DECOR:
                    continue
                cube = _boite(COTE_BOITE, COTE_BOITE, COTE_BOITE, sortie.cube())
                morceaux = [(IDENTITE, cube)]
            sortie.objet(
                {
                    "uuid": uuid,
                    "genre": objet.genre.value,
                    "nom": objet.nom,
                    "quantite": objet.quantite,
                    "boite": boite,
                },
                (
                    (_multiplier(place, local), maillage)
                    for m, modele in morceaux
                    for place in (_vers_gltf(composer(matrice, m)),)
                    for local, maillage in modele.morceaux
                ),
            )
        # Ni l'arbre ni l'archive ne servent plus : la sortie va doubler de taille.
        del scene, modeles
        return sortie.octets()


def _morceaux(
    scene: Scene, modeles: "_Modeles", noeud: ElementTree.Element
) -> Iterator[tuple[Matrice, Modele3D]]:
    vide = True
    for nom, matrice in scene.modeles(noeud):
        modele = modeles.glb(nom)
        if modele.morceaux:
            vide = False
            yield matrice, modele
    # Un projecteur n'a pas de modèle dans le plan : le sien est dans sa fiche GDTF.
    if vide and (fiche := (noeud.findtext("GDTFSpec") or "")[:500].strip()):
        yield from modeles.gdtf(fiche, (noeud.findtext("GDTFMode") or "")[:500].strip())


# --- Matrices ----------------------------------------------------------------


def _vers_gltf(matrice: Matrice) -> Matrice4:
    """Place un modèle glTF (m, Y en haut) comme la matrice MVR (mm, Z en haut) le dit."""
    u, v, w, o = matrice
    # Des matrices finies peuvent déborder une fois composées ; NaN échoue aussi au test.
    if not all(abs(n) < MAX_POSITION for colonne in matrice for n in colonne):
        return UNITE
    return (
        *(u[0], u[2], -u[1], 0),
        *(w[0], w[2], -w[1], 0),
        *(-v[0], -v[2], v[1], 0),
        *(o[0] / 1000, o[2] / 1000, -o[1] / 1000, 1),
    )


def _multiplier(a: Matrice4, b: Matrice4) -> Matrice4:
    a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15 = a
    produit: list[float] = []
    for j in (0, 4, 8, 12):
        x, y, z, t = b[j : j + 4]
        produit += (
            round(a0 * x + a4 * y + a8 * z + a12 * t, 6),
            round(a1 * x + a5 * y + a9 * z + a13 * t, 6),
            round(a2 * x + a6 * y + a10 * z + a14 * t, 6),
            round(a3 * x + a7 * y + a11 * z + a15 * t, 6),
        )
    return tuple(produit)


def _matrice_gdtf(texte: str | None) -> Matrice:
    """`{…}{…}{…}{…}` : quatre lignes de quatre, la position (m) en dernière colonne."""
    n = [float(v) for v in re.split(r"[{},\s]+", (texte or "")[:MAX_MATRICE]) if v]
    if len(n) != 16 or not all(math.isfinite(v) for v in n):
        return IDENTITE
    u, v, w = ((n[k], n[4 + k], n[8 + k]) for k in range(3))
    return u, v, w, (n[3] * 1000, n[7] * 1000, n[11] * 1000)


def _boite(x: float, y: float, z: float, cube: int) -> Modele3D:
    """Boîte centrée ; `z` est la hauteur, comme dans MVR et GDTF."""
    matrice = (x, 0, 0, 0, 0, z, 0, 0, 0, 0, y, 0, 0, 0, 0, 1)
    return Modele3D(((matrice, cube),), len(_CUBE[1]) // 3)


_CUBE = (
    array("f", (c for x in (-0.5, 0.5) for y in (-0.5, 0.5) for z in (-0.5, 0.5)
                for c in (x, y, z))),
    array("I", (0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1,
                2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3)),
)  # fmt: skip


# --- Modèles du fichier --------------------------------------------------------


class _Modeles:
    """Modèles 3D d'un plan, lus une fois chacun, sur le budget du plan."""

    def __init__(self, scene: Scene, ecrire: Ecrire) -> None:
        self.archive = scene.archive
        self.budget = scene.budget
        self.ecrire = ecrire
        self._glb: dict[str, Modele3D] = {}
        self._gdtf: dict[tuple[str, str], list[tuple[Matrice, Modele3D]]] = {}

    def _lire(self, archive: zipfile.ZipFile, nom: str, maximum: int) -> bytes:
        self.budget.prendre(COUT_FICHIER + archive.getinfo(nom).file_size)
        return lire_entree(archive, nom, maximum)

    def _lire_glb(self, archive: zipfile.ZipFile, nom: str) -> Modele3D:
        return lire_glb(self._lire(archive, nom, MAX_GLB), self.budget, self.ecrire)

    def glb(self, nom: str) -> Modele3D:
        """Vide si le modèle manque, ne contient rien ou ne se lit pas."""
        if nom not in self._glb:
            try:
                self._glb[nom] = self._lire_glb(self.archive, nom)
            except _ILLISIBLE:
                self._glb[nom] = VIDE
        return self._glb[nom]

    def gdtf(self, fiche: str, mode: str) -> list[tuple[Matrice, Modele3D]]:
        cle = (fiche, mode)
        if cle not in self._gdtf:
            try:
                self._gdtf[cle] = self._lire_gdtf(fiche, mode)
            except _ILLISIBLE:
                self._gdtf[cle] = []
        return self._gdtf[cle]

    def _lire_gdtf(self, fiche: str, mode: str) -> list[tuple[Matrice, Modele3D]]:
        # Le plan cite la fiche avec ou sans son extension.
        nom = fiche if fiche.lower().endswith(".gdtf") else f"{fiche}.gdtf"
        self.budget.prendre(COUT_GDTF)
        archive = ouvrir_archive(
            self._lire(self.archive, nom, MAX_GDTF), MAX_FICHIERS_GDTF, MAX_FICHIERS_GDTF
        )
        self.budget.prendre(COUT_VISITE * len(archive.infolist()))
        description = lire_xml(
            archive, "description.xml", MAX_DESCRIPTION, MAX_BALISES_GDTF, self.budget
        )
        type_ = description.find("FixtureType")
        fichiers = {m.get("Name"): m for m in type_.iterfind("Models/Model")}
        racines = type_.findall("Geometries/*")
        racine = next(
            (m.get("Geometry") for m in type_.iterfind("DMXModes/DMXMode")
             if m.get("Name") == mode),
            None,
        )  # fmt: skip
        depart = [g for g in racines if g.get("Name") == racine][:1] or racines[:1]
        pile = [(iter(depart), IDENTITE)]
        modeles: dict[str | None, Modele3D] = {}
        morceaux: list[tuple[Matrice, Modele3D]] = []
        for _ in range(MAX_NOEUDS):
            while pile and (geometrie := next(pile[-1][0], None)) is None:
                pile.pop()
            if not pile or len(morceaux) == MAX_MODELES:
                break
            self.budget.prendre(COUT_VISITE)
            # Un faisceau n'est pas une pièce, et les pixels d'une barre y renvoient tous.
            if geometrie.tag in ("Beam", "GeometryReference"):
                continue
            matrice = composer(pile[-1][1], _matrice_gdtf(geometrie.get("Position")))
            modele = geometrie.get("Model")
            if modele in fichiers:
                if modele not in modeles:
                    modeles[modele] = self._modele_gdtf(archive, fichiers[modele])
                if modeles[modele].morceaux:
                    morceaux.append((matrice, modeles[modele]))
            pile.append((iter(geometrie), matrice))
        return morceaux

    def _modele_gdtf(self, archive: zipfile.ZipFile, modele: ElementTree.Element) -> Modele3D:
        """Le glTF du modèle ; à défaut (3DS, forme simple), une boîte à ses dimensions."""
        try:
            lu = self._lire_glb(archive, f"models/gltf/{modele.get('File') or ''}.glb")
            if lu.morceaux:
                return lu
        except _ILLISIBLE:
            pass
        x, y, z = (float(modele.get(c) or 0) for c in ("Length", "Width", "Height"))
        if not all(0 < c < 100 for c in (x, y, z)):
            return VIDE
        return _boite(x, y, z, self.ecrire(*_CUBE))


# --- Lecture d'un glTF binaire -------------------------------------------------


def lire_glb(octets: bytes, budget: Budget, ecrire: Ecrire) -> Modele3D:
    """Triangles d'un glTF binaire. Lève une des erreurs de `_ILLISIBLE` s'il est faux ou
    s'il compresse sa géométrie."""
    magie, version, _, longueur, bloc = struct.unpack_from("<4sIII4s", octets)
    if (magie, version, bloc) != (b"glTF", 2, b"JSON"):
        raise ValueError("Pas un glTF binaire.")
    budget.prendre(longueur * COUT_OCTET_JSON)
    gltf = lire_json(octets[20 : 20 + longueur])
    donnees = memoryview(b"")
    if len(octets) > 20 + longueur:
        n, bloc = struct.unpack_from("<I4s", octets, 20 + longueur)
        if bloc == b"BIN\0":
            donnees = memoryview(octets)[28 + longueur : 28 + longueur + n]

    noeuds = gltf.get("nodes", [])
    scenes = gltf.get("scenes")
    racines = scenes[gltf.get("scene", 0)].get("nodes", []) if scenes else range(len(noeuds))
    pile = [(iter(racines), UNITE)]
    vus: set[int] = set()
    ecrits: dict[int, tuple[int, int] | None] = {}
    morceaux: list[tuple[Matrice4, int]] = []
    triangles = 0
    for _ in range(MAX_NOEUDS):
        while pile and (i := next(pile[-1][0], None)) is None:
            pile.pop()
        if not pile:
            break
        # glTF veut un arbre : ni cycle, ni nœud à deux parents.
        if i in vus:
            raise ValueError("Nœud cité deux fois.")
        vus.add(i)
        budget.prendre(COUT_VISITE)
        noeud = noeuds[i]
        matrice = _multiplier(pile[-1][1], _matrice_noeud(noeud))
        if not all(abs(v) < MAX_COORDONNEE for v in matrice):
            raise ValueError("Matrice abîmée.")
        if (m := noeud.get("mesh")) is not None:
            if m not in ecrits:
                lu = _maillage(gltf, donnees, gltf["meshes"][m]["primitives"], budget)
                ecrits[m] = (ecrire(*lu), len(lu[1]) // 3) if lu else None
            if ecrits[m]:
                morceaux.append((matrice, ecrits[m][0]))
                triangles += ecrits[m][1]
        pile.append((iter(noeud.get("children", [])), matrice))
    return Modele3D(tuple(morceaux), triangles)


def _matrice_noeud(noeud: dict[str, Any]) -> Matrice4:
    if "matrix" in noeud:
        if len(noeud["matrix"]) != 16:
            raise ValueError("Matrice abîmée.")
        return tuple(float(v) for v in noeud["matrix"])
    x, y, z, w = noeud.get("rotation", (0, 0, 0, 1))
    a, b, c = noeud.get("scale", (1, 1, 1))
    tx, ty, tz = noeud.get("translation", (0, 0, 0))
    return (
        *(a * (1 - 2 * (y * y + z * z)), a * 2 * (x * y + z * w), a * 2 * (x * z - y * w), 0),
        *(b * 2 * (x * y - z * w), b * (1 - 2 * (x * x + z * z)), b * 2 * (y * z + x * w), 0),
        *(c * 2 * (x * z + y * w), c * 2 * (y * z - x * w), c * (1 - 2 * (x * x + y * y)), 0),
        *(tx, ty, tz, 1),
    )


def _maillage(
    gltf: Any, donnees: memoryview, primitives: list[Any], budget: Budget
) -> tuple[array, array] | None:
    """Un seul maillage pour toutes les matières : les normales se calculent à l'affichage,
    le reste ne sert pas."""
    positions, indices = array("f"), array("I")
    #: Premier sommet de chaque accesseur déjà copié : les matières partagent souvent les
    #: mêmes sommets.
    debuts: dict[int, int] = {}
    for p in primitives:
        # 4 : des triangles. Traits et points ne disent rien d'une pièce.
        if p.get("mode", 4) != 4:
            continue
        numero = p["attributes"]["POSITION"]
        if numero not in debuts:
            debuts[numero] = len(positions) // 3
            positions += _positions(gltf, donnees, numero, budget)
        debut = debuts[numero]
        n = gltf["accessors"][numero]["count"]
        if "indices" in p:
            lus = _indices(gltf, donnees, p["indices"], budget)
            if lus and max(lus) >= n:
                raise ValueError("Sommet hors du modèle.")
        else:
            budget.prendre(4 * n)
            lus = range(n)
        utiles = len(lus) // 3 * 3
        if len(indices) + utiles > MAX_INDICES:
            raise TropLourd("Maillage trop lourd.")
        indices.extend(array("I", map(debut.__add__, lus[:utiles])))
    if not indices:
        return None
    # Une somme n'est finie que si tout l'est ; un maximum, lui, peut ignorer un NaN.
    if not (math.isfinite(sum(positions)) and max(map(abs, positions)) < MAX_COORDONNEE):
        raise ValueError("Coordonnées abîmées.")
    return positions, indices


def _acces(
    gltf: Any, donnees: memoryview, numero: int, genre: str, tailles: dict[int, int]
) -> tuple[memoryview, int, int]:
    """Les octets d'un accesseur, vérifiés : (données, pas, type des composantes)."""
    accesseur = gltf["accessors"][numero]
    vue = gltf["bufferViews"][accesseur["bufferView"]]
    composante = accesseur["componentType"]
    taille = tailles[composante]
    if accesseur["type"] != genre or "sparse" in accesseur:
        raise ValueError("Géométrie non prise en charge.")
    # Le seul tampon lu est celui du fichier ; un autre serait à aller chercher ailleurs.
    if vue["buffer"] != 0 or "uri" in gltf["buffers"][0]:
        raise ValueError("Géométrie hors du fichier.")
    n = accesseur["count"]
    debuts = vue.get("byteOffset", 0), accesseur.get("byteOffset", 0)
    pas = vue.get("byteStride", taille)
    # Des entiers, et rien d'autre : un flottant (`1e999`) passerait les bornes.
    if not all(type(v) is int and v >= 0 for v in (n, *debuts, pas)) or pas < taille:
        raise ValueError("Accesseur abîmé.")
    debut = sum(debuts)
    fin = debut + (n - 1) * pas + taille if n else debut
    if fin > len(donnees):
        raise ValueError("Géométrie tronquée.")
    return donnees[debut:fin], pas, composante


def _positions(gltf: Any, donnees: memoryview, numero: int, budget: Budget) -> array:
    octets, pas, _ = _acces(gltf, donnees, numero, "VEC3", {5126: 12})
    budget.prendre(4 * len(octets))
    lus = array("f")
    if pas == 12:
        lus.frombytes(octets)
        return lus
    # Sommets entrelacés avec leurs normales : une tranche par axe.
    if pas % 4:
        raise ValueError("Pas non aligné.")
    lus.frombytes(octets)
    positions = array("f", bytes(12 * -(-len(octets) // pas)))
    for axe in range(3):
        positions[axe::3] = lus[axe :: pas // 4]
    return positions


def _indices(gltf: Any, donnees: memoryview, numero: int, budget: Budget) -> array:
    tailles = {5121: 1, 5123: 2, 5125: 4}
    octets, pas, composante = _acces(gltf, donnees, numero, "SCALAR", tailles)
    if pas != tailles[composante]:
        raise ValueError("Indices non contigus.")
    if len(octets) > pas * MAX_INDICES:
        raise TropLourd("Maillage trop lourd.")
    # Chaque indice est relu trois fois, quelle que soit sa taille.
    budget.prendre(8 * (len(octets) // pas))
    lus = array({5121: "B", 5123: "H", 5125: "I"}[composante])
    lus.frombytes(octets)
    return lus


# --- Écriture ------------------------------------------------------------------


def _json(valeur: Any) -> str:
    return json.dumps(valeur, separators=(",", ":"), ensure_ascii=False)


class _Sortie:
    """La scène en cours d'écriture. Tout y entre déjà sous sa forme finale."""

    def __init__(self) -> None:
        self.noeuds: list[str] = []
        self.racines: list[int] = []
        self.vues: list[str] = []
        self.accesseurs: list[str] = []
        self.tampon = bytearray()
        self.maillages: dict[bytes, int] = {}
        self.triangles = 0
        self.morceaux = 0

    def accepte(self, morceaux: list[tuple[Matrice, Modele3D]]) -> bool:
        """Compte ces morceaux, sauf si la scène deviendrait trop lourde à afficher."""
        n = self.morceaux + sum(len(modele.morceaux) for _, modele in morceaux)
        t = self.triangles + sum(modele.triangles for _, modele in morceaux)
        if n > MAX_MORCEAUX or t > MAX_TRIANGLES:
            return False
        self.morceaux, self.triangles = n, t
        return True

    def objet(self, extras: dict[str, Any], morceaux: Iterable[tuple[Matrice4, int]]) -> None:
        enfants = []
        for matrice, maillage in morceaux:
            enfants.append(len(self.noeuds))
            self.noeuds.append(_json({"mesh": maillage, "matrix": matrice}))
        self.racines.append(len(self.noeuds))
        self.noeuds.append(_json({"children": enfants, "extras": extras}))

    def cube(self) -> int:
        # Même pleine, la scène garde de quoi montrer les objets restants.
        return self.maillage(*_CUBE, maximum=2 * MAX_SORTIE)

    def maillage(
        self, positions: array, indices: array, maximum: int | None = None
    ) -> int:
        positions, indices = _souder(positions, indices)
        court = len(positions) // 3 <= 65_535
        if court:
            indices = array("H", indices)
        empreinte = blake2b(positions, digest_size=32)
        empreinte.update(b"H" if court else b"I")
        empreinte.update(indices)
        cle = empreinte.digest()
        if cle in self.maillages:
            return self.maillages[cle]
        ajout = 4 * len(positions) + indices.itemsize * len(indices)
        # Un maillage minuscule pèse surtout par ses lignes de JSON.
        if len(self.tampon) + ajout + 1_000 * len(self.maillages) > (maximum or MAX_SORTIE):
            raise TropLourd("Scène trop lourde.")
        self._vue(positions)
        axes = [positions[k::3] for k in range(3)]
        self._accesseur(
            componentType=5126,
            type="VEC3",
            count=len(axes[0]),
            min=[min(a) for a in axes],
            max=[max(a) for a in axes],
        )
        self._vue(indices)
        self._accesseur(
            componentType=5123 if court else 5125, type="SCALAR", count=len(indices)
        )
        self.maillages[cle] = len(self.maillages)
        return self.maillages[cle]

    def _vue(self, valeurs: array) -> None:
        taille = valeurs.itemsize * len(valeurs)
        self.vues.append(
            _json({"buffer": 0, "byteOffset": len(self.tampon), "byteLength": taille})
        )
        self.tampon += memoryview(valeurs).cast("B")
        self.tampon += bytes(-taille % 4)

    def _accesseur(self, **champs: Any) -> None:
        self.accesseurs.append(_json({"bufferView": len(self.vues) - 1, **champs}))

    def octets(self) -> bytes:
        parties = {"asset": '{"version":"2.0","generator":"BPM Log"}', "scene": "0"}
        # glTF interdit les listes vides.
        if self.racines:
            maillages = (
                f'{{"primitives":[{{"attributes":{{"POSITION":{2 * i}}},"indices":{2 * i + 1}}}]}}'
                for i in range(len(self.maillages))
            )
            parties |= {
                "scenes": f'[{{"nodes":{_json(self.racines)}}}]',
                "nodes": f"[{','.join(self.noeuds)}]",
                "meshes": f"[{','.join(maillages)}]",
                "accessors": f"[{','.join(self.accesseurs)}]",
                "bufferViews": f"[{','.join(self.vues)}]",
                "buffers": f'[{{"byteLength":{len(self.tampon)}}}]',
            }
        else:
            parties["scenes"] = "[{}]"
        texte = ("{" + ",".join(f'"{c}":{v}' for c, v in parties.items()) + "}").encode()
        texte += b" " * (-len(texte) % 4)
        blocs = [struct.pack("<I4s", len(texte), b"JSON"), texte]
        if self.racines:
            blocs += [struct.pack("<I4s", len(self.tampon), b"BIN\0"), self.tampon]
        total = 12 + sum(map(len, blocs))
        return b"".join([struct.pack("<4sII", b"glTF", 2, total), *blocs])


#: Au-delà, un maillage part tel quel : fondre ses sommets demande un objet par sommet.
MAX_SOUDURE = 65_535


def _souder(positions: array, indices: array) -> tuple[array, array]:
    """Confond les sommets au même endroit, que l'export dédouble pour leurs normales. La
    scène à télécharger en est deux à trois fois plus légère."""
    if len(positions) // 3 > MAX_SOUDURE:
        return positions, indices
    numeros: dict[bytes, int] = {}
    table = [
        numeros.setdefault(sommet, len(numeros))
        for (sommet,) in struct.iter_unpack("12s", memoryview(positions).cast("B"))
    ]
    soudes = array("f")
    soudes.frombytes(b"".join(numeros))
    return soudes, array("I", map(table.__getitem__, indices))
