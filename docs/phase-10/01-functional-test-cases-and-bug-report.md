# 1. Functional Test Cases & Bug Report — ZTransit

**Version:** 1.0  
**Scope:** End-to-End Commuter Journeys (`FT-001`–`FT-008`) + Empirical Defect Log (`BUG-001`–`BUG-008`)

---

## 1. Functional Test Cases (Complete User Journeys)

| ID | User Journey | Preconditions & Steps | Expected Result |
| --- | --- | --- | --- |
| **FT-001** | **Search for a Source Location** | On Home (`/`), type `"Periyamedu"` or `"T. Nagar"` into Starting Location (`LocationInput`), or click GPS icon. | Debounced (`300 ms`) request to `/api/geocoding/search` returns verified stops (`local_stop`) and OSM places (`photon`); selecting populates `lat/lon`. |
| **FT-002** | **Search for a Destination & Swap** | Enter `"Adyar"` in Destination; click Swap button (`ArrowUpDown`). | Origin and Destination labels + coordinates swap cleanly; submitting with `< 2` chars shows inline validation error without firing API call. |
| **FT-003** | **Request Available Bus Journeys** | Submit `Chennai Central` → `T. Nagar` (`08:00`, `fastest`); switch sort to `fewest_transfers` and `least_walking`. | `/results` calls `/api/journeys/search`, displays route number, boarding/alighting stops, intermediate stop count, scheduled times, duration range, transfers, walk distance, `Scheduled`/`Estimated` badges, and dataset verification date. |
| **FT-004** | **View Route Details** | Click route badge `29A` (or open `/routes/18751`); toggle Direction `0` / `1`. | Calls `/api/routes/18751`, renders ordered stop list and solid/dashed GeoJSON route line on MapLibre map. |
| **FT-005** | **View Stop Information** | Open `/stops`, click **Use My GPS** (or enter `"Periyamedu"`), adjust radius `300m` → `1km`. | Calls `/api/stops/nearby` (PostGIS `ST_DWithin`), displays meter distance, clickable serving route badges, and GPU stop markers on map. |
| **FT-006** | **View Schedules** | Click **View Departures** on `/routes/18751` or **Schedule →** on a journey leg (`/schedules/11271`). | Displays active operating days (`Mon–Sun`), validity dates, departure list, and full ordered `stop_times` tagged `Scheduled`. |
| **FT-007** | **Open Interactive Map** | Open `/map`, switch Chennai hubs (`T. Nagar`, `CMBT`, `Guindy`), overlay route `21G`. | Renders OpenFreeMap vector tiles, GPU GeoJSON stop circle layer with popups, and caches visited hubs/routes (`hubCacheRef`, `routeCacheRef`). |
| **FT-008** | **Check Vehicle Tracking Availability** | Open `/live` and submit `MTC-101`. | Calls `/api/health` and `/api/vehicles/MTC-101/location` (`501`); displays *"Live GPS Tracking Unavailable for Chennai"* with zero fake bus pins and links to scheduled routes. |

---

## 2. Empirical Bug Report (Defects Caught & Resolved Across Phases 3–9)

| Bug ID | Phase | Severity | Observed Defect | Root Cause & Verified Fix |
| --- | --- | --- | --- | --- |
| **BUG-001** | Phase 3 | **High** | `api.openrouteservice.org` returned `HTTP 410 Deprecated HeiGIT API URL`. | HeiGIT retired legacy host in 2026. Migrated `openrouteservice.adapter.ts` & `poc/server.py` to `https://api.heigit.org/openrouteservice`. |
| **BUG-002** | Phase 3 | **High** | `router.project-osrm.org/route/v1/foot/...` returned `365.5 s` (`53 km/h`) for a `5.4 km` walk. | Public OSRM demo server ignores `foot` and returns `"mode": "driving"`. Excluded OSRM demo from production; replaced with HeiGIT ORS + `1.35x` `1.2 m/s` heuristic fallback. |
| **BUG-003** | Phase 3 | **Medium** | `overpass-api.de` returned `502` capacity errors; `api.mobilitydatabase.org/v1/gtfs_feeds` overflowed HTTP headers (`> 65 KB`). | Eliminated runtime Overpass calls via PostGIS + `.osm.pbf`/GTFS ingestion; used `MobilityData/mobility-database-catalogs` GitHub mirror for catalog discovery. |
| **BUG-004** | Phase 6 | **Medium** | `docker-entrypoint-initdb.d` skipped `db/migrations/` and `db/seeds/` subdirectories on container boot. | Official Postgres image only scans top-level `.sql` files. Updated `docker-compose.yml` to mount SQL files directly at top level. |
| **BUG-005** | Phase 6 | **High** | `pool.ts` cold-connect (`3s`) and SQL journey joins (`> 5s` `statement_timeout`) failed under Docker Postgres. | Raised `connectionTimeoutMillis` to `8s`, added `idx_stop_times_city_stop_arr`, and replaced SQL journey joins with in-memory **RAPTOR** (`~257 ms` warm queries). |
| **BUG-006** | Phase 6 | **Medium** | `GeocodingService` returned `502` when external Nominatim was unreachable even when local stops matched. | Wrapped fallback calls in `try/catch` to return `local_stop` matches gracefully when external geocoders fail. |
| **BUG-007** | Phase 7 | **High** | Multi-criteria `least_walking` unit test returned 0-transfer (`830 m` walk) instead of 1-transfer (`140 m` walk). | Earliest-arrival `bestArrival[stop]` pruned slower-arriving rounds at `destStop`. Updated `raptorEngine.ts` to track per-round best at destination stops (`destWalkMap.has(stopId)`). |
| **BUG-008** | Phase 7 | **Medium** | `ARRAY_AGG` in `timetableStore.ts` timed out at `10s` default `statement_timeout`. | Dedicated `pool.connect()` client sets `work_mem = '128MB'` & `statement_timeout = 60000`, hydrating all `47,047` trips cleanly in background at boot. |
