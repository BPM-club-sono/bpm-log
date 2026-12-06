"""Recherche texte insensible à la casse et aux accents, miroir de `frontend/src/lib/recherche.ts`.

Règle : texte et requête sont normalisés (diacritiques retirés, minuscules, œ→oe, æ→ae,
« × »→« x »). La requête est découpée en mots ; chaque mot doit apparaître dans au moins
un des champs. Requête vide = tout correspond.

Côté SQL : `unaccent(lower(col))` après `replace` des ligatures et de « × » (mêmes
substitutions que côté Python, donc la comparaison est symétrique).
"""

import re
import unicodedata

from sqlalchemy import ColumnElement, String, and_, cast, func, literal, or_

_SUBST = (("œ", "oe"), ("æ", "ae"), ("×", "x"))


def normaliser(s: str) -> str:
    s = s.lower()
    for a, b in _SUBST:
        s = s.replace(a, b)
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s).strip()


def _echapper(mot: str) -> str:
    return mot.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _sql_normalise(expr):
    expr = func.lower(expr)
    for a, b in _SUBST:
        expr = func.replace(expr, a, b)
    return func.unaccent(expr)


def filtre_recherche(q: str | None, *colonnes) -> ColumnElement[bool] | None:
    """Condition SQL de recherche, ou None si la requête est vide."""
    if not q:
        return None
    mots = normaliser(q).split()
    if not mots:
        return None
    return and_(
        *(
            or_(
                *(
                    _sql_normalise(cast(c, String)).like(
                        func.unaccent(literal(f"%{_echapper(m)}%")), escape="\\"
                    )
                    for c in colonnes
                )
            )
            for m in mots
        )
    )
