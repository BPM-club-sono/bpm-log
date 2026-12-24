"""Courses autour du plan MVR, à deux connexions : interblocage et fichiers orphelins.

Contrairement aux autres tests, les données sont commitées (deux transactions doivent se
voir), puis effacées.
"""

import asyncio
import uuid
from pathlib import Path

import httpx
import pytest
from conftest import make_equipment
from fastapi import Request
from mvr_factice import mvr, objet
from sqlalchemy import delete, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.main import app
from app.models import AllocationPresta, Equipment, Membre, Modele, Prestation
from app.models.enums import RoleMembre, TypePrestation
from app.services.prestation_statut import recalculer_statut
from app.services.unites_modele import verrouiller


class Banc:
    """Une prestation, un modèle à deux unités, et l'API avec une session par requête.

    Une requête portant l'en-tête `x-pause` s'arrête juste avant son premier commit
    qui écrit : un autre ne fait que rendre la connexion.
    """

    def __init__(self) -> None:
        self.engine = create_async_engine(settings.database_url, poolclass=NullPool)
        self.session = async_sessionmaker(self.engine, expire_on_commit=False)
        self.au_commit = asyncio.Event()
        self.reprendre = asyncio.Event()

    async def _get_db(self, request: Request):
        async with self.session() as db:
            if "x-pause" in request.headers:
                commit = db.commit

                async def commit_retenu():
                    ecrit = "SELECT pg_current_xact_id_if_assigned() IS NOT NULL"
                    if await db.scalar(text(ecrit)):
                        self.au_commit.set()
                        await self.reprendre.wait()
                    await commit()

                db.commit = commit_retenu
            yield db

    async def __aenter__(self) -> "Banc":
        async with self.session() as db:
            self.membre = Membre(
                email=f"course-{uuid.uuid4().hex[:8]}@bpm.example", role=RoleMembre.STAFF
            )
            self.nom = f"Pont {uuid.uuid4().hex[:8]}"
            modele = Modele(nom=self.nom)
            presta = Prestation(nom="Course", type=TypePrestation.INTERNE)
            db.add_all([self.membre, modele, presta])
            await db.flush()
            self.modele_id, self.presta_id = modele.id, presta.id
            self.unites = [
                (await make_equipment(db, f"{self.nom} {i}", modele_id=modele.id)).id
                for i in range(2)
            ]
            await db.commit()
        app.dependency_overrides[get_db] = self._get_db
        app.dependency_overrides[get_current_user] = lambda: self.membre
        self.api = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test/api"
        )
        return self

    async def __aexit__(self, *exc) -> None:
        self.reprendre.set()
        await self.api.aclose()
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)
        async with self.session() as db:
            for requete in (
                delete(AllocationPresta).where(AllocationPresta.presta_id == self.presta_id),
                delete(Prestation).where(Prestation.id == self.presta_id),
                delete(Equipment).where(Equipment.id.in_(self.unites)),
                delete(Modele).where(Modele.id == self.modele_id),
                delete(Membre).where(Membre.id == self.membre.id),
            ):
                await db.execute(requete)
            await db.commit()
        await self.engine.dispose()

    @property
    def url(self) -> str:
        return f"prestations/{self.presta_id}/plan"

    async def deposer(self, **kw) -> httpx.Response:
        contenu = mvr(objet("Truss", self.nom, "A"), objet("Truss", self.nom, "B"))
        return await self.api.put(self.url, files={"fichier": ("p.mvr", contenu)}, **kw)

    async def attendre_blocage(self, tache: asyncio.Task) -> None:
        """Jusqu'à ce que `tache` attende un verrou, ou soit finie."""
        requete = text(
            "SELECT count(*) FROM pg_stat_activity "
            "WHERE datname = current_database() AND wait_event_type = 'Lock'"
        )
        async with asyncio.timeout(10), self.engine.connect() as conn:
            conn = await conn.execution_options(isolation_level="AUTOCOMMIT")
            while not tache.done() and not await conn.scalar(requete):
                await asyncio.sleep(0.01)


async def test_choix_simultanes_sur_un_type_sans_erreur():
    """L'un retient, l'autre efface : la ligne peut disparaître entre deux instructions."""
    async with Banc() as banc:
        assert (await banc.deposer()).status_code == 200

        async def choisir(ignorer: bool) -> int:
            corps = {"genre": "pont", "nom": banc.nom, "ignorer": ignorer}
            return (await banc.api.put(f"{banc.url}/correspondances", json=corps)).status_code

        try:
            for _ in range(8):
                codes = await asyncio.gather(*(choisir(i % 2 == 0) for i in range(12)))
                assert set(codes) == {200}
        finally:
            await choisir(False)


def _fichiers() -> set[Path]:
    return set(Path(settings.plans_dir).glob("*"))


async def test_ajout_du_plan_et_plus_ne_s_interbloquent_pas():
    async with Banc() as banc:
        assert (await banc.deposer()).status_code == 200
        async with banc.session() as db:
            # Le « + » : verrou du modèle, puis l'allocation et le statut de la prestation.
            await verrouiller(db, [banc.modele_id])
            ajout = asyncio.create_task(banc.api.post(f"{banc.url}/ajout"))
            await banc.attendre_blocage(ajout)
            presta = await db.get(Prestation, banc.presta_id)
            db.add(AllocationPresta(presta_id=presta.id, equipment_id=banc.unites[0]))
            async with asyncio.timeout(10):
                await recalculer_statut(db, presta)
                await db.commit()
        r = await ajout
        assert r.status_code == 200, r.text
        assert r.json()["ajoutes"] == 1


@pytest.mark.parametrize("route", ["", "/plan"], ids=["prestation", "plan"])
async def test_supprimer_pendant_un_depot_ne_laisse_pas_de_fichier(route):
    async with Banc() as banc:
        avant = _fichiers()
        assert (await banc.deposer()).status_code == 200
        depot = asyncio.create_task(banc.deposer(headers={"x-pause": "1"}))
        async with asyncio.timeout(10):
            await banc.au_commit.wait()
        retrait = asyncio.create_task(banc.api.delete(f"prestations/{banc.presta_id}{route}"))
        await banc.attendre_blocage(retrait)
        banc.reprendre.set()
        assert (await depot).status_code == 200
        assert (await retrait).status_code == 204
        assert _fichiers() == avant


async def test_deposer_sur_une_prestation_en_cours_de_suppression():
    async with Banc() as banc:
        avant = _fichiers()
        retrait = asyncio.create_task(
            banc.api.delete(f"prestations/{banc.presta_id}", headers={"x-pause": "1"})
        )
        async with asyncio.timeout(10):
            await banc.au_commit.wait()
        depot = asyncio.create_task(banc.deposer())
        await banc.attendre_blocage(depot)
        banc.reprendre.set()
        assert (await retrait).status_code == 204
        assert (await depot).status_code == 404
        assert _fichiers() == avant
