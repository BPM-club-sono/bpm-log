#!/usr/bin/env python3
"""Génère la police d'icônes embarquée (Material Symbols Outlined, réduite).

L'app doit afficher ses icônes hors ligne : la police est donc servie avec elle,
limitée aux glyphes listés dans src/fonts/icones.txt.

Pour ajouter une icône : l'écrire dans icones.txt, puis lancer depuis frontend/
    pip install fonttools brotli
    python3 scripts/icones.py
"""

import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

PAQUET = "material-symbols@0.49.0"
FONTS = Path(__file__).resolve().parent.parent / "src/fonts"


def ligatures(font: TTFont) -> dict[str, str]:
    """Nom d'icône → glyphe, lu dans la table des ligatures."""
    lettre = {g: chr(c) for c, g in font.getBestCmap().items() if c < 128}
    noms: dict[str, str] = {}
    for lookup in font["GSUB"].table.LookupList.Lookup:
        for st in lookup.SubTable:
            st = getattr(st, "ExtSubTable", st)
            for premier, ligs in getattr(st, "ligatures", {}).items():
                for lig in ligs:
                    nom = "".join(lettre.get(g, "?") for g in [premier, *lig.Component])
                    noms[nom] = lig.LigGlyph
    return noms


def main() -> None:
    voulues = (FONTS / "icones.txt").read_text().split()
    with tempfile.TemporaryDirectory() as tmp:
        if len(sys.argv) > 1:
            source = Path(sys.argv[1])
        else:
            subprocess.run(["npm", "pack", PAQUET], cwd=tmp, check=True, capture_output=True)
            membre = "package/material-symbols-outlined.woff2"
            with tarfile.open(next(Path(tmp).glob("*.tgz"))) as archive:
                archive.extract(membre, tmp, filter="data")
            source = Path(tmp) / membre
        font = TTFont(source)

    noms = ligatures(font)
    inconnues = [n for n in voulues if n not in noms]
    if inconnues:
        sys.exit(f"Icônes inconnues de Material Symbols : {', '.join(inconnues)}")

    cmap = font.getBestCmap()
    glyphes = {noms[n] for n in voulues} | {cmap[ord(c)] for n in voulues for c in n}
    options = subset.Options(layout_features=["*"], layout_closure=False, flavor="woff2")
    outil = subset.Subsetter(options)
    outil.populate(glyphs=sorted(glyphes))
    outil.subset(font)
    # Seul l'axe FILL varie dans l'app (onglet actif).
    font = instancer.instantiateVariableFont(font, {"wght": 400, "GRAD": 0, "opsz": 24})
    cible = FONTS / "material-symbols-bpm.woff2"
    subset.save_font(font, str(cible), options)
    print(f"{len(voulues)} icônes, {cible.stat().st_size // 1024} Ko")


if __name__ == "__main__":
    main()
