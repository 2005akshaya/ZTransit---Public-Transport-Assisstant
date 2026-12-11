# ZTransit Tamil Nadu — API Reference & City Onboarding Guide

---

## 1. API Endpoints (City-Aware)

All transit endpoints accept `?city=<city_id>` (defaulting to `'chennai'`). Requests for unknown, non-Tamil-Nadu, or `is_active = FALSE` cities return `404 NOT_FOUND` so data from one city never leaks into another.

| Endpoint | Method | Query / Path Params | Description |
| --- | --- | --- | --- |
| `/api/health` | `GET` | — | DB/PostGIS health, aggregate counts, `live_vehicle_tracking_by_city` |
| `/api/cities` | `GET` | — | Lists all registered Tamil Nadu cities with `district_name`, `coverage_status`, `is_active`, `route_count`, `stop_count`, `hubs`, and `operators` |
| `/api/cities/:cityId` | `GET` | `cityId` | Returns active city configuration, bounding box, hubs, and operators |
| `/api/cities/:cityId/operators` | `GET` | `cityId` | Lists transport operators (`agencies`) and their `mode_code` & `provider_adapter` |
| `/api/routes` | `GET` | `city`, `q`, `agencyId`, `limit`, `offset` | Searches routes within `city` |
| `/api/routes/:id` | `GET` | `id`, `city` | Returns directional `route_patterns`, ordered stops, and geometry |
| `/api/stops` | `GET` | `city`, `q`, `limit`, `offset` | Searches stops and `stop_aliases` within `city` |
| `/api/stops/nearby` | `GET` | `city`, `lat`, `lon`, `radius`, `limit` | PostGIS `ST_DWithin` / `ST_Distance` nearby stops with serving routes |
| `/api/journeys/search` | `GET` | `city`, `originLat`/`Lon` or `originQuery`, `destLat`/`Lon` or `destQuery`, `date`, `departTime`, `arriveTime`, `maxTransfers`, `sortBy` | Multi-criteria RAPTOR planning (enforces `city` bounding-box isolation and returns verified `fare` only when present in `fare_attributes`/`fare_rules`) |
| `/api/schedules/:tripId` | `GET` | `tripId`, `city` | Ordered `stop_times`, `calendar`, and `frequencies` |
| `/api/schedules/route/:routeId` | `GET` | `routeId`, `city`, `date`, `fromHour`, `limit` | Departures for a route on a service date |
| `/api/geocoding/search` | `GET` | `city`, `q`, `mode`, `limit` | Local verified stops + Photon/Nominatim bounded to city `bbox` |
| `/api/geocoding/reverse` | `GET` | `city`, `lat`, `lon` | Nominatim reverse geocoding |
| `/api/directions/walk` | `GET` | `city`, `fromLat`, `fromLon`, `toLat`, `toLon` | HeiGIT ORS walking route or `1.35x` Haversine heuristic fallback |
| `/api/vehicles` & `/api/vehicles/:id/location` | `GET` | `city`, `routeId` / `id` | Capability-gated live GPS via `OperatorProviderAdapter` (`unavailable` / `501` when no verified feed exists) |

---

## 2. How to Onboard a New Tamil Nadu City & Operator

**Prerequisite:** Obtain a verified, legally accessible GTFS static `.zip` (or official timetable converted to GTFS) for the target Tamil Nadu city. Never fabricate routes, stops, or schedules.

1. **Register City & Data Source in PostgreSQL**:
   - Ensure the city row exists in `cities` with `state_code = 'TN'`, accurate `center_lat/lon`, `bbox_min/max_lat/lon`, `district_name`, and `attribution_text`.
   - Insert curated hubs into `city_hubs` and register the source in `data_sources`.
2. **Validate the GTFS Archive**:
   ```powershell
   python scripts/gtfs-ingest/validate_gtfs.py --zip path/to/<city>-gtfs.zip --city <city_id>
   ```
   Confirm `errors_count == 0` and all stop coordinates fall within the city's Tamil Nadu bounding box.
3. **Import into PostgreSQL**:
   ```powershell
   $env:DATABASE_URL="postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit"
   scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py `
     --zip path/to/<city>-gtfs.zip `
     --city <city_id> `
     --source <source_id> `
     --version <dataset_version>
   ```
4. **Update Operator Metadata & Activate City**:
   - Set `agencies.operator_code`, `primary_mode_id`, and `provider_adapter` (`'static_gtfs'` or `'gtfs_rt_json'` if a verified live feed exists).
   - Update `cities SET is_active = TRUE, coverage_status = 'schedule_data_available' WHERE city_id = '<city_id>';`.
5. **Verify**:
   - Restart the API (`server.ts` automatically warms up all `is_active = TRUE` Tamil Nadu cities) and verify `GET /api/cities`, `GET /api/routes?city=<city_id>`, and the frontend city selector.

---

## 3. Data Providers, Licensing & Limitations

- **MTC Chennai (`ungalsoththu/ChennaiGTFS`)**: Community-compiled static GTFS (`4,611` routes, `5,580` stops, `47,047` trips). No `shapes.txt` (stop-to-stop fallback lines), no verified fare table (`fare.available = false`), and no open GTFS-RT feed (`supports_live_tracking = FALSE`).
- **CMRL & Suburban Rail (`ungalsoththu/ChennaiGTFS`)**: Registered in `data_sources`; pending multi-operator ingestion.
- **TNSTC Regional Divisions (Coimbatore, Madurai, Tiruchirappalli, Salem, Tirunelveli, etc.)**: No public GTFS or open developer APIs exist on `tnstc.in` or `data.gov.in`; cities remain in `integration_pending` / `not_yet_supported`.
- **Map & Geocoding Providers**: OpenStreetMap (ODbL 1.0) via OpenFreeMap vector tiles, Nominatim (`1 req/sec` limit), Photon, and HeiGIT OpenRouteService (`2,000 req/day` free tier with `1.35x` heuristic fallback).
