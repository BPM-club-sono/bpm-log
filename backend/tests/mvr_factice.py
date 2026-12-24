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


#: Un triangle par défaut : coins (m) en glTF, donc Y vers le haut.
TRIANGLE = ((0, 0, 0), (1, 0, 0), (0, 2, 0))


def glb_plein(
    sommets: tuple[tuple[float, float, float], ...] = TRIANGLE,
    indices: tuple[int, ...] = (0, 1, 2),
    noeuds: list[dict] | None = None,
    **extra: object,
) -> bytes:
    """glTF binaire complet, géométrie comprise. `extra` remplace des clés du JSON."""
    positions = b"".join(struct.pack("<3f", *s) for s in sommets)
    numeros = struct.pack(f"<{len(indices)}H", *indices)
    numeros += b"\0" * (-len(numeros) % 4)
    gltf = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": noeuds or [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "type": "VEC3",
                "count": len(sommets),
                "min": [min(s[k] for s in sommets) for k in range(3)],
                "max": [max(s[k] for s in sommets) for k in range(3)],
            },
            {
                "bufferView": 1,
                "componentType": 5123,
                "type": "SCALAR",
                "count": len(indices),
            },
        ],
        "bufferViews": [
            {"buffer": 0, "byteLength": len(positions)},
            {"buffer": 0, "byteOffset": len(positions), "byteLength": len(numeros)},
        ],
        "buffers": [{"byteLength": len(positions) + len(numeros)}],
        **extra,
    }
    brut = json.dumps(gltf).encode()
    brut += b" " * (-len(brut) % 4)
    blocs = struct.pack("<I4s", len(brut), b"JSON") + brut
    donnees = positions + numeros
    blocs += struct.pack("<I4s", len(donnees), b"BIN\0") + donnees
    return struct.pack("<4sII", b"glTF", 2, 12 + len(blocs)) + blocs
