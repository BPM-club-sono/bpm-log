"""Faux site de fournisseur : des pages inventées, à la structure de celles d'Impact."""

import httpx

from app.services.catalogue.reseau import Client

SITE = "https://impact-even.com"


def url(slug: str) -> str:
    return f"{SITE}/produits/{slug}/"


def fiche(
    ref: int = 101,
    nom: str | None = "Poutre Fictive",
    *,
    marque: str | None = "Marque Test",
    sous_titre: str | None = "pièce inventée",
    description: str = "• Alliage imaginaire<br />\n• Couleur : aucune",
    infos: str = "• Dimensions extérieures : 500 x 400 x 287 mm<br />\n• Poids : 5,83 kg",
    slug: str = "x",
) -> str:
    titre = f"<h1>{nom}</h1>" if nom else ""
    lien = f'<span> | <a href="{SITE}/marques/test/">{marque}</a></span>' if marque else ""
    sous = f'<div class="p-sub-desc">{sous_titre}</div>' if sous_titre else ""
    return f"""<!DOCTYPE html>
<html><head><link rel="canonical" href="{SITE}/produits/{slug}/"></head>
<body class="single single-produits postid-{ref} autre">
<header><a href="{SITE}/les-produits/menu/">Menu</a></header>
<div class="p-main-title">{titre}{lien}</div>
{sous}
<div class="p-desc"><div class="p-title">Descriptif</div>
<div class="p-content-desc"><p>{description}</p><noscript><img src="x"></noscript></div></div>
<div class="p-content-infos-utiles"><p>{infos}</p></div>
<div class="breadcrumbs"><a href="/">accueil</a> &gt;
<a href="{SITE}/les-produits/">Les produits</a> &gt;
<a href="{SITE}/les-produits/structures/">Structures</a> &gt;
<a href="{SITE}/les-produits/structures/#_serie">Série d’essai</a> &gt; <span>{nom}</span></div>
<div class="content-product"><div class="return">
<a href="{SITE}/les-produits/structures/">Retourner à la liste</a></div></div>
</body></html>"""


def _urlset(entrees: dict[str, str]) -> str:
    urls = "".join(
        f"<url><loc>{u}</loc><lastmod>{date}</lastmod></url>" for u, date in entrees.items()
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>'
    )


class SiteFactice(httpx.AsyncBaseTransport):
    """`produits` : slug -> (date de modification, page ou statut HTTP)."""

    def __init__(self, produits: dict[str, tuple[str, str | int]] | None = None):
        self.produits = produits or {}
        self.pages: dict[str, str | int] = {}
        self.demandes: list[str] = []
        self.en_panne = False

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        adresse = str(request.url)
        self.demandes.append(adresse)
        if self.en_panne:
            raise httpx.ConnectError("coupure simulée", request=request)
        contenu = self.pages.get(adresse)
        if contenu is None and adresse.endswith("sitemap_index.xml"):
            contenu = (
                '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                f"<sitemap><loc>{SITE}/page-sitemap.xml</loc></sitemap>"
                f"<sitemap><loc>{SITE}/products-sitemap.xml</loc></sitemap></sitemapindex>"
            )
        elif contenu is None and adresse.endswith("products-sitemap.xml"):
            liste = {f"{SITE}/produits/": "2026-01-01T00:00:00+00:00"}
            liste |= {url(slug): date for slug, (date, _) in self.produits.items()}
            contenu = _urlset(liste)
        elif contenu is None:
            contenu = next(
                (page for slug, (_, page) in self.produits.items() if url(slug) == adresse), 404
            )
        if isinstance(contenu, int):
            return httpx.Response(contenu)
        return httpx.Response(200, text=contenu)

    def client(self, hotes: frozenset[str]) -> Client:
        return Client(hotes, transport=self, intervalle=0, attente=0)

    def fiches_lues(self) -> list[str]:
        return [a for a in self.demandes if "/produits/" in a]
