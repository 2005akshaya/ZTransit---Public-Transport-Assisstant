# Phase 3Q: Real-World Passenger Validation & Operational Reliability

**Repository:** `D:\ZTransit`
**Baseline commit:** `87c24f8` (`fix(security): make Express trust proxy opt-in via TRUST_PROXY`)
**Active dataset:** Chennai MTC (`ztransit` read-only audit; `ztransit_phase3p_test` / `ztransit_phase3m_e2e` for isolated execution)

---

## 1. Phase 3Q-A: Baseline Inspection
- **Confirmed Functionality**: 12 Tamil Nadu cities registered (Chennai active; 11 cities honestly gated as pending/unsupported), route & stop discovery, PostGIS nearby stops, route pattern/departure inspection, RAPTOR 0–2 transfer journey planning, MapLibre interactive maps with fallback line geometry, honest `501 / Live Unavailable` vehicle tracking, and Phase 3O/3P search/security/performance protections.
- **Confirmed Baseline Counts (`ztransit`)**: `4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` `stop_times`, `3,934` `route_patterns`, `4` `calendars`.

---

## 2. Phase 3Q-B: Real Passenger Journey Validation (12 Scenarios)

| Scenario | Evidence / Outcome | Status |
|---|---|---|
| Direct bus journey (`Perambur Bus Terminus` → `Binny Mill Canteen`, `maxTransfers=0`) | Route `29E R`, 5 itineraries, `trip_id` / `scheduled_departure` / `scheduled_arrival` matched `trips` + `stop_times` in SQL | **Verified** |
| Transfer journey (`Periyamedu` → `Guindy`, `maxTransfers=2`) | 5 itineraries including 2-transfer itinerary (`total_wait_seconds: 779` >= 300s buffer) | **Verified** |
| Nearby stop discovery (`13.0827, 80.2707`, 600m) | 15 stops returned; nearest `Periyamedu` at `110.7 m` | **Verified** |
| Discovery-only route (`route_id=18761`, zero trips) | `availability: { route_discovery: true, schedule_data: false, journey_planning: false }`, 0 patterns | **Verified** |
| No available journey (`23:58` late-night query) | HTTP 200 `{ status: 'no_route_found', itineraries: [] }` | **Verified** |
| Out-of-bounds origin (Coimbatore coords in Chennai) | HTTP 400 `VALIDATION_ERROR` (cross-city routing blocked) | **Verified** |
| Same origin & destination (`13.0827, 80.2707` → same) | **Before**: `distance_meters: 0, duration_seconds: 30`. **After**: `distance_meters: 0, duration_seconds: 0, legs: []` | **Fixed & Verified** |
| Early morning (`05:30`) & late night (`22:15`) | 5 itineraries returned for each | **Verified** |
| Sunday vs Weekday (`2026-12-13` Sunday) | Only `Regular` (Mon–Sun) service used; `HSC` (Mon–Sat) excluded | **Verified** |
| Calendar boundary dates (`2024-05-01` .. `2030-05-01`) | **Before**: `2024-04-30` returned 5 itineraries & `2030-05-01` returned 0 (UTC timezone shift). **After**: `2024-04-30` -> 0, `2024-05-01` -> 5, `2030-05-01` -> 5, `2030-05-02` -> 0 | **Fixed & Verified** |
| Route with missing `shapes.txt` (`18751`) | HTTP 200, 1 pattern, `has_shape_geometry: false` (uses stop-to-stop geometry) | **Verified** |

---

## 3. Phase 3Q-C: GTFS Data Reliability Audit (Read-Only on `ztransit`)
- **Trips missing calendars**: `0`
- **Stop times missing stop or trip**: `0`
- **Invalid `departure_secs < arrival_secs`**: `0`
- **Non-monotonic stop-time sequences**: `0`
- **Trips with `< 2` stops**: `0`
- **Patterns with invalid `representative_trip_id` or `trip_count <= 0`**: `0`
- **Stops outside Chennai bounding box or `(0, 0)`**: `0`
- **Suspicious calendar `service_id` values**: `0`
- **Routes without trips**: `677` — *Classification*: **Upstream source limitation** (preserved for route discovery; `availability.schedule_data = false`).
- **Missing `shapes.txt` geometry**: `0` of `3,934` patterns have `has_shape_geometry = true` — *Classification*: **Upstream source limitation** (fallback stop-to-stop geometry used).
- **Calendar validity window**: 4 calendars (`HSC`, `Hybrid`, `Regular`, `Weekend`) span `2024-05-01` to `2030-05-01`, `0` `calendar_dates` holiday exceptions — *Classification*: **Upstream source limitation** (open-ended static validity window from `ChennaiGTFS`).

---

## 4. Phase 3Q-D & 3Q-E: Operational Reliability & Passenger Experience
- **Defects Discovered & Fixed**:
  1. **Service-Calendar Off-By-One Timezone Bug (`apps/api/src/modules/journey/timetableStore.ts`)**: `pg` parsed SQL `DATE` columns into local midnight (`Asia/Kolkata`, UTC+05:30), and `.toISOString().slice(0, 10)` converted them to UTC, shifting `start_date` and `end_date` backward by 1 day (`2024-05-01` → `2024-04-30`, `2030-05-01` → `2030-04-30`). Fixed using `TO_CHAR(start_date, 'YYYY-MM-DD')` / `TO_CHAR(end_date, 'YYYY-MM-DD')` / `TO_CHAR(service_date, 'YYYY-MM-DD')`.
  2. **Same-Location Artificial 30s Walk (`apps/api/src/modules/journey/journey.service.ts`)**: Identical origin/destination (`straightMeters < 1`) previously called `computeWalkingRoute`, returning `duration_seconds: 30` for `0 m`. Fixed to return `0 m`, `0 s`, `legs: []`.
- **Verified Existing Controls**: `AbortController` + `reqIdRef` stale-response protection, `ErrorBanner` retry recovery, `maplibre` non-blocking tile warning, honest unavailable live-tracking state, and responsive desktop/tablet/mobile layouts.

---

## 5. Phase 3Q-F: Test Results
- `npm run typecheck`: **Passed** (`@ztransit/shared`, `@ztransit/api`, `@ztransit/web`)
- `npm run build:api` & `npm run build:web`: **Passed**
- `npm --prefix d:\ZTransit\apps\api run test:unit`: **27/27 passed**
- `npm --prefix d:\ZTransit\apps\api run test:integration`: **39/39 passed** (includes new Phase 3Q calendar-boundary & same-origin-destination regression test in `passenger-experience.test.ts`)
- `npm --workspace=apps/web exec -- vitest run tests/passenger-ui.test.tsx`: **9/9 passed**
- `npm --workspace=apps/web run test:e2e`: **16/16 passed** (desktop `1440×900`, tablet `768×1024`, mobile `390×844` against `ztransit_phase3m_e2e`)

---

## 6. Production Database Impact & Known Limitations
- **Production `ztransit` DB (read-only verification)**: `routes: 4611`, `stops: 5580`, `trips: 47047`, `stop_times: 1360443`, `route_patterns: 3934`, `calendars: 4`. Zero production records modified.
- **Known Limitations**:
  1. Chennai MTC `ChennaiGTFS` lacks `shapes.txt`, `calendar_dates.txt`, fare tables, and live GPS feeds.
  2. `npm audit --omit=dev` remains blocked by sandbox proxy policy (`403 Forbidden` to `registry.npmjs.org`) and should run in networked CI/CD.
  3. Migration `005_performance_indexes.sql` awaits production deployment authorization.

**Status: Ready with documented non-blocking risks.**
