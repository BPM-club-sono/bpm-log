# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

BPM Log is an **offline-first PWA** for managing BPM's equipment inventory ("parc matériel"): scanning items via QR/barcode, tracking repair tickets ("pannes"), running event allocations ("prestations"), and bulk/consumable stock. Field technicians use it on phones, often without connectivity, so the offline sync engine is the architectural heart of the system.

Monorepo: `backend/` (FastAPI + PostgreSQL) and `frontend/` (React PWA). The domain language is **French** — models, enums, routes, comments, and UI are all in French. Match this when writing code.

## Commands

### Backend (run from `backend/`, venv lives at repo-root `.venv/`)

```bash
../.venv/bin/pip install -e ".[dev]"          # install with dev deps
../.venv/bin/uvicorn app.main:app --reload    # run API → http://localhost:8000 (Swagger at /docs only if DEBUG=true)
../.venv/bin/python -m alembic upgrade head    # apply migrations (DB must be up)
../.venv/bin/python -m alembic revision --autogenerate -m "msg"   # new migration after model change
../.venv/bin/python -m app.seed --email admin@bpm.example --password "x"   # create initial Admin
../.venv/bin/python -m app.import_csv --api http://localhost:8000/api [--apply]   # import inventaire CSV via l'API (simulation sans --apply ; BPM_TOKEN = id_token)
../.venv/bin/pytest                            # run tests
../.venv/bin/pytest tests/test_smoke.py::test_health_ok   # single test
../.venv/bin/ruff check .                       # lint (line-length 100, rules E/F/I/UP/B)
```

Tests require a reachable PostgreSQL at the `DATABASE_URL` (default `localhost:5432`). Start it with `docker compose up -d db` from the repo root. `conftest.py` sets `DEBUG=true` and temp `PHOTOS_DIR` / `PLANS_DIR` **before** importing the app — settings are `lru_cache`d at import, so env must be set first.

### Frontend (run from `frontend/`)

```bash
npm run dev         # Vite dev server → http://localhost:5173 (proxies /api → localhost:8000)
npm run build       # tsc -b + vite build (PWA service worker generated here)
npm run lint        # eslint
npm run typecheck   # tsc --noEmit
npm run test        # vitest run
npm run test:watch  # vitest watch
npm run e2e         # Playwright e2e (needs Postgres on localhost:5432, i.e. `docker compose up -d db`)
npm run e2e -- pannes   # single spec file
npm run e2e:ui      # Playwright UI mode (debug, time-travel)
```

**E2E (Playwright)** — `frontend/e2e/`, config `frontend/playwright.config.ts`. A run is fully self-contained: it starts a fake OIDC issuer (`e2e/support/oidc-server.mjs`, replaces authentik), an API on a **throwaway DB** recreated each run (`e2e/support/start-api.sh`: migrate + seed one Admin), and a **production build** served by `vite preview` (real service worker, real offline behaviour). The backend has no test mode: it verifies the fake issuer's tokens exactly like authentik's, via `OIDC_ISSUER`/`OIDC_JWKS_URL`. Ports and DB name are derived from the checkout path, so it runs in a worktree without `worktree-stack.sh` and without touching 5173/8000.

Writing tests: import `test`/`expect` from `e2e/fixtures.ts`. The page starts logged in as Admin (`test.use({ membre: "x@e2e.example" })` → provisioned Staff, `membre: null` → logged out; use `.example` emails, `.test` is rejected by email-validator). The `api` fixture is an authenticated client to set up/verify data; create per-test data with `creerEquipement()` (unique names) — never rely on shared state, tests run in parallel. Offline: `context.setOffline(true/false)` drives the real sync queue.

### Full stack via Docker (from repo root)

```bash
cp .env.example .env
docker compose up -d           # db + adminer (:8081) + api (:8000) + frontend (:80)
```

The API container runs migrations automatically on start (`backend/entrypoint.sh` → `alembic upgrade head`). `docker-compose.prod.yml` is the production setup: db + api + frontend only, the frontend published on `127.0.0.1:8082` behind the VM's **host nginx** (TLS via certbot) — see `docs/authentik-sso.md`. Deploy on the VM with `sudo /opt/bpm-log/scripts/deploy-prod.sh` (pre-deploy backup → `git pull` → rebuild → wait healthy); it also installs the nightly DB backup timer (`deploy/systemd/bpm-log-backup.*` → `/var/backups/bpm-log`, 30-day retention).

### Stack par worktree (tests en parallèle)

Dans un worktree git, ne jamais utiliser `docker compose up` ni supposer les ports 5173/8000 (ils appartiennent au checkout principal). Chaque worktree a son stack isolé :

```bash
scripts/worktree-stack.sh up      # db+api docker isolés (ports dynamiques) + vite dev ; clone la DB de dev
scripts/worktree-stack.sh down    # détruit le stack du worktree courant (down --all : tous + orphelins)
scripts/worktree-stack.sh status  # liste les stacks actifs
```

`up` écrit **`.stack.json`** à la racine du worktree avec `front_url` / `api_url` : c'est là qu'il faut lire les URLs à tester. La DB du worktree est un clone de la DB de dev (`bpm_log_db` doit tourner), par-dessus lequel l'entrypoint applique les migrations du worktree ; elle est jetable (`down` la détruit).

## Architecture

### Offline-first sync — the core invariant

The client never writes domain state directly via REST. Instead, every mutation from the field is recorded as an **event** in an IndexedDB queue (Dexie, `frontend/src/lib/db.ts` → `sync_queue`) and replayed to the server through a single endpoint: `POST /api/sync/batch`.

- **Client** ([syncEngine.ts](frontend/src/lib/syncEngine.ts)): `enqueue(type, payload)` appends an event with a client-generated `uuid_client` and `offline_created_at`. A background flusher (online-event + 30s poll, exponential backoff to 5min) drains the queue in **chronological order**, batched (50). Nothing is ever lost: items are either `applied` (purged) or returned as `conflicts` (kept with `last_error` for user arbitration on the `/conflits` page). Ticket photos are stored as blobs and uploaded separately *after* their ticket syncs.
- **Server** ([sync.py](backend/app/routers/sync.py)): replays each event in `offline_created_at` order, each inside a `begin_nested()` savepoint so one bad item doesn't poison the batch. **Idempotency** is keyed on `uuid_client` — every handler first checks whether a row with that uuid already exists (in `logs_scans` or the target table) and returns early on replay. A business-rule failure raises `_Conflict` (returned to client); any other exception is caught and also returned as a conflict — an item is *never* silently dropped.

Event types (`SyncItemType`): `ticket_reparation`, `log_scan`, `presta_check`, `quantite_delta`, each with a handler in `_HANDLERS`. `vrac_delta` and `conso_delta` are the pre-merge names of `quantite_delta`: phones may still hold some in their queue, so the server keeps accepting them (same handler).

**Design rule for stock/quantities: store deltas, not absolutes.** The current quantity of a counted item is `Σ deltas` over append-only `MouvementQuantite` rows, starting quantity included, never clamped at zero (clamping would make the result depend on arrival order). Deltas are commutative, so out-of-order offline replay is always correct. Preserve this — don't introduce absolute-value writes for quantities synced offline.

When adding a new offline action: add the type to `SyncItemType` (db.ts), write an idempotent `_apply_*` handler keyed on `uuid_client`, and register it in `_HANDLERS`.

### Backend layout (`backend/app/`)

`main.py` (app, CORS, router wiring, `/health`, static photo mount at `/api/photos`, scheduler lifespan) · `config.py` (pydantic-settings, env-driven) · `database.py` (async engine/session) · `deps.py` (`DbSession`, `CurrentUser`) · `models/` (SQLAlchemy 2 async ORM in `db_models.py`, business enums in `enums.py` mirroring PG ENUMs) · `schemas/` (Pydantic I/O) · `routers/` (one per domain) · `security/` (OIDC id_token verification, RBAC) · `services/` (web-push, APScheduler) · `alembic/versions/` (hand-maintained migrations).

- **Auth**: OIDC via authentik — the API issues no tokens. `CurrentUser` verifies the authentik `id_token` (signature via JWKS, plus `iss`/`aud`/`exp`, in `security/oidc.py`), finds the `Membre` by the `email` claim, **provisions one as `Staff` if unknown**, and refuses if the linked `UserAuth.is_active` is false. See [docs/authentik-sso.md](docs/authentik-sso.md).
- **RBAC** ([rbac.py](backend/app/security/rbac.py)): `require_role(...)` dependency; `RequireAdmin/RequireStaff/RequireTech` shortcuts. **Admin implicitly passes every role check.** Roles: Admin, Staff, Tech.
- **Units and counted items**: there is one kind of equipment. By default it is a unit (its `Modele` groups identical ones). If it has an `EquipmentQuantite` row (1:1 on `equipment_id`: optional expected number, alert threshold, unit label), it is counted instead: no model, not a flight, allocated by number. Everything about it goes through `services/quantites.py`. `EquipmentLocation` (rented) is the other 1:1 extension. See [docs/adr/0003-quantite-unique.md](docs/adr/0003-quantite-unique.md).
- **Vectorworks plans**: a prestation can hold one MVR export (`services/mvr.py` reads it, `services/plan_mvr.py` matches it against the Parc, routes in `routers/plans.py`). A plan never changes allocations by itself; only `POST …/plan/ajout` adds units, BPM-owned ones only. Object types map to a `Modele` by rule, or by a remembered choice (`correspondances_plan`, shared by all plans). Each type is split between BPM (first) and a supplier (`services/repartition.py`); `services/propositions.py` ranks catalogue references as sure or probable. The chosen model and reference are remembered for all plans, the split belongs to the prestation. `services/demande.py` derives the quote request per supplier (copied or printed, never sent by the app, never stored). Speakers in a plan are indicative and never matched. The 3D structure (`services/scene3d.py`, `features/prestations/structure/`) is a glTF built by the API; three.js stays in the `moteur3d` chunk, outside the precache, and `/plan/scene` stays outside the `/api/` runtime cache. Plan files are untrusted: anything a file can repeat is paid from `mvr.Budget` before the work is done (`tests/test_plan_hostile.py`). Online-only, like all preparation. Desktop-only (≥ 1024 px, `useOrdinateur`): on a phone the prestation shows no link to it and `/prestations/:id/plan` only says to open it on a computer.
- **Supplier catalogues**: `services/catalogue/` copies a rental company's public product pages (one reader per site, `impact` first) into `articles_fournisseur` / `declinaisons_article`, apart from the Parc. Off by default (`CATALOGUE_SYNC`): Impact's legal notice requires written consent. A sync never deletes (`retire_le`) and never changes a `Modele`; `references_fournisseur` links the two. `python -m app.services.catalogue.controle` checks daily in CI (repo variable `CONTROLE_CATALOGUE`) that the site still reads.
- **Data model authority**: `MCD.dbml` at the repo root is the canonical entity-relationship spec; `docs/plan-initial.md` is the original product/architecture plan (sync scenarios A/B/C referenced in code comments live there) — a **historical document**, accurate on the data model and sync design, outdated on auth and roadmap. **Keep `MCD.dbml` up to date**: whenever you change the data model (new/renamed tables, columns, enums, or relationships in `db_models.py` / migrations), update `MCD.dbml` in the same change so it stays an accurate, reviewable mirror of the schema — it's the reference used during code review.

### Frontend layout (`frontend/src/`)

- `app/` — `AppRouter` (route table, **all pages lazy-loaded** for per-route code-splitting cached by the SW), `AppLayout`, `AuthContext`, `ProtectedRoute`.
- `features/<domain>/` — page components (auth, catalog, equipment, prestations, pannes, scan, labels, fournisseurs, profile, sync).
- `features/materiel/` — **everything that lists equipment is built from here**, whatever the screen: `LigneMateriel` (the row), `LigneEquipement` (a row for one record), `ListeFiches` (records stacked by model and supplier), `Groupes` (one section per category), `BarreMateriel` + `MenuMateriel` + `useFiltresMateriel` (search and filters, kept in the URL). Stacking rule: `empiler`. Don't write another row, filter menu or grouping: extend these.
- `lib/` — `api.ts` (fetch wrapper, silent-renew retry on 401), `oidc.ts` (`oidc-client-ts` UserManager, code+PKCE), `syncEngine.ts`, `db.ts` (Dexie schema), `push.ts`, `useSync.ts`, `types.ts`. Path alias `@/` → `src/`.
- `shared/` — reusable UI (Button, LienBouton, Icon, Badge/StatusBadge, Puce, LigneLien, Champ, Quantite, Feuille, TabBar, Toast, OfflineIndicator). Deep pages start with `Entete` (back link, title, action on the title line); quantities use `Quantite` (fixed 132 px `− n +`, so columns line up).
- Width: screens are a phone-wide column, even on a computer. In `AppRouter`, `handle: LARGE` gives a route the full width (the quote request); `handle: PLEIN` also gives it the full height, shared between areas that scroll (`/prestations/:id/plan`). The route then lays itself out with `lg:`.
- `theme.css` — the only place colours are defined (dark by default, `data-theme="clair"` for light). Tailwind's palette is **replaced**: use `bg-surface`, `text-fg-muted`, `bg-danger-soft text-danger-fg`…, never a hard-coded colour.
- Motion: tokens in `theme.css`, a few classes in `index.css`, `lib/mouvement.ts` for JS. Animate only `transform`/`opacity`, never move a control in use, keep reduced motion working. Rules and inventory: [docs/mouvement.md](docs/mouvement.md).
- `fonts/` — self-hosted fonts, required offline. New icon: add its name to `fonts/icones.txt`, then run `python3 scripts/icones.py` (a unit test fails if one is missing).
- Navigation: five tabs, one per domain. Every new route must belong to one (`shared/onglets.ts`, checked by a unit test). Rationale and test results: [docs/navigation.md](docs/navigation.md).
- PWA via `vite-plugin-pwa` (autoUpdate). `/api/*` uses NetworkFirst (5s timeout) runtime caching; `push-sw.js` is imported into the generated service worker for web-push.

All API access goes through `api()` in [api.ts](frontend/src/lib/api.ts) — it injects the authentik `id_token` as bearer and retries once after a silent renew on 401. Don't call `fetch` directly for API routes.

### Vérification navigateur

Après une modification frontend significative (nouvelle page, changement de flux, refonte de composant — pas pour un ajustement de style trivial) : **ajouter ou mettre à jour un test e2e** dans `frontend/e2e/` couvrant le parcours, puis lancer `npm run e2e` et inclure le résultat dans le rapport final. Tout flux terrain qui passe par la file de sync doit avoir son cas hors ligne (`context.setOffline`).

Le subagent `ui-tester` (chrome-devtools MCP) reste disponible pour une exploration visuelle ponctuelle (`/uitest <flux>`), mais il n'est plus systématique et ne remplace pas un test e2e.
