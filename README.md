# ZTransit Tamil Nadu — Public Transport Assistant

**Z3Connect Internship Product Development Assignment**

---

## 1. Project Overview

**ZTransit Tamil Nadu** is a full-stack, multi-city public transport assistant scoped strictly to **Tamil Nadu, India** (starting with **Chennai** and architected for **Coimbatore, Madurai, Tiruchirappalli, Salem, Tirunelveli, Erode, Vellore, Thoothukudi, and Thanjavur**). Unlike consumer apps that simulate bus icons from static timetables, ZTransit enforces a strict **Three-Tier Provenance Model** (`Scheduled`, `Estimated`, `Live`, or `Unavailable`) and **honest city coverage statuses** (`Fully available`, `Partially available`, `Schedule data available`, `Integration pending`, `Not yet supported`).

---

## 2. Problem Statement

Urban bus commuters in Chennai and comparable Indian cities face:
1. **Opaque Route & Stop Discovery:** Complex route codes (`21G`, `29A`, `570`), colloquial stop aliases (`CMBT` ↔ `Koyambedu`), and directional road-side poles.
2. **Difficult Multi-Leg Planning:** No clear visibility into 1–2 transfer connections, inter-stop walking distances, and realistic transfer buffers.
3. **Schedule Uncertainty:** Unclear first/last bus timings and weekday vs. weekend service calendars.
4. **Misleading "Fake Live" Tracking:** Apps extrapolating static timetables onto moving map pins when agencies publish no live GPS feed.

---

## 3. Objectives

1. Search for bus routes by number or corridor (`4,611` MTC routes).
2. Discover nearby bus stops with PostGIS distance & serving routes (`5,580` Chennai stops).
3. Search A-to-B journeys between two locations (`0–2` transfers).
4. View verified bus schedules, operating days, and ordered stop sequences (`47,047` trips, `1,360,443` `stop_times`).
5. Calculate journey duration ranges, walking distances, and transfer buffers (`>= 5 min`).
6. Display live bus locations **only** when genuine agency telemetry exists (honestly reporting `Unavailable` for Chennai MTC today).

---

## 4. Main Features

- **Home & Journey Search:** Autocomplete (`local_stop` + Photon/Nominatim), GPS Current Location, Swap button, Recent Searches (`localStorage`), `Depart At` / `Arrive By`, and `Max Transfers (0–2)`.
- **Multi-Criteria RAPTOR Engine:** Ranks itineraries by **Fastest**, **Fewest Transfers**, or **Least Walking** in `~257 ms` warm query time.
- **Interactive Vector Map:** MapLibre GL JS + OpenFreeMap (`tiles.openfreemap.org`) with GPU-accelerated GeoJSON stop circle layers, solid bus routes, dashed walking paths, and route overlay search.
- **Schedule & Route Inspector:** Direction `0`/`1` toggle, ordered stop lists, active weekday/weekend calendars, and full stop-time tables.
- **Capability-Gated Live Tracking:** Pluggable GTFS-RT adapter enforcing `<= 90s` (`live`), `91–300s` (`stale`), and `> 300s` (suppressed) SLAs—disabled by default for Chennai (`501 / Unavailable`).

---

## 5. Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, TypeScript, Tailwind CSS, React Router, MapLibre GL JS, Lucide Icons, Vite |
| **Backend** | Node.js 24, Express.js, TypeScript (Modular Monolith), Zod, Pino, `lru-cache`, `express-rate-limit`, Helmet |
| **Database** | PostgreSQL 16 + PostGIS 3.4 + `pg_trgm` (Dockerized) |
| **Data Engineering** | Python 3.11 GTFS Validator & Atomic PostgreSQL `COPY` Importer |
| **External Services** | Nominatim (OSM), Photon (OSM), HeiGIT OpenRouteService, OpenFreeMap, ChennaiGTFS / Mobility Database Catalog |
| **Testing** | Vitest, Supertest, Postman (`ZTransit API Testing`) |

---

## 6. Architecture Diagram

```mermaid
flowchart TB
    Client["React + TypeScript + Tailwind + MapLibre GL JS"] -->|"HTTPS /api/*"| Express["Node.js + Express Modular Monolith"]
    Client -->|"Vector Tiles (No API Key)"| OpenFreeMap["OpenFreeMap CDN"]

    subgraph BackendModules["Backend Modular Monolith (8 Services)"]
        Routes["Route Service"]
        Stops["Stop Service"]
        Sched["Schedule Service"]
        Journey["Journey Service (RAPTOR)"]
        Geo["Geocoding Service"]
        Walk["Routing Service"]
        Track["Tracking Service (Gated)"]
        Ext["External Integration Layer"]
    end

    Express --> BackendModules
    Routes & Stops & Sched & Journey --> PG[("PostgreSQL 16 + PostGIS 3.4")]
    Geo & Walk & Track --> Ext
    Ext -->|"1 RPS Mutex"| Nominatim["Nominatim"]
    Ext -->|"Proximity Bias"| Photon["Photon"]
    Ext -->|"Daily Quota + Fallback"| ORS["HeiGIT OpenRouteService"]
```

---

## 7. System Workflow

1. **Offline Data Ingestion:** `validate_gtfs.py` verifies `mtc-gtfs.zip` bounds, monotonic stop times, and duplicates; `import_gtfs.py` atomically loads `stops`, `routes`, `trips`, `stop_times`, `calendars`, and `3,934` `route_patterns` into PostGIS.
2. **Startup Warmup:** `apps/api/src/server.ts` hydrates the city `TimetableSnapshot` (`Int32Array` stop-times) into memory.
3. **User Search → Result:**
   - User types origin/destination → `LocationInput` debounces `300 ms` → `/api/geocoding/search` merges PostGIS stops + Photon/Nominatim.
   - Submitting journey → `/api/journeys/search` runs multi-criteria **RAPTOR** across `0–2` transfers (`>= 5 min` buffer), refines walk legs via `RoutingService` (ORS or `1.35x` heuristic fallback), tags `Scheduled` / `Estimated` provenance, and renders itineraries + MapLibre overlays.

---

## 8. API Integrations

Detailed 12-point documentation (official docs, auth, captured payloads, rate limits, error handling, ODbL/MIT attribution, freshness) is in **[Third-Party API Integrations](docs/phase-11/01-api-integrations-documentation.md)**.

| Service | Purpose | Auth / Key | Rate Limit / Quota |
| --- | --- | --- | --- |
| **Nominatim** | Forward & Reverse Geocoding | `ZTRANSIT_USER_AGENT` header | `1 req/sec` (mutex enforced) |
| **Photon** | Proximity-biased autocomplete | None | Fair use (demo); self-host for prod |
| **HeiGIT ORS** | Pedestrian walking routes | `ORS_API_KEY` (optional) | `2,000 req/day` (heuristic fallback if unset) |
| **OpenFreeMap** | Vector base map tiles | None | Unlimited map views; ODbL attribution |
| **GTFS-RT** | Live vehicle positions | Agency-dependent | Disabled for Chennai (`live_available: false`) |

---

## 9. Database Design

- **Schema:** [`db/migrations/001_init_postgis_schema.sql`](db/migrations/001_init_postgis_schema.sql), [`db/migrations/002_tamil_nadu_multicity.sql`](db/migrations/002_tamil_nadu_multicity.sql), [`db/migrations/003_tamil_nadu_city_coverage.sql`](db/migrations/003_tamil_nadu_city_coverage.sql)
- **Seed Metadata:** [`db/seeds/001_seed_chennai_metadata.sql`](db/seeds/001_seed_chennai_metadata.sql), [`db/seeds/002_seed_tamil_nadu_metadata.sql`](db/seeds/002_seed_tamil_nadu_metadata.sql), [`db/seeds/003_seed_tamil_nadu_cities_catalog.sql`](db/seeds/003_seed_tamil_nadu_cities_catalog.sql), [`db/seeds/004_tamil_nadu_data_sources.sql`](db/seeds/004_tamil_nadu_data_sources.sql)
- **Sample Queries:** [`db/queries/sample_queries.sql`](db/queries/sample_queries.sql)
- **Core Entities:** `states` (`TN`), `cities`, `city_hubs`, `transport_modes`, `data_sources`, `dataset_imports`, `agencies` (operators), `stops` (`GEOGRAPHY(Point, 4326)` + GIST index), `stop_aliases`, `routes`, `calendars`, `calendar_dates`, `shapes`, `trips`, `stop_times`, `frequencies`, `route_patterns`, `fare_attributes`, `fare_rules`, and gated `vehicle_positions` / `service_alerts`.

---

## 10. Installation Instructions

Full guide: **[Installation & Deployment Guide](docs/phase-11/02-installation-and-deployment-guide.md)**.

```powershell
# 1. Install dependencies & build shared types
npm install
npm --workspace=packages/shared run build

# 2. Start PostgreSQL + PostGIS
docker compose up -d postgres

# 3. Download/validate & import Chennai GTFS
python poc\validate_apis.py
python -m venv scripts\gtfs-ingest\.venv
scripts\gtfs-ingest\.venv\Scripts\python.exe -m pip install "psycopg[binary]"
$env:DATABASE_URL="postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit"
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai --source chennai-mtc-community-gtfs --version mtc-gtfs-0.1
```

---

## 11. Environment Setup

```powershell
Copy-Item apps\api\.env.example apps\api\.env
```
Key variables in [`apps/api/.env.example`](apps/api/.env.example): `DATABASE_URL`, `PORT`, `CORS_ORIGIN`, `ZTRANSIT_USER_AGENT`, `ORS_API_KEY` (optional), `EXTERNAL_API_TIMEOUT_MS`. **Never commit `.env` files.**

---

## 12. How to Run Frontend and Backend

```powershell
# Terminal 1: Backend API (http://127.0.0.1:3000)
npm run dev:api

# Terminal 2: React Frontend (http://localhost:5173)
npm run dev:web
```

---

## 13. API Endpoint Documentation

Full API reference and city onboarding guide: **[Tamil Nadu City Onboarding & API Guide](docs/phase-6/02-tamil-nadu-city-onboarding-and-api-guide.md)**.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | DB/PostGIS connectivity, loaded counts, per-city live tracking capability flags |
| `GET` | `/api/cities` | List Tamil Nadu cities with district, `coverage_status`, `is_active`, hubs, and operators |
| `GET` | `/api/cities/:cityId` & `/operators` | City configuration, transit hubs, and registered transport operators |
| `GET` | `/api/routes?city=chennai&q=21G` | Search transit routes by code, corridor, or `agencyId` |
| `GET` | `/api/routes/:id?city=chennai` | Directional route patterns, ordered stops, fallback geometry |
| `GET` | `/api/stops?city=chennai&q=Periyamedu` | Search stops by name or alias |
| `GET` | `/api/stops/nearby?lat=13.0827&lon=80.2707&radius=600` | PostGIS nearby stops sorted by meter distance + serving routes |
| `GET` | `/api/journeys/search` | Multi-criteria RAPTOR A-to-B planning (`departTime`, `arriveTime`, `sortBy`, `maxTransfers`) |
| `GET` | `/api/schedules/:tripId` & `/api/schedules/route/:routeId` | Ordered `stop_times`, active calendar days, and route departures |
| `GET` | `/api/geocoding/search` & `/api/geocoding/reverse` | Local stop + Photon/Nominatim geocoding |
| `GET` | `/api/directions/walk` | HeiGIT ORS walking route or heuristic fallback |
| `GET` | `/api/vehicles` & `/api/vehicles/:id/location` | Capability-gated live GPS (`live_available: false` / `501` for Chennai) |

---

## 14. Screenshots & Evidence

Live verification evidence and API response captures:
- **PoC & Live Validation Evidence:** [`poc/output/validation_results.json`](poc/output/validation_results.json) & [`poc/output/poc_endpoint_samples.json`](poc/output/poc_endpoint_samples.json)
- **GTFS Audit Evidence:** [`scripts/gtfs-ingest/output/mtc_validation_report.json`](scripts/gtfs-ingest/output/mtc_validation_report.json) & [`mtc_dry_run.json`](scripts/gtfs-ingest/output/mtc_dry_run.json)
- **Frontend Verification Checklist (8 Screens):** [`docs/phase-8/01-frontend-setup-and-verification.md`](docs/phase-8/01-frontend-setup-and-verification.md)

---

## 15. Testing Instructions

```powershell
# Typecheck all workspaces
npm run typecheck

# Run all 30 unit + live PostGIS/OSM integration tests
npm run test:api
```
- **Postman Suite:** Import [`postman/ZTransit-API.postman_collection.json`](postman/ZTransit-API.postman_collection.json) (`ZTransit API Testing`) and [`postman/ZTransit-Local.postman_environment.json`](postman/ZTransit-Local.postman_environment.json).
- **QA & Bug Reports:** [`docs/phase-10/01-functional-test-cases-and-bug-report.md`](docs/phase-10/01-functional-test-cases-and-bug-report.md) & [`02-qa-and-test-results-report.md`](docs/phase-10/02-qa-and-test-results-report.md).

---

## 16. Known Limitations

1. **No Live MTC Bus GPS Feed:** Official Chennai MTC real-time vehicle telemetry is not publicly available; `/live` honestly reports unavailability.
2. **Community GTFS Licensing:** `mtc-gtfs.zip` (`ungalsoththu/ChennaiGTFS`) is community-compiled; formal MTC/CUMTA commercial redistribution clearance is required before commercial launch.
3. **Walking Paths Without `ORS_API_KEY`:** Uses `1.35x` Haversine street-detour estimation (`provenance: "estimated"`).
4. **No `shapes.txt` in `mtc-gtfs.zip`:** Route maps render dashed stop-to-stop connectors.

---

## 17. Future Enhancements

- Multi-modal integration with **Chennai Metro (CMRL)** and **Southern Railway Suburban Rail** (`chennai-unified-gtfs.zip`).
- Expansion to **Delhi (OTD live GTFS-RT)**, **Bengaluru (BMTC)**, **Hyderabad**, and **Kochi** using existing `city_id` partitioning.
- Self-hosted **Photon** & **OpenTripPlanner 2** deployment for high-scale production traffic.
- Tamil (`ta`) bilingual stop/route localization.

---

## Complete Phase Documentation Index

| Phase | Directory | Focus |
| --- | --- | --- |
| Phase 1 | [`docs/phase-1/`](docs/phase-1/README.md) | Product Discovery, PRD, FRD, NFR, MVP Scope, User Stories, Risks |
| Phase 2 | [`docs/phase-2/`](docs/phase-2/README.md) | Third-Party API Research, Pricing & Comparison |
| Phase 3 | [`docs/phase-3/`](docs/phase-3/README.md) | Live API Validation & Python PoC |
| Phase 4 | [`docs/phase-4/`](docs/phase-4/README.md) | System Architecture, Modular Monolith, Security & ADRs |
| Phase 5 | [`docs/phase-5/`](docs/phase-5/README.md) | PostgreSQL + PostGIS Schema, ER Diagram & GTFS Pipeline |
| Phase 6 | [`docs/phase-6/`](docs/phase-6/README.md) | Node.js + Express + TypeScript Backend |
| Phase 7 | [`docs/phase-7/`](docs/phase-7/README.md) | RAPTOR Journey Calculation Engine |
| Phase 8 | [`docs/phase-8/`](docs/phase-8/README.md) | React + TypeScript + Tailwind + MapLibre Frontend |
| Phase 9 | [`docs/phase-9/`](docs/phase-9/README.md) | Map Layers, Coordinate Validation & Live Tracking |
| Phase 10 | [`docs/phase-10/`](docs/phase-10/README.md) | Testing Strategy, Postman Suite & QA Report |
| Phase 11 | [`docs/phase-11/`](docs/phase-11/01-api-integrations-documentation.md) | API Integration Docs & Installation Guide |
