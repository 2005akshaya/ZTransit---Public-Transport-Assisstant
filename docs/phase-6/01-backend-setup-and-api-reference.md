# 1. Backend Setup Instructions & API Request Reference

**Version:** 1.0  
**Stack:** Node.js + Express.js + TypeScript + PostgreSQL/PostGIS  
**Base URL:** `http://127.0.0.1:3000`

---

## 1. Backend Setup Instructions

### Prerequisites
- Node.js `22+` (verified `v24.18.0`) & npm
- Docker Desktop (or PostgreSQL `15+` with PostGIS `3.3+` and `pg_trgm`)
- Python `3.11+` (for GTFS ingestion CLI)

### Step 1: Install Node.js Workspace Dependencies
```powershell
npm install
npm --workspace=packages/shared run build
```

### Step 2: Start PostgreSQL + PostGIS & Load Chennai GTFS
```powershell
docker compose up -d postgres
```
*(If `ztransit-postgis` already existed before schema init, apply manually:)*
```powershell
Get-Content db\migrations\001_init_postgis_schema.sql | docker exec -i ztransit-postgis psql -U ztransit -d ztransit
Get-Content db\seeds\001_seed_chennai_metadata.sql | docker exec -i ztransit-postgis psql -U ztransit -d ztransit
```
Load the validated `poc/data/mtc-gtfs.zip` dataset into PostgreSQL:
```powershell
python -m venv scripts\gtfs-ingest\.venv
scripts\gtfs-ingest\.venv\Scripts\python.exe -m pip install "psycopg[binary]"
$env:DATABASE_URL="postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit"
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai --source chennai-mtc-community-gtfs --version mtc-gtfs-0.1
```

### Step 3: Configure Environment Variables
```powershell
Copy-Item apps\api\.env.example apps\api\.env
```
Edit `apps/api/.env` as needed:
- `DATABASE_URL`: PostgreSQL connection string.
- `ZTRANSIT_USER_AGENT`: Required descriptive header for Nominatim/OSM policy compliance.
- `ORS_API_KEY`: Optional HeiGIT OpenRouteService key from https://account.heigit.org/ (`https://api.heigit.org/openrouteservice`). When empty, walking directions gracefully fall back to heuristic street-detour estimates (`provenance: "estimated"`).

### Step 4: Run Backend & Automated Tests
```powershell
# Development server (auto-reload)
npm run dev:api

# Typecheck & production build
npm run typecheck
npm run build:api

# Run automated unit + integration test suite
npm run test:api
```

---

## 2. Verified Test Results (2026-12-11)

All checks ran against a live `postgis/postgis:16-3.4` container loaded with `mtc-gtfs-0.1` (`4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` stop_times, `3,934` route patterns; import took ~10 min).

**Automated suite (`npm run test:api`):** `15/15` passed: `5` unit tests (env validation, circuit breaker, 503→200 retry, heuristic walk fallback, 400/404 envelopes) and `10` live integration tests.

**Compiled server probe (`node apps/api/dist/server.js`):**

| Endpoint | Status | Observed |
| --- | --- | --- |
| `GET /api/health` | `200` | DB connected, PostGIS `3.4` |
| `GET /api/routes?q=21G` | `200` | `dataset_version: mtc-gtfs-0.1`, `live_tracking_available: false` |
| `GET /api/routes/18751` | `200` | Route `29A` with ordered stop patterns |
| `GET /api/stops/nearby` | `200` | PostGIS radius results |
| `GET /api/schedules/11271` | `200` | ~40 ms |
| `GET /api/journeys/search` (Central → T. Nagar, 08:00) | `200` | ~2.1 s; best itinerary WALK→BUS→WALK→BUS→WALK (1 transfer) |
| `GET /api/directions/walk` | `200` | Heuristic fallback (no `ORS_API_KEY` set), `provenance: estimated` |
| `GET /api/geocoding/reverse` | `200` | Live Nominatim: "Gopathi Narayanaswami Road ... Chennai 600017" |
| `GET /api/vehicles/MTC-101/location` | `501` | `live_available: false` (no verified Chennai feed) |

### Known limitations
- **Journey search latency (~1–2 s)** is above the Phase 1 NFR target (`≤ 1 s`). It uses SQL joins over `stop_times`; the in-memory RAPTOR engine in the Phase 4 design is still to be built. Only 0- and 1-transfer itineraries are supported for now.
- **ORS walking routes were not tested with a real key.** No `ORS_API_KEY` was configured, so every walk leg used the heuristic fallback (`1.35×` straight-line distance at `1.2 m/s`).
- **Photon and Nominatim are public demo/shared servers.** They are fine for development but not for production traffic (see Phase 2).
- **The GTFS data comes from a community feed, not an official one.** Its commercial redistribution licence is still unverified.

## 3. REST API Endpoints & Request Examples

Endpoint paths follow the Phase 6 brief. The Phase 4 design's `/api/v1` prefix was not added. Import [`postman/ZTransit-API.postman_collection.json`](../../postman/ZTransit-API.postman_collection.json) into Postman, or execute via `curl` / PowerShell:

| Module | Method & Path | Description |
| --- | --- | --- |
| **Health Monitoring** | `GET /api/health` | Verifies PostgreSQL + PostGIS connectivity, loaded row counts, and capability flags (`200` healthy / `503` degraded). |
| **Route Management** | `GET /api/routes?city=chennai&q=21G&limit=10` | Searches routes by code or corridor name with `provenance: "scheduled"`. |
| **Route Details** | `GET /api/routes/:id?city=chennai` | Returns directional `route_patterns`, ordered stops, and fallback GeoJSON `LineString` (`404` if missing). |
| **Stop Management** | `GET /api/stops?city=chennai&q=Periyamedu` | Searches stops by name or colloquial alias. |
| **Nearby Stops** | `GET /api/stops/nearby?city=chennai&lat=13.0827&lon=80.2707&radius=600` | PostGIS `ST_DWithin` + `ST_Distance` lookup returning stops sorted by meter distance + `serving_routes`. |
| **Journey Search** | `GET /api/journeys/search?originLat=13.0827&originLon=80.2707&destLat=13.0418&destLon=80.2341&date=2026-12-11&departTime=08:00` | Direct (0-transfer) and 1-transfer bus + walk itineraries with realistic duration ranges and `>= 5 min` transfer buffer. |
| **Schedule Retrieval** | `GET /api/schedules/:tripId?city=chennai` | Full ordered `stop_times`, `calendar` days, and `frequencies` (`404` if unknown `tripId`). |
| **Route Departures** | `GET /api/schedules/route/:routeId?date=2026-12-11&fromHour=6` | Scheduled departures for a route on an active service date. |
| **Geocoding Integration** | `GET /api/geocoding/search?q=Adyar&mode=autocomplete` | Merges local verified bus stops with live Photon / Nominatim results (`24h` LRU cached). |
| **Reverse Geocoding** | `GET /api/geocoding/reverse?lat=13.0418&lon=80.2341` | Rate-limited (`1 RPS` mutex) Nominatim reverse lookup. |
| **Directions Integration** | `GET /api/directions/walk?fromLat=13.0827&fromLon=80.2707&toLat=13.0500&toLon=80.2824` | HeiGIT ORS `foot-walking` GeoJSON route (daily quota guarded) or transparent heuristic fallback. |
| **Vehicle Tracking** | `GET /api/vehicles/:id/location?city=chennai` | Capability-gated live GPS endpoint; returns `501` (`live_available: false`, `provenance: "unavailable"`) for Chennai MVP. |

### Example Requests

```powershell
# 1. Health check
curl.exe -s http://127.0.0.1:3000/api/health

# 2. Search Chennai routes matching 21G
curl.exe -s "http://127.0.0.1:3000/api/routes?city=chennai&q=21G&limit=5"

# 3. Nearby bus stops within 600m of Chennai Central
curl.exe -s "http://127.0.0.1:3000/api/stops/nearby?city=chennai&lat=13.0827&lon=80.2707&radius=600"

# 4. Journey search (Chennai Central -> T. Nagar)
curl.exe -s "http://127.0.0.1:3000/api/journeys/search?originLat=13.0827&originLon=80.2707&destLat=13.0418&destLon=80.2341&date=2026-12-11&departTime=08:00"

# 5. Trip schedule lookup
curl.exe -s "http://127.0.0.1:3000/api/schedules/11271?city=chennai"

# 6. Vehicle live location (returns 501 unavailable honestly for Chennai)
curl.exe -i "http://127.0.0.1:3000/api/vehicles/MTC-101/location?city=chennai"
```
