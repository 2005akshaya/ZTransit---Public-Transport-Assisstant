# 7. ZTransit Tamil Nadu — Existing Project Audit & Expansion Plan

**Phase:** Phase 1 — Existing Project Audit (Tamil Nadu Expansion)  
**Scope:** Full-stack codebase audit prior to expanding from Chennai-only to multi-city Tamil Nadu public transport.  
**Constraint:** Zero code rewrites, zero fabricated transport data, and full preservation of existing Chennai functionality.

---

## 1. Existing Stack & Architecture Analysis

### 1.1 Monorepo Structure
- **`packages/shared`** (`packages/shared/src/index.ts`): Shared TypeScript DTOs (`ApiMeta`, `AgencyDto`, `StopSummary`, `RouteSummary`, `RouteDetail`, `TripScheduleDto`, `JourneyLeg`, `JourneyItinerary`, `GeocodePlace`, `WalkDirectionsResult`, `VehicleLocationResponse`) and `ProvenanceType` (`'scheduled' | 'estimated' | 'live' | 'unavailable'`).
- **`apps/api`**: Node.js + Express + TypeScript modular monolith with Zod query/param validation, Pino structured logging, Helmet, CORS, rate limiting, and `pg` connection pooling.
  - Modules: `health`, `routes`, `stops`, `schedules`, `journey` (in-memory `TimetableSnapshot` + RAPTOR engine), `geocoding`, `routing`, `tracking`, and `integrations`.
- **`apps/web`**: React 18 + TypeScript + Vite + Tailwind CSS + React Router v6 + MapLibre GL JS (`4.7.1`) + Lucide icons.
  - Pages: `HomePage`, `JourneySearchPage`, `JourneyResultsPage`, `RouteDetailsPage`, `NearbyStopsPage`, `MapPage`, `ScheduleDetailsPage`, `LiveTrackingPage`.
  - Components: `Layout`, `LocationInput`, `TransitMap`, `ProvenanceBadge`, `StatusStates`.
- **`db/`**: PostgreSQL 16 + PostGIS 3.4 + `pg_trgm` schema (`db/migrations/001_init_postgis_schema.sql`), Chennai seed (`db/seeds/001_seed_chennai_metadata.sql`), and sample queries (`db/queries/sample_queries.sql`).
- **`scripts/gtfs-ingest/`**: Python GTFS static validator (`validate_gtfs.py`) and atomic PostgreSQL `COPY` importer (`import_gtfs.py`).

### 1.2 External API Integrations
| Integration | Adapter File | Purpose | Notes |
| --- | --- | --- | --- |
| **Nominatim (OSM)** | `apps/api/src/modules/integrations/nominatim.adapter.ts` | Place search & reverse geocoding | Enforces 1 req/sec global mutex queue + circuit breaker + LRU cache (`geocodeCache`). |
| **Photon (Komoot)** | `apps/api/src/modules/integrations/photon.adapter.ts` | Fast proximity-biased autocomplete | Biased via `biasLat`, `biasLon` parameters; falls back to Nominatim on failure. |
| **OpenRouteService (HeiGIT)** | `apps/api/src/modules/integrations/openrouteservice.adapter.ts` | Foot-walking street geometry & duration | Daily quota tracker (`ORS_DAILY_QUOTA = 2000`); falls back to `1.35x` Haversine heuristic (`1.2 m/s`) when unconfigured or exhausted. |
| **GTFS-RT JSON Feed** | `apps/api/src/modules/integrations/gtfsRt.adapter.ts` | Live vehicle positions | Enforces `<= 90s` (`live`), `91–300s` (`stale`), `> 300s` (suppressed). Currently supports JSON feeds only; binary `.pb` protobuf decoding is not yet implemented. |
| **OpenFreeMap** | `apps/web/src/components/TransitMap.tsx` | Vector map tiles (`tiles.openfreemap.org/styles/liberty`) | Keyless OSM vector tiles rendered via MapLibre GL JS. |

---

## 2. Chennai-Specific Hardcoded Values & Configurations

### 2.1 Backend (`apps/api`)
| File | Line(s) | Hardcoded Value / Behavior |
| --- | --- | --- |
| `apps/api/src/server.ts` | 11 | `getTimetableSnapshot('chennai')` warms up only Chennai at startup. |
| `apps/api/src/common/responseMeta.ts` | 22, 70–75 | `getCityMetadata(cityId = 'chennai')` defaults to `'chennai'` and falls back to Chennai coordinates (`13.0827, 80.2707`) and bbox (`12.5, 79.7, 13.6, 80.45`) if a city row is missing. |
| `apps/api/src/modules/health/health.service.ts` | 50 | `capabilities.live_vehicle_tracking_chennai: false` is a Chennai-named boolean key. |
| `apps/api/src/modules/tracking/tracking.service.ts` | 36 | Error reason hardcodes `"No verified official GTFS-RT feed exists for Chennai MTC."` even when `cityId` is another city. |
| `apps/api/src/modules/integrations/nominatim.adapter.ts` | 56, 64 | Default `cityContext = 'Chennai, Tamil Nadu, India'`; line 64 checks `query.toLowerCase().includes('chennai')` before appending `cityContext`. |
| `apps/api/src/modules/integrations/photon.adapter.ts` | 38–39 | Default `biasLat = 13.0827, biasLon = 80.2707`. |
| `apps/api/src/modules/*/*.controller.ts` | Multiple | `routes`, `stops`, `schedules`, `journey`, `geocoding`, `routing`, and `tracking` Zod schemas all set `.default('chennai')` on `city`. |

### 2.2 Frontend (`apps/web`)
| File | Line(s) | Hardcoded Value / Behavior |
| --- | --- | --- |
| `apps/web/index.html` | 6 | `<title>ZTransit — Chennai Public Transport Assistant</title>` |
| `apps/web/src/api/client.ts` | 55, 80–202 | Every API method hardcodes `city=chennai` in query strings; `HealthResponse` types `live_vehicle_tracking_chennai`. |
| `apps/web/src/components/Layout.tsx` | 25, 56, 58 | Header badge `"Chennai"`, footer `"Chennai MVP"` and `"MTC ChennaiGTFS (Static)"`. |
| `apps/web/src/components/TransitMap.tsx` | 33, 48 | Default `center = [80.2707, 13.0827]` (Chennai). |
| `apps/web/src/pages/HomePage.tsx` | 28, 55, 60, 104, 107, 198, 239, 243 | Hardcodes `13.0827, 80.2707` ("Chennai Central"), `"Navigate Chennai Buses Reliably"`, `"4,611"`, `"MTC"`. |
| `apps/web/src/pages/MapPage.tsx` | 9–14, 19, 121, 134 | Hardcodes `CHENNAI_HUBS` (Chennai Central, T. Nagar, Koyambedu, Guindy, Adyar). |
| `apps/web/src/pages/NearbyStopsPage.tsx` | 12–13 | Default `lat = 13.0827`, `lon = 80.2707`. |
| `apps/web/src/pages/RouteDetailsPage.tsx` | 167, 199 | Hardcodes `"Search 4,611 verified MTC bus routes"` and `"21G, 29A, 570"`. |
| `apps/web/src/pages/JourneySearchPage.tsx` | 56 | Hardcodes Chennai/MTC copy. |
| `apps/web/src/pages/LiveTrackingPage.tsx` | 12, 82, 106, 119, 125–126 | Hardcodes `'MTC-101'`, `"Unavailable for Chennai MTC"`, and `live_vehicle_tracking_chennai`. |
| `apps/web/src/utils/storage.ts` | 14 | `ztransit_recent_searches_v1` stores recent searches without `city_id`, so switching cities would mix results. |

### 2.3 Ingestion Scripts & Database
- `scripts/gtfs-ingest/validate_gtfs.py` (lines 28–33): `CITY_BOUNDS` only includes `chennai`, `delhi`, `bengaluru` (missing Coimbatore, Madurai, Tiruchirappalli, Salem, Tirunelveli, etc., and statewide intercity TNSTC bounds).
- `db/seeds/001_seed_chennai_metadata.sql`: Only seeds `chennai` and `chennai-mtc-community-gtfs`.

---

## 3. Existing Working Features

| Feature | Implementation Status | Details |
| --- | --- | --- |
| **Route Search** | Working (City-scoped) | `GET /api/routes?city=&q=&agencyId=` queries PostgreSQL `routes` + `agencies` with `ILIKE` matching and optional `agencyId` filter; `GET /api/routes/:id` returns ordered `route_patterns` and GeoJSON line geometry. |
| **Stop Search** | Working (City-scoped) | `GET /api/stops?city=&q=` searches `stops.stop_name` and `stop_aliases`; `GET /api/stops/nearby` uses PostGIS `ST_DWithin` / `ST_Distance` and aggregates `serving_routes`. |
| **Journey Planning** | Working (City-scoped) | `GET /api/journeys/search` runs in-memory multi-criteria RAPTOR (`raptorEngine.ts`) over `0–2` transfers (`>= 5 min` buffer), supports `fastest`, `fewest_transfers`, `least_walking`, refines walk legs via ORS/fallback. |
| **Timetable & Departures** | Working (City-scoped) | `GET /api/schedules/:tripId` returns full `stop_times`, `calendars`, and `frequencies`; `GET /api/schedules/route/:routeId` returns active-calendar departures for a date/hour. |
| **Interactive Maps** | Working (Frontend-only city center) | `TransitMap.tsx` renders MapLibre GL JS + OpenFreeMap tiles, GPU-accelerated GeoJSON circle stop layers, solid route lines, dashed walk lines, and auto-fit bounds. |
| **Live Vehicle Tracking** | Capability-Gated (`Unavailable` for Chennai) | `GET /api/vehicles` and `GET /api/vehicles/:id/location` check `cities.supports_live_tracking` and `agencies.supports_live_tracking`. Returns `200` with `live_available: false` (list) or `501` (single vehicle) when no verified feed exists. |

---

## 4. Current Transport Data Sources & Limitations

- **Current Source**: `chennai-mtc-community-gtfs` (`UngalSoththu / ChennaiGTFS`, `mtc-gtfs.zip`), a static community-compiled archive for Chennai MTC (`4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` `stop_times`, `3,934` `route_patterns`).
- **Limitations**:
  1. **No `shapes.txt`**: Route geometries fall back to straight stop-to-stop `LineString`s (`fallback_line_geom`).
  2. **No Real-Time Feed**: `supports_live_tracking = FALSE`; no official public GTFS-RT endpoint exists for MTC.
  3. **Single City & Single Agency**: Only Chennai MTC is seeded; Chennai Metro (CMRL) and Suburban Rail are not yet ingested.
  4. **Tamil Nadu Statewide Reality**: Tier-2/3 cities (Coimbatore, Madurai, Tiruchirappalli, Salem, Tirunelveli, Erode, Vellore, Thoothukudi, Thanjavur) and intercity operators (TNSTC divisions, SETC) generally **do not** publish standardized official GTFS or GTFS-RT APIs. Data availability varies per city/operator (OSM transit relations, static timetables, or community GTFS) and must be verified per source before ingestion.

---

## 5. Feature Reusability for Tamil Nadu Cities

- **Directly Reusable (Already `city_id`-scoped)**:
  - PostGIS schema (`cities`, `data_sources`, `dataset_imports`, `agencies`, `stops`, `stop_aliases`, `routes`, `calendars`, `calendar_dates`, `shapes`, `trips`, `stop_times`, `frequencies`, `route_patterns`).
  - Backend repositories (`routes`, `stops`, `schedules`), `timetableStore.ts` (`Map<cityId, TimetableSnapshot>`), and `raptorEngine.ts`.
  - `TransitMap.tsx` (auto-fits bounds to returned stops/lines), `ProvenanceBadge.tsx`, `StatusStates.tsx`.
  - Python GTFS validator & importer (`validate_gtfs.py`, `import_gtfs.py`) once city bounds are data-driven.
- **Requires Parameterization**:
  - Frontend `api/client.ts` (must accept `city` instead of hardcoding `chennai`).
  - City selector / context + dynamic city metadata endpoint (`GET /api/cities`) for center coordinates, hubs, attribution, and capabilities.
  - `nominatim.adapter.ts` and `photon.adapter.ts` (use `cityMeta.name` and `cityMeta.center_lat/lon` instead of `'Chennai'`).
  - `health.service.ts` (per-city capabilities instead of `live_vehicle_tracking_chennai`).

---

## 6. Required Database Changes for Multi-City & Multi-Operator Support

The existing schema in `db/migrations/001_init_postgis_schema.sql` already uses composite `(city_id, ...)` primary keys on all GTFS tables. To support **ZTransit Tamil Nadu** cleanly without breaking Chennai:

1. **Add `city_hubs` table (or JSONB column on `cities`)**: Store curated major transit hubs per city (e.g., Gandhipuram/Ukkadam for Coimbatore, Periyar/Mattuthavani for Madurai, Central Bus Stand/Chatram for Trichy) so `MapPage` and `HomePage` are data-driven rather than hardcoding `CHENNAI_HUBS`.
2. **Add `cities.display_order` / `cities.is_intercity` (optional)**: Distinguish urban city networks from statewide intercity corridors (e.g., `tn-intercity` for SETC/TNSTC) if intercity routes are added later.
3. **Add `agencies.operator_code` and `agencies.transport_mode` (optional metadata)**: Better UI filtering and badges for multiple operators (MTC, CMRL, TNSTC-Coimbatore, TNSTC-Madurai, SETC, etc.) and modes (Bus, Metro, Suburban Rail).
4. **Update `data_sources.source_type` CHECK constraint**: Currently allows `('official_gtfs', 'community_gtfs', 'official_gtfs_rt', 'osm_extract')`. Consider adding `'curated_timetable'` if verified official static timetables (non-GTFS) are converted into GTFS packs.
5. **Backward Compatibility**: All new columns/tables must be additive (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS`) so existing `chennai` rows remain untouched.

---

## 7. Multi-Operator Architecture Assessment

- **Database**: **Supported** — `agencies` has `PRIMARY KEY (city_id, agency_id)`, and `routes` references `(city_id, agency_id)`. Multiple operators can coexist in the same city (e.g., `MTC` + `CMRL` in Chennai, or `TNSTC-CBE` + private/city bus in Coimbatore).
- **Backend Route & Tracking APIs**: **Partially Supported** — `routes.repository.ts` already joins `agencies` and supports `agencyId` filtering (`GET /api/routes?agencyId=...`). `tracking.service.ts` loops over all agencies in a city with `supports_live_tracking = TRUE`.
- **RAPTOR Journey Engine (`raptorEngine.ts` & `packages/shared/src/index.ts`)**: **Gap Identified** —
  1. `SnapshotPattern` and `JourneyLeg` do not carry `agency_id`, `agency_name`, or `route_type` (GTFS `1` = Metro, `2` = Rail, `3` = Bus).
  2. `raptorEngine.ts` hardcodes `mode: 'BUS'` on all transit legs. Multi-operator / multi-modal journeys (e.g., TNSTC Bus + CMRL Metro) need `route_type` mapped to `'BUS' | 'METRO' | 'RAIL'` and `agency_id`/`agency_name` propagated to `JourneyLeg`.
  3. Inter-city / statewide RAPTOR snapshots: Hydrating a single massive statewide snapshot could consume excessive RAM; keeping **per-city `TimetableSnapshot`** caching (with lazy loading + LRU eviction if many cities are active) avoids memory bloat.

---

## 8. Safe Migration Plan (Zero Breaking Changes to Chennai)

1. **Step 1 — City Discovery API & Additive DB Migration (Backend)**
   - Add additive migration `002_tamil_nadu_multicity.sql` (`city_hubs` table, optional `agencies` metadata).
   - Add `GET /api/cities` returning active cities (`city_id`, `name`, `state_name`, `center_lat/lon`, `bbox`, `supports_live_tracking`, `attribution_text`, `hubs`, and loaded `dataset_version`).
   - Keep `city` query param defaulting to `'chennai'` on all existing endpoints so existing API consumers and Postman tests continue to pass unchanged.
2. **Step 2 — Remove Backend Chennai Hardcodes**
   - Parameterize `nominatim.adapter.ts` (`query.toLowerCase().includes(cityName.toLowerCase())`) and `tracking.service.ts` (generic city/agency message).
   - Replace `live_vehicle_tracking_chennai` in `health.service.ts` with a city-agnostic capability summary (keeping the legacy field temporarily if needed for backward compatibility).
   - Propagate `agency_id`, `agency_name`, and `route_type` into `SnapshotPattern` and `JourneyLeg` (defaulting to `'BUS'` when `route_type = 3`).
3. **Step 3 — Frontend City Context & Parameterization**
   - Add a `CityContext` (persisted in URL/localStorage, defaulting to `'chennai'`) and a city selector in `Layout.tsx`.
   - Update `apps/web/src/api/client.ts` to pass the selected `cityId` to every endpoint.
   - Replace hardcoded `CHENNAI_HUBS`, `13.0827, 80.2707`, `"4,611 MTC routes"`, and `'MTC-101'` with values from `GET /api/cities`.
   - Scope `ztransit_recent_searches_v1` in `storage.ts` by `city_id`.
4. **Step 4 — City-by-City Data Discovery & Ingestion (No Fake Data)**
   - Audit real, verifiable data sources for target Tamil Nadu cities (Coimbatore, Madurai, Tiruchirappalli, Salem, Tirunelveli, etc.) and Chennai Metro (CMRL) before onboarding.
   - Add verified bounding boxes to `validate_gtfs.py` (or read them from the `cities` table) and ingest each city/operator via `import_gtfs.py` only after passing validation.
   - Keep `supports_live_tracking = FALSE` for any city/operator without a verified live feed.
