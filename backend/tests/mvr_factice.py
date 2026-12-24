"""Fabrique de petits plans MVR : aucun vrai plan n'est versionné."""

import io
import json
import struct
import zipfile
from xml.sax.saxutils import quoteattr

from app.services.mvr import SCENE


def glb(largeur: float, hauteur: float, profondeur: float = 0.08) -> bytes:
    """glTF binaire réduit à ce que l'API lit : la boîte englobante."""
    gltf = {
        "asset": {"version": "2.0"},
        "accessors": [{"min": [0, 0, 0], "max": [largeur, hauteur, profondeur]}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "nodes": [{"mesh": 0}],
    }
    brut = json.dumps(gltf).encode()
    brut += b" " * (-len(brut) % 4)
    entete = struct.pack("<4sII", b"glTF", 2, 20 + len(brut))
    return entete + struct.pack("<I4s", len(brut), b"JSON") + brut


def objet(
    balise: str,
    nom: str,
    uuid: str,
    pos: tuple[float, float, float] = (0, 0, 0),
    fichier: str | None = None,
    enfants: str = "",
) -> str:
    x, y, z = pos
    geometrie = (
        f'<Geometries><Geometry3D fileName="{fichier}"/></Geometries>' if fichier else ""
    )
    return (
        f'<{balise} name={quoteattr(nom)} uuid="{uuid}">'
        f"<Matrix>{{1,0,0}}{{0,1,0}}{{0,0,1}}{{{x},{y},{z}}}</Matrix>{geometrie}"
        f"<ChildList>{enfants}</ChildList></{balise}>"
    )


def mvr(*objets: str, fichiers: dict[str, bytes] | None = None, entete: str = "") -> bytes:
    scene = (
        f'<?xml version="1.0" encoding="UTF-8"?>{entete}'
        '<GeneralSceneDescription verMajor="1" verMinor="5" provider="Vectorworks" '
        'providerVersion="31.4"><Scene><Layers><Layer name="Calque-1" uuid="L"><ChildList>'
        f"{''.join(objets)}</ChildList></Layer></Layers></Scene></GeneralSceneDescription>"
    )
    return emballer({SCENE: scene.encode(), **(fichiers or {})})


def emballer(fichiers: dict[str, bytes]) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as z:
        for nom, contenu in fichiers.items():
            z.writestr(nom, contenu)
    return tampon.getvalue()
