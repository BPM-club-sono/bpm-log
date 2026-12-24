"""Liste des produits annoncés par le plan d'un site."""

from app.services.catalogue.base import EntreePlan, Lecteur
from app.services.catalogue.reseau import Client


async def lire_produits(lecteur: Lecteur, client: Client) -> list[EntreePlan]:
    entrees: dict[str, EntreePlan] = {}
    for adresse in lecteur.plans_produits(await client.lire(lecteur.index_url)):
        for entree in lecteur.lire_plan(await client.lire(adresse)):
            entrees[entree.url] = entree
    return list(entrees.values())
