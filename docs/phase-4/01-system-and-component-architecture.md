# 1. System Architecture, Component Design, Stack Justification & Folder Structure

**Version:** 1.0  
**Architecture Style:** Modular Monolithic Backend + Single-Page React Client + Spatial Relational Database  
**Target Geography:** Chennai, Tamil Nadu, India (Multi-city India expansion ready via `city_id` partitioning)

---

## 1. Complete System Architecture

ZTransit separates **offline data ingestion** (GTFS normalization, spatial validation, and OSM geocoding extract loading) from **low-latency online serving**. User requests never hit fragile public OSM servers directly on the critical path for stops, routes, or schedules; instead, the **Node.js/Express Modular Monolith** serves verified transit intelligence from **PostgreSQL + PostGIS** and delegates strictly scoped external tasks (walking paths, place geocoding, optional GTFS-RT polling) through an isolated **External API Integration Layer**.

```mermaid
flowchart TB
    subgraph Client["Client Tier (Browser / Mobile PWA)"]
        UI["React + TypeScript + Tailwind CSS UI"]
        Map["MapLibre GL JS Renderer"]
        LocalCache["LocalStorage / IndexedDB (Saved Stops & Recent Searches)"]
        UI --> Map
        UI --> LocalCache
    end

    subgraph ExternalStatic["Public Map & Tile CDN"]
        OFM["OpenFreeMap CDN (Vector Tiles & Styles)"]
    end
    Map -->|"HTTPS Vector Tiles (No API Key)"| OFM

    subgraph Backend["Application Tier (Node.js + Express + TypeScript Modular Monolith)"]
        GW["Express API Gateway (CORS, Helmet, Rate Limiter, Zod Validation, Request ID)"]
        subgraph CoreModules["Domain Modules"]
            RouteSvc["Route Service"]
            StopSvc["Stop Service"]
            SchedSvc["Schedule Service"]
            JourneySvc["Journey Service (Orchestrator + RAPTOR Engine)"]
            GeocodeSvc["Geocoding Service"]
            RoutingSvc["Routing Service (Walk Legs)"]
            TrackSvc["Tracking Service (Capability-Gated)"]
        end
        ExtLayer["External API Integration Service (Adapters, Circuit Breakers, Outbound Quotas)"]
        MemCache["In-Memory LRU Cache + City Timetable Snapshot"]

        GW --> CoreModules
        CoreModules --> MemCache
        GeocodeSvc --> ExtLayer
        RoutingSvc --> ExtLayer
        TrackSvc --> ExtLayer
    end

    UI -->|"REST JSON / HTTPS (/api/v1/...)"| GW

    subgraph DataTier["Persistence Tier"]
        PG["PostgreSQL + PostGIS (GTFS Tables, Spatial Indexes, City Configs, Audit Logs)"]
    end

    RouteSvc --> PG
    StopSvc --> PG
    SchedSvc --> PG
    JourneySvc --> PG

    subgraph ExternalAPIs["External Third-Party Services (Validated in Phase 3)"]
        ORS["HeiGIT OpenRouteService (api.heigit.org/openrouteservice)"]
        Nom["Nominatim (1 RPS Rate-Limited Fallback)"]
        Photon["Photon Geocoder (Self-Hosted or Demo)"]
        GTFSRT["Agency GTFS-RT Feed (Disabled for Chennai MVP)"]
    end

    ExtLayer -->|"API Key in Header"| ORS
    ExtLayer -->|"1 RPS Mutex + User-Agent"| Nom
    ExtLayer -->|"Proximity-Biased Search"| Photon
    ExtLayer -.->|"Enabled Only When Verified"| GTFSRT

    subgraph Ingestion["Offline Data Ingestion Pipeline (CLI / Scheduled Job)"]
        Catalog["Mobility Database GitHub Catalog / ChennaiGTFS"]
        Validator["GTFS Bounds, Monotonic Time & License Validator"]
        Loader["Atomic PostgreSQL + PostGIS Loader"]
        Catalog --> Validator --> Loader --> PG
    end
```

---

## 2. Frontend Architecture (`React` + `TypeScript` + `Tailwind CSS`)

The frontend is a responsive, mobile-first Single Page Application (SPA) optimized for commuters checking bus routes on entry-level Android devices over variable mobile networks (`NFR-004`, `NFR-016`).

### 2.1 Core Architectural Layers
1. **UI & Design System Layer (`Tailwind CSS` + Accessible Components):**
   - Mobile-first bottom-sheet / split-pane layout (map + interactive drawer).
   - Mandatory **Provenance Badge Component** rendering mutually exclusive states: `Scheduled` (slate/blue), `Estimated` (amber), `Live` (emerald + telemetry age), and `Unavailable` (neutral notice)—never using color alone (`NFR-015`).
2. **State & Data Fetching Layer (`TanStack Query` + Lightweight Context):**
   - Server-state caching with `staleTime` tuned per data volatility (`routes/stops`: 15 min; `schedules`: 5 min; `live`: 15s when enabled).
   - Client-side `cityId` context (default `chennai`) attached to every API request.
   - `localStorage` persistence for favorite stops, pinned routes, and recent searches (`FR-027`, works offline after first load).
3. **Interactive Mapping Layer (`MapLibre GL JS` + `OpenFreeMap`):**
   - Renders `https://tiles.openfreemap.org/styles/liberty` vector tiles directly in WebGL with `© OpenStreetMap contributors` attribution.
   - Renders ZTransit GeoJSON overlays: nearby stop pins (with directional arrow/heading indicators), selected route stop sequence, polyline paths, and walking/bus leg geometries.
   - Gracefully falls back to list-only itinerary/stop cards if map WebGL or tile CDN is unreachable.
4. **Typed API Client (`src/api/`):**
   - Thin `fetch` wrapper consuming `/api/v1/*` with TypeScript interfaces shared from `packages/shared` (ensuring compile-time alignment between Express responses and React views).

---

## 3. Modular Backend Architecture (8 Core Services)

ZTransit uses a **Modular Monolith** inside a single Node.js + Express + TypeScript runtime. Each business capability lives in a strictly bounded module under `src/modules/` with explicit TypeScript service interfaces, preventing premature microservice network overhead while keeping clean seams for future extraction if needed.

```mermaid
flowchart LR
    Router["Express v1 Router"] --> MW["Middleware (Auth/RateLimit/Zod/ErrorHandler)"]
    MW --> RouteC["Route Controller"]
    MW --> StopC["Stop Controller"]
    MW --> JourneyC["Journey Controller"]
    MW --> SchedC["Schedule Controller"]
    MW --> GeoC["Geocode Controller"]
    MW --> TrackC["Tracking Controller"]

    RouteC --> RouteSvc["1. Route Service"]
    StopC --> StopSvc["2. Stop Service"]
    JourneyC --> JourneySvc["3. Journey Service"]
    SchedC --> SchedSvc["4. Schedule Service"]
    GeoC --> GeocodeSvc["5. Geocoding Service"]
    TrackC --> TrackSvc["7. Tracking Service"]

    JourneySvc --> StopSvc
    JourneySvc --> SchedSvc
    JourneySvc --> RoutingSvc["6. Routing Service"]

    GeocodeSvc --> ExtSvc["8. External API Integration Service"]
    RoutingSvc --> ExtSvc
    TrackSvc --> ExtSvc

    RouteSvc --> DB[("PostgreSQL + PostGIS")]
    StopSvc --> DB
    SchedSvc --> DB
    JourneySvc --> DB
```

### Module-by-Module Specification

| # | Module | Responsibilities | Internal / External Dependencies |
| --- | --- | --- | --- |
| **1** | **Route Service** (`modules/routes`) | Search routes by code/corridor (`21G`, `570`) using PostgreSQL trigram (`pg_trgm`) + alias matching; return directional patterns (`direction_id: 0/1`), ordered stop lists, service tier tags, and route shapes (or stop-to-stop fallback geometry). | PostgreSQL + PostGIS, In-memory LRU cache |
| **2** | **Stop Service** (`modules/stops`) | Geospatial nearby-stop discovery (`ST_DWithin` sorted by `ST_Distance`), stop-pole directional disambiguation, serving-route lookup per stop, and colloquial alias resolution (`CMBT` ↔ `Koyambedu`). | PostgreSQL + PostGIS |
| **3** | **Journey Service** (`modules/journey`) | Orchestrates A-to-B multi-leg planning: resolves origin/destination coordinates, queries candidate access/egress stops via `Stop Service`, executes **in-process RAPTOR** timetable routing (0–2 transfers, enforcing `≥ 5 min` transfer buffer), fetches walking leg durations/polylines via `Routing Service`, and attaches `Scheduled`/`Estimated` provenance. | `Stop Service`, `Schedule Service`, `Routing Service`, In-memory RAPTOR timetable index |
| **4** | **Schedule Service** (`modules/schedules`) | Computes active `service_id` for a target date (`calendar.txt` + `calendar_dates.txt`), serves exact stop departure timetables (`stop_times`) or headway bands (`frequencies`), calculates first/last bus times, and computes upcoming departures at a stop. | PostgreSQL, In-memory schedule cache |
| **5** | **Geocoding Service** (`modules/geocoding`) | Forward geocoding, reverse geocoding, and place autocomplete biased to the active city bounding box (`Chennai: 12.6–13.5° N, 79.8–80.4° E`). Merges ZTransit stop/alias matches with external OSM place results and caches responses aggressively. | `Stop Service` (stop/alias index), `External API Integration Service` (Photon + Nominatim) |
| **6** | **Routing Service** (`modules/routing`) | Computes pedestrian access, egress, and inter-stop transfer walking paths. Uses fast local Haversine + Chennai street-walk factor (`1.3x` at `1.2 m/s`) for candidate pruning inside RAPTOR, and refines final selected itinerary walk legs via **HeiGIT OpenRouteService** (`foot-walking`) when budget allows (never OSRM demo). | `External API Integration Service` (HeiGIT ORS), local walk estimator fallback |
| **7** | **Tracking Service** (`modules/tracking`) | Checks per-city/per-agency capability flag (`supports_live_tracking`). For Chennai MVP (`false`), immediately returns `501` / `live_available: false` with zero external calls. When enabled for a verified feed (e.g., Delhi OTD), polls GTFS-RT via `External API Integration Service`, enforces freshness thresholds (`≤ 90s` Live, `91–300s` Stale, `> 300s` Hidden), and never simulates buses. | City Capability Config, `External API Integration Service` (GTFS-RT Adapter) |
| **8** | **External API Integration Service** (`modules/integrations`) | Single outbound gateway wrapping all third-party HTTP clients (`HeiGIT ORS`, `Nominatim`, `Photon`, `GTFS-RT`). Implements timeouts, retries with jitter, circuit breakers, outbound rate-limiters (`1 RPS` mutex for Nominatim; daily quota tracker for ORS), response normalization, and `User-Agent` / API key injection. | `undici` / `fetch`, Circuit Breaker, Quota Tracker |

---

## 4. Third-Party API Integration Layer Design

Every external provider sits behind a typed **Adapter Interface** inside `modules/integrations/`:

1. **`GeocodingProvider` Interface (`search`, `autocomplete`, `reverse`):**
   - `PhotonAdapter` (primary autocomplete; biased with `lat/lon` of active city; self-hosted Photon in production, `photon.komoot.io` only in low-volume dev).
   - `NominatimAdapter` (reverse geocoding & fallback search; enforces `1.05s` global async mutex + custom `ZTRANSIT_USER_AGENT` + 24-hour coordinate/query cache).
2. **`WalkRoutingProvider` Interface (`getWalkLeg(from, to)`):**
   - `OpenRouteServiceAdapter` targeting **`https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson`** (authenticated via `ORS_API_KEY` header; tracks daily quota against `2,000 req/day` limit).
   - `HeuristicWalkFallbackAdapter` (used automatically if ORS quota is exhausted or key is unset: computes `1.35 * haversine_m / 1.2 m/s` and marks leg geometry as `approximate_line` with `provenance: "estimated"`).
3. **`LiveTrackingProvider` Interface (`getVehiclePositions(agencyId)`, `getTripUpdates(agencyId)`):**
   - `NullLiveTrackingAdapter` (active for Chennai MTC: returns `{ available: false }` immediately).
   - `GtfsRtProtobufAdapter` (for future Chennai official feeds or Delhi OTD expansion: decodes `.pb` feeds into canonical vehicle DTOs with `observed_at` timestamps).

---

## 5. Database Communication (`PostgreSQL` + `PostGIS`)

### 5.1 Connection & Query Architecture
- Uses `pg` (`node-postgres`) connection pooling (`max: 20`, idle timeout `30s`, statement timeout `5000 ms`).
- Strictly parameterized SQL queries (`$1, $2...`) via typed repository functions (no string concatenation).
- All geospatial columns use `GEOGRAPHY(Point, 4326)` or `GEOMETRY(Point, 4326)` with **GIST** spatial indexes, enabling `ST_DWithin` radius searches in `< 15 ms`.
- All route/stop text search columns use **GIN trigram (`pg_trgm`)** indexes for instant typo-tolerant lookup of `21G`, `Kilambakkam`, `CMBT`, etc.

### 5.2 Core Multi-City Schema Overview
- **`cities`**: `city_id` (PK, e.g., `'chennai'`), `name`, `timezone` (`'Asia/Kolkata'`), `bbox`, `center_lat`, `center_lon`, `supports_live_tracking`, `active_dataset_version`, `attribution_text`.
- **`agencies`**: `city_id`, `agency_id`, `agency_name`, `service_tiers_json`, `supports_live_tracking`, `gtfs_rt_config_json`.
- **`stops`**: `(city_id, stop_id)` PK, `stop_name`, `aliases TEXT[]`, `direction_hint`, `parent_station`, `geom GEOGRAPHY(Point, 4326)`.
- **`routes`**: `(city_id, route_id)` PK, `agency_id`, `route_short_name`, `route_long_name`, `service_tier`, `route_type`.
- **`route_patterns`**: `pattern_id`, `city_id`, `route_id`, `direction_id`, `headsign`, `ordered_stop_ids TEXT[]`, `shape_geom GEOMETRY(LineString, 4326)`.
- **`trips` & `stop_times` & `frequencies` & `calendars`**: Normalized GTFS schedule tables partitioned/indexed by `(city_id, route_id)` and `(city_id, trip_id, stop_sequence)` + `(city_id, stop_id, departure_secs)`.
- **`dataset_audits`**: `dataset_version`, `city_id`, `source_name`, `source_license`, `last_verified_at`, `validation_summary_json`, `is_active`.

---

## 6. Technology Selection Justification

| Layer | Choice | Justification |
| --- | --- | --- |
| **Backend Style** | **Modular Monolith (Node.js + Express + TS)** | Matches team size and internship/MVP velocity: zero inter-service RPC latency, shared TypeScript types with React, single deployment unit, and clean module boundaries (`routes`, `stops`, `journey`, etc.) that can scale vertically/horizontally or split later if warranted. |
| **Database** | **PostgreSQL + PostGIS** | Industry standard for spatial transit queries (`ST_DWithin`, `ST_Distance`), full-text/trigram stop alias search (`pg_trgm`), ACID atomic dataset swaps, and native multi-city `city_id` indexing—all in one database without needing a separate Elasticsearch or spatial store for MVP. |
| **Transit Routing** | **In-Process RAPTOR over PostgreSQL GTFS** | A single Chennai bus network (`~4,611` routes, `~5,580` stops, `~1.36M` stop_times) fits easily in ~150–250 MB of Node.js memory as typed arrays, solving multi-transfer A-to-B queries in `< 50 ms` without operating a separate Java JVM OpenTripPlanner cluster during MVP. (Pluggable OTP2 adapter remains viable for multi-modal rail+bus expansion.) |
| **Frontend & Maps** | **React + TS + Tailwind + MapLibre + OpenFreeMap** | Zero licensing fees, zero API keys for base maps (`200 OK` verified in Phase 3), full CORS support, lightweight mobile bundle, and strict avoidance of Google Maps lock-in and OSM Standard Tile commercial bans. |
| **Testing & Tooling** | **Vitest + Supertest + Postman + Git/GitHub** | Fast TypeScript unit/integration testing (`Vitest` + `Supertest`), reproducible Postman collections for manual & CI contract checks, and clean GitHub PR/CI validation workflows. |

---

## 7. Repository Folder Structure

```text
ztransit/
├── README.md
├── package.json                     # Workspace root (npm workspaces)
├── docker-compose.yml               # Local/prod PostgreSQL+PostGIS, API, Web, optional Photon
├── .github/
│   └── workflows/
│       └── ci.yml                   # Lint, typecheck, Vitest, GTFS validator tests
├── packages/
│   └── shared/                      # Shared TypeScript DTOs, Zod schemas, Provenance types
│       └── src/
│           ├── provenance.ts
│           ├── api-contracts.ts
│           └── city-config.ts
├── apps/
│   ├── api/                         # Node.js + Express + TypeScript Modular Monolith
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   └── src/
│   │       ├── app.ts               # Express setup, middleware, error handler
│   │       ├── server.ts            # Boot, DB pool check, RAPTOR timetable preload
│   │       ├── config/              # Env validation (Zod), city pack registry
│   │       ├── db/                  # pg pool, migrations (SQL), spatial repositories
│   │       ├── common/              # Logger (Pino), errors, rate-limiters, LRU cache
│   │       └── modules/
│   │           ├── routes/          # Route Service + controller + router
│   │           ├── stops/           # Stop Service + controller + router
│   │           ├── schedules/       # Schedule Service + controller + router
│   │           ├── journey/         # Journey Service + in-memory RAPTOR engine
│   │           ├── geocoding/       # Geocoding Service (local stops + Photon/Nominatim)
│   │           ├── routing/         # Routing Service (walk legs via ORS + fallback)
│   │           ├── tracking/        # Tracking Service (capability-gated live feed)
│   │           └── integrations/    # External API adapters, circuit breakers, quotas
│   └── web/                         # React + TypeScript + Tailwind CSS + MapLibre GL JS
│       ├── Dockerfile
│       ├── package.json
│       └── src/
│           ├── api/                 # Typed REST client
│           ├── components/          # ProvenanceBadge, RouteCard, StopList, MapCanvas
│           ├── features/            # RouteSearch, NearbyStops, JourneyPlanner, Schedules
│           ├── hooks/               # Geolocation, saved favorites, city context
│           └── pages/
├── scripts/
│   └── gtfs-ingest/                 # Automated GTFS validator, bounds checker & atomic PG loader
├── postman/
│   ├── ZTransit-API.postman_collection.json
│   └── ZTransit-Local.postman_environment.json
├── docs/
│   ├── phase-1/ ... phase-4/
└── poc/                             # Phase 3 Python PoC & empirical validation outputs
```
