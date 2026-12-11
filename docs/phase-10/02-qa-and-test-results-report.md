# 2. Unit, Integration & Final QA Report — ZTransit

**Date:** 2026-12-11  
**Test Runner:** Vitest `v2.1.9` + Supertest `v7.0.0`  
**Database:** `postgis/postgis:16-3.4` (`mtc-gtfs-0.1`: `4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` `stop_times`, `3,934` route patterns)

---

## 1. Unit Test Results (`20 / 20` Passed)

| Test Suite | File | Passed | Duration | Verified Scenarios |
| --- | --- | --- | --- | --- |
| **RAPTOR Journey Engine** | [`raptor-engine.test.ts`](../../apps/api/tests/unit/raptor-engine.test.ts) | `6 / 6` | `49 ms` | Weekday/Weekend/`calendar_dates` resolution, `>= 5 min` transfer buffer enforcement, `fastest` / `fewest_transfers` / `least_walking` ranking, `arriveBySecs` filtering, `< 500 m` walk-only trip, holiday & unreachable stop graceful handling. |
| **Adapters & Middleware** | [`adapters-and-validation.test.ts`](../../apps/api/tests/unit/adapters-and-validation.test.ts) | `5 / 5` | `465 ms` | Zod env validation, `CircuitBreaker` threshold open, `503 -> 200` retry, `buildHeuristicWalk` `1.35x` estimate, `400 VALIDATION_ERROR` & `404 ROUTE_NOT_FOUND` JSON envelopes. |
| **External API Edge Cases** | [`external-apis.test.ts`](../../apps/api/tests/unit/external-apis.test.ts) | `6 / 6` | `4,772 ms` | `AbortController` timeout (`504 UpstreamTimeoutError`), `429` retry + empty result handling, Zod rejection of malformed Photon/Nominatim JSON (`502`), `24h` LRU geocode cache hit, ORS `403` heuristic fallback, Photon `502` (3 attempts) → Nominatim fallback. |
| **GTFS-RT & Geo Validation** | [`tracking-and-geo.test.ts`](../../apps/api/tests/unit/tracking-and-geo.test.ts) | `3 / 3` | `15 ms` | WGS84 bounds (`0,0`, `NaN`, out-of-range rejection), freshness SLAs (`<=90s` live, `91-300s` stale, `>300s` suppressed), GTFS-RT JSON parsing & route filtering. |

---

## 2. Live Integration Test Results (`10 / 10` Passed)

**Suite:** [`endpoints.test.ts`](../../apps/api/tests/integration/endpoints.test.ts) — `58,582 ms` total (includes `~20 s` cold snapshot hydration of `47,047` trips into memory).

| # | Test Case | Status | Observed Verification |
| --- | --- | --- | --- |
| 1 | PostgreSQL/PostGIS & Chennai GTFS check | **PASS** | `dbReady = true`, `hasChennaiData = true` |
| 2 | `GET /api/health` | **PASS** | `200 OK`, PostGIS `3.4`, `routes: 4611`, `stops: 5580`, `live_vehicle_tracking_chennai: false` |
| 3 | `GET /api/routes?q=21G` | **PASS** | `200 OK`, `provenance: "scheduled"`, `route_short_name` matches `21G` |
| 4 | `GET /api/routes/18751` & `404` unknown | **PASS** | `200 OK` (`29A` directional patterns & stops); `404 NOT_FOUND` on invalid ID |
| 5 | `GET /api/stops` & `/api/stops/nearby` | **PASS** | `200 OK` (`326 ms`), PostGIS `ST_DWithin` sorted stops + `serving_routes` |
| 6 | `GET /api/schedules/:tripId` & `/route/:routeId` & `404` | **PASS** | `200 OK`, `stop_times` + `calendar` (`11271`), departures (`18751`), `404` missing trip |
| 7 | `GET /api/journeys/search` (walk, depart, arrive, text) | **PASS** | `200 OK` (`8,721 ms` across 4 sub-requests), `<500m` walk-only, `fewest_transfers`, `arriveTime=09:30`, `originQuery`/`destQuery` |
| 8 | `GET /api/directions/walk` | **PASS** | `200 OK`, valid `LineString` geometry, `provenance: "estimated"` |
| 9 | `GET /api/vehicles` & `/api/vehicles/:id/location` | **PASS** | `200` (`live_available: false`, `vehicles: []`) & `501` (`provenance: "unavailable"`) |
| 10 | `GET /api/geocoding/search` & `/reverse` | **PASS** | `200 OK` (`847 ms`), live Photon/Nominatim resolving `Adyar` and `Chennai` |

---

## 3. Postman Collection Coverage

- **Collection:** [`ZTransit-API.postman_collection.json`](../../postman/ZTransit-API.postman_collection.json) (`ZTransit API Testing`, 18 requests across 5 folders).
- **Environment:** [`ZTransit-Local.postman_environment.json`](../../postman/ZTransit-Local.postman_environment.json).
- Every request includes `pm.test(...)` assertions verifying HTTP status codes, JSON structure, `provenance` tags, and negative error envelopes (`400`, `404`, `501`).

---

## 4. Final QA Release Verdict

**Status: APPROVED FOR INTERNSHIP / MVP DEMONSTRATION**

- **All Automated Checks Green:** `30 / 30` Vitest unit & live integration tests pass; `npm run typecheck` (`shared`, `api`, `web`), `npm run build:api`, and `npm run build:web` compile cleanly with zero errors.
- **Known Limitations (Transparently Disclosed):**
  1. **No Live MTC Bus GPS:** Chennai live tracking remains disabled (`live_available: false`) because no verified official GTFS-RT feed exists.
  2. **ORS Key Optional:** Without `ORS_API_KEY`, walking paths use the `1.35x` Haversine heuristic (`provenance: "estimated"`).
  3. **Community GTFS Redistribution:** `mtc-gtfs.zip` (`ungalsoththu/ChennaiGTFS`) is community-compiled; formal MTC/CUMTA licensing clearance is required before any commercial public launch.
