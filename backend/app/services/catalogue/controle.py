"""Contrôle quotidien : le site se lit-il encore ? Sans base de données.

    python -m app.services.catalogue.controle

Codes de sortie : 0 tout va bien, 10 forme changée, 20 site injoignable. (1 reste celui d'un
plantage.)
"""

import asyncio
import sys

from app.services.catalogue import LECTEURS
from app.services.catalogue.base import FormeInattendue, Lecteur
from app.services.catalogue.plan import lire_produits
from app.services.catalogue.reseau import Client, ErreurLecture, PageAbsente, SiteInjoignable

OK, FORME_CHANGEE, INJOIGNABLE = 0, 10, 20
PRODUITS_MINIMUM = 500

_LIBELLES = {"sous_titre": "sous-titre", "declinaisons": "déclinaisons"}


async def controler(lecteur: Lecteur, client: Client) -> tuple[int, list[str]]:
    """(code de sortie, une ligne par problème)."""
    problemes: list[str] = []
    try:
        try:
            entrees = await lire_produits(lecteur, client)
        except (FormeInattendue, PageAbsente) as exc:
            return FORME_CHANGEE, [f"- plan du site : {exc}"]
        if len(entrees) < PRODUITS_MINIMUM or not any(e.modifie_le for e in entrees):
            problemes.append(f"- plan du site : {len(entrees)} produits lisibles")
        for temoin in lecteur.temoins:
            try:
                fiche = lecteur.lire_fiche(await client.lire(temoin.url))
            except PageAbsente:
                problemes.append(f"- {temoin.url} : fiche témoin disparue")
                continue
            except FormeInattendue:
                problemes.append(f"- {temoin.url} : identifiant ou nom")
                continue
            manquants = [
                _LIBELLES.get(champ, champ)
                for champ in temoin.champs
                if not (
                    fiche.longueur and fiche.largeur and fiche.hauteur
                    if champ == "dimensions"
                    else getattr(fiche, champ)
                )
            ]
            if manquants:
                problemes.append(f"- {temoin.url} : {', '.join(manquants)}")
    except SiteInjoignable as exc:
        return INJOIGNABLE, [f"- {exc}"]
    except ErreurLecture as exc:
        problemes.append(f"- {exc}")
    return (FORME_CHANGEE if problemes else OK), problemes


async def main() -> int:
    code = OK
    for lecteur in LECTEURS.values():
        async with Client(lecteur.hotes) as client:
            resultat, problemes = await controler(lecteur, client)
        titre = {
            OK: "tout se lit",
            FORME_CHANGEE: "forme changée",
            INJOIGNABLE: "site injoignable",
        }[resultat]
        print(f"{lecteur.nom} : {titre}", *problemes, sep="\n")
        code = max(code, resultat)
    return code


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
