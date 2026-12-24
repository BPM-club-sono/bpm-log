"""Lecture polie et bornée d'un site : https et ses seuls hôtes (redirections comprises),
une requête par seconde, taille et durée limitées, nouvel essai sur panne."""

import asyncio
import time
from urllib.parse import urljoin, urlsplit

import httpx

AGENT = "BPM-Log/1.0"
_PASSAGERS = {429, 500, 502, 503, 504}


class ErreurLecture(Exception):
    pass


class SiteInjoignable(ErreurLecture):
    """Panne réseau ou serveur, même après nouveaux essais."""


class PageAbsente(ErreurLecture):
    pass


class Client:
    def __init__(
        self,
        hotes: frozenset[str],
        transport: httpx.AsyncBaseTransport | None = None,
        intervalle: float = 1.0,
        attente: float = 5.0,
        essais: int = 3,
        taille_max: int = 5_000_000,
        delai: float = 30.0,
    ):
        self.hotes = hotes
        self.intervalle, self.attente, self.essais = intervalle, attente, essais
        self.taille_max, self.delai = taille_max, delai
        self._dernier = 0.0
        self._http = httpx.AsyncClient(
            transport=transport, headers={"User-Agent": AGENT}, timeout=delai
        )

    async def __aenter__(self) -> "Client":
        return self

    async def __aexit__(self, *exc) -> None:
        await self._http.aclose()

    def _verifier(self, url: str) -> None:
        morceaux = urlsplit(url)
        if (
            morceaux.scheme != "https"
            or morceaux.hostname not in self.hotes
            or morceaux.port not in (None, 443)
        ):
            raise ErreurLecture(f"Adresse refusée : {url[:200]}")

    async def _requete(self, url: str) -> tuple[int, str, str]:
        """(statut, corps, cible de la redirection)."""
        await asyncio.sleep(max(0.0, self._dernier + self.intervalle - time.monotonic()))
        self._dernier = time.monotonic()
        # Le délai d'httpx vaut par opération : celui-ci borne aussi un envoi au compte-gouttes.
        async with asyncio.timeout(self.delai):
            async with self._http.stream("GET", url) as reponse:
                if reponse.status_code != 200:
                    return reponse.status_code, "", reponse.headers.get("location", "")
                corps = bytearray()
                async for morceau in reponse.aiter_bytes():
                    corps += morceau
                    if len(corps) > self.taille_max:
                        raise ErreurLecture(f"Page trop grosse : {url}")
                return 200, corps.decode("utf-8", errors="replace"), ""

    async def lire(self, url: str) -> str:
        try:
            return await self._lire(url)
        except (httpx.InvalidURL, ValueError) as exc:
            # Une adresse tordue (redirection comprise) ne condamne que sa page.
            raise ErreurLecture(f"Adresse illisible : {url[:200]}") from exc

    async def _lire(self, url: str) -> str:
        essai, redirections = 0, 0
        while True:
            self._verifier(url)
            try:
                statut, corps, cible = await self._requete(url)
            except (httpx.HTTPError, TimeoutError) as exc:
                statut, motif = None, type(exc).__name__
            else:
                motif = f"HTTP {statut}"
            if statut == 200:
                return corps
            if statut in (301, 302, 303, 307, 308) and cible and redirections < 5:
                url, redirections = urljoin(url, cible), redirections + 1
                continue
            if statut in (404, 410):
                raise PageAbsente(f"Page absente : {url}")
            if statut is not None and statut not in _PASSAGERS:
                # 403 et consorts : le site nous refuse, insister n'y changerait rien.
                raise SiteInjoignable(f"Refusé ({motif}) : {url}")
            essai += 1
            if essai >= self.essais:
                raise SiteInjoignable(f"Injoignable ({motif}) : {url}")
            await asyncio.sleep(self.attente * essai)
