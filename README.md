# FITYES — Partner Dashboard

Dashboard for the FITYES partner team. FITYES is a gym franchise: it **finds and rents commercial properties for its franchise partners** and guides each partner from property search through financing, conversion and opening to live operation. Every partner has one project in the Asana portfolio *Alle Partner*. The dashboard mirrors that portfolio (read-only) and shows it as:

| Page | Route | What it shows |
|---|---|---|
| **Overview** | `/` | Partner pipeline: partners per phase, property funnel, overdue tasks ("Needs attention"), tasks waiting on partners, upcoming openings, recent comments, rent (signed leases per month/year and €/m², pipeline and in-negotiation rent, conversion costs, rent-free months) |
| **Projects** | `/listings` | One project per partner, as cards (search, phase chips, pages), each with its rent: the signed lease, or the range of the candidate spaces. A project opens `/listings/{gid}`: details, rent, then buttons **Properties · Deals · Communications · Location** with that project's data. A second view lists every property (candidate space) |
| **Deals** | `/deals` | Each partner's Asana project as a board, grouped like the Asana board views, with a task popup |
| **Communications** | `/communications` | Comments on partner tasks, as conversations per task (read-only; replies happen in Asana) |
| **Locations** | `/market` | Rent per m² and 7/10/15-min catchment by federal state, cluster and city; rent vs catchment chart |
| **Partners** | `/partners` | The partner list (Excel import). A partner opens `/partners/{id}`: contact data, completeness, and their Asana project (matched by name) with the same four buttons |

Long lists are paginated with one shared component (`components/ui/Pagination.tsx`). All pages share one rule for what counts as a property (`app/services/partner_properties.is_property`), so their numbers agree. The top-bar bell shows overdue partner tasks and opens the Overview's *Needs attention* list.

The older brokerage modules (listings for sale, deal pipeline, market snapshots) are still in the backend and database, but no page shows them any more, except individual deal pages (`/deals/{id}`).

- **Bilingual UI (DE / EN)**: the switch is in the top bar, German is the default, and the choice is remembered. Numbers, currency and dates follow the selected locale (`1.250.000 €` vs `€1,250,000`).
- **Listing photos**: 37 real German buildings and plots from Wikimedia Commons (category *Quality images*, CC BY / CC BY-SA). They're stored in `frontend/public/listings/` as 480px card and 800px detail versions. The property drawer shows the author and license, and the full list is in `public/listings/CREDITS.md`.
- **Sound**: one soft, synthesized click for every button, link and tab, plus success and error chimes. There's a mute toggle in the top bar.

| Layer    | Stack |
|----------|-------|
| Backend  | Python 3.11 · FastAPI · SQLAlchemy 2.0 · Alembic · psycopg 3 · Pydantic v2 |
| Frontend | React 19 · TypeScript · Vite · Tailwind CSS v4 · TanStack Query · Framer Motion · Recharts |
| Database | PostgreSQL (Aiven). All tables live in an isolated `realestate` schema |

## Quick start

### 1. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
copy .env.example .env               # then set DATABASE_URL
.\.venv\Scripts\alembic upgrade head # creates schema "realestate" + tables
.\.venv\Scripts\python -m scripts.seed           # German demo data (--reset to re-seed)
.\.venv\Scripts\python -m scripts.seed --add 100 # append 100 more listings + deals
.\.venv\Scripts\uvicorn app.main:app --reload --port 8010
```

The API docs are at http://localhost:8010/docs.

### 2. Frontend

```powershell
cd frontend
npm install
copy .env.example .env   # backend URL, dev host/port
npm run dev              # http://localhost:5173 (proxies /api to API_PROXY_TARGET)
```

Frontend settings live in `frontend/.env`:

| Variable | Default | Purpose |
|---|---|---|
| `API_PROXY_TARGET` | `http://127.0.0.1:8010` | Backend the dev/preview server forwards `/api` to |
| `VITE_API_URL` | *(empty)* | Call the API directly at this URL instead of via the proxy; add the frontend's origin to the backend's `CORS_ORIGINS` |
| `DEV_HOST` | `localhost` | Dev server host (`0.0.0.0` to open it on your network) |
| `DEV_PORT` | `5173` | Dev server port |

### 3. Asana partner data (all partner pages)

The Deals page shows **Partner projects**: the tasks of every project in the Asana portfolio *Alle Partner* (one project per partner), shown as a board. The brokerage deal pipeline board was removed from the UI; individual deal pages (`/deals/{id}`) and the deal API are unchanged.

- **Filter and open:** choose a partner from the searchable filter (default: all partners) and an area tab (*Dein Start, Immobilie, Finanzierung & Leasing…*). Click a card to see the task details in a popup. Filters and the open task are kept in the URL, so you can bookmark or share a view.
- **Columns come from Asana:** a tab groups its tasks by the matching `Status - <area>` field, in the option order and colours set in Asana. Older projects fall back to `Art` / `Status - Aufgabe` / sections. A status added or renamed in Asana appears after the next sync, with no code change. Any enum field, the section or the partner can also be chosen under *Group by*.
- **Sample data:** with *Sample data* on, the board shows 10 made-up partners built from both Asana templates (`app/sample/asana_partners_sample.json`).
- **German / English:** Asana content is written in German. In English, fields, statuses, areas, sections and template tasks are translated by the glossary in `frontend/src/features/deals/partners/glossary.ts`. It applies to the sample and the real data alike. Names, places and free text stay as written in Asana. To translate a new Asana term, add one line there.

The data is a **read-only mirror** of Asana, saved as **JSON only**: nothing goes into the database. Asana stays the place to edit tasks, and every task links back to it. To connect the mirror:

1. Create a Personal Access Token in Asana: profile picture → **Settings** → **Apps** → **View developer console** → **Create new token**.
2. Add it to `backend/.env`, never to the frontend `.env`:

   | Variable | Default | Purpose |
   |---|---|---|
   | `ASANA_TOKEN` | *(empty = sync off)* | Personal Access Token; it acts as the Asana user who created it |
   | `ASANA_PORTFOLIO_GID` | `1212655076806480` | The *Alle Partner* portfolio |
   | `ASANA_WEBHOOK_URL` | *(empty = no webhooks)* | Public **https** address of the API as Asana reaches it, without `/api/v1`, e.g. `https://dashboard.example.com` |
   | `ASANA_WEBHOOK_KEY` | *(empty = receiver off)* | Random string that is part of the webhook address. Same value on the server and wherever you run the script. Generate: `python -c "import secrets; print(secrets.token_urlsafe(24))"` |
   | `ASANA_DATA_FILE` | `data/asana_partners.json` | Where the synced data is saved (relative to `backend/`) |
   | `ASANA_SYNC_MINUTES` | `0` | Optional full re-pull on a timer while the API runs; not needed with webhooks |

3. Start the API so it is reachable at `ASANA_WEBHOOK_URL`, then run **one script**, once:

   ```powershell
   .\.venv\Scripts\python -m scripts.sync_asana
   ```

   It pulls everything, then registers the webhooks: one on the portfolio and one per partner project. Asana checks each address before it accepts it (handshake), which is why the API must be running. If you pull on your laptop and the API runs on a server, use `--pull-only`, copy `backend/data/asana_partners.json` to the server's `backend/data/`, then run `--webhooks-only`.

**Live updates (webhooks).** After the first pull, Asana pushes every change to `POST /api/v1/asana/webhook/{ASANA_WEBHOOK_KEY}/{resource}` (public, no sign-in; every event is checked against the HMAC signature agreed in the handshake, stored in `backend/data/asana_webhooks.json`). The API answers at once and, a few seconds later, applies the batch: a change anywhere in a partner project re-reads that project (details, fields, task list), a new or edited comment reads that comment, a project added to the portfolio is read in full and gets its own webhook, a removed one is dropped. The JSON file is rewritten in one step, as in a full pull. If the API was down for more than a day, Asana gives up on the webhooks; check with `--list` and repair with the plain command again (it re-pulls and only adds the webhooks that are missing). `--remove` deletes them. The **Sync with Asana** button still runs a full pull on demand.

A sync downloads every project, task and custom-field definition first, then writes `backend/data/asana_partners.json` in one step. If a sync fails, the previous file stays in place. The board loads that file into memory and reloads it when it changes. The file holds real partner names and contacts, so `backend/data/` is git-ignored. Regenerate the sample file with `python -m scripts.sample_partner_board`.

**Comments** (shown on the *Communications* page and in the task popup) are synced too: the comments on each task (Asana stories of type `comment_added`), saved in the same JSON file and the same single write. Asana has no bulk endpoint for them, so each task costs one request (`GET /tasks/{gid}/stories`). The first sync therefore asks about every task (about 12,000 requests for ~120 partners, sent 6 at a time and paused together when Asana answers 429), which takes several minutes. Later syncs are incremental: a task whose `modified_at` hasn't changed since the previous file keeps its stored comments (a new comment bumps `modified_at`), so only new or changed tasks are asked again, usually a few dozen. A task that sits in several partner projects is fetched once. Deleting a comment also bumps `modified_at`; editing one may not, so `sync(full_comments=True)` re-reads all of them when needed. Comments are read-only here: replies are written in Asana.

### Tests

```powershell
cd backend
.\.venv\Scripts\python -m pytest -q    # runs against a throw-away SQLite DB
```

## Project structure

```
backend/
  app/
    core/        settings, domain errors, UTC time helpers
    db/          engine + session dependency
    models/      SQLAlchemy entities + enums
    schemas/     Pydantic request/response contracts
    services/    business logic & queries (deal rules, finance math, analytics)
    api/v1/      thin FastAPI routers
    main.py      app factory, middleware, error mapping
  alembic/       migrations (scoped to the app schema)
  scripts/seed.py
  tests/
frontend/src/
  api/           typed fetch client, API types, React Query hooks
  components/    layout (TopNav, SubBar), UI primitives, charts
  features/      desk · listings · deals · market · agents
  lib/           formatting, finance (mirrors backend), stage metadata
```

## Internationalisation

- Dictionaries: `frontend/src/i18n/en.ts` (source of truth) and `de.ts` (typed as `Record<MessageKey, string>`, so a missing German key fails the build).
- Server data is never sent as pre-rendered English sentences. Activities carry a structured `payload`, checklist items carry a `code`, and API errors return `code` + `params`. The UI renders each of them in the active language (`i18n/domain.ts`).
- User content (listing titles and descriptions) stays in the language it was entered in.

## Key behaviours

- **Deal pipeline**: Lead → Viewing → Offer → Notary contract → Closing → Closed (or Lost). Each stage has a checklist. `POST /deals/{id}/advance` returns **409** while items are open. Advancing to Under contract marks the listing *pending*, and closing marks it *sold*.
- **Offer builder**: sliders re-rate the offer price, mortgage, and commission client-side (`lib/finance.ts` mirrors `services/finance.py`). Saving creates a new offer version only when terms actually change, and offers lock once a deal reaches closing.
- **Market**: monthly snapshots per neighborhood power the trend charts and the scorecard (YoY, €/m², days on market, months of supply).
- **Safety**: migrations and the seed `--reset` only touch the `realestate` schema, so other tables in the same database are never inspected or modified.

## API overview (`/api/v1`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | liveness + DB ping |
| GET | `/meta/counts` | nav badges |
| GET | `/dashboard/summary`, `/dashboard/pipeline` | KPIs, stage totals |
| GET | `/market/trends?neighborhood=&months=` | monthly time series |
| GET | `/market/neighborhoods` | scorecard |
| GET/POST | `/properties` | filter, sort, paginate / create |
| GET/PATCH | `/properties/{id}` | detail / reprice, change status |
| GET | `/deals?stage=&q=` | pipeline list |
| GET | `/deals/{id}` | full deal + offer breakdown |
| PUT | `/deals/{id}/offer` | save offer terms (versioned) |
| POST | `/deals/{id}/advance`, `/deals/{id}/lost` | stage transitions |
| PATCH | `/deals/{id}/checklist/{item}` | resolve / reopen item |
| GET | `/agents`, `/activities` | leaderboard, activity feed |
