"""Catalogues en ligne des fournisseurs. Un site de plus = un lecteur de plus, inscrit ici.

Ce paquet n'importe pas la base : le contrôle quotidien (controle.py) tourne sans elle.
"""

from app.services.catalogue.base import Lecteur
from app.services.catalogue.impact import LecteurImpact

LECTEURS: dict[str, Lecteur] = {lecteur.cle: lecteur for lecteur in (LecteurImpact(),)}
