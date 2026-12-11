# ZTransit Phase 3L: Chennai MTC Passenger Experience Validation

**Phase:** Phase 3L — Chennai MTC Passenger Experience Validation  
**Baseline Commit:** `7656f85`  
**Policy:** Zero production DB writes, zero new operator/city imports, zero fabricated data, zero commits.

---

## 1. Environment Reconnaissance

- **Git Branch & Baseline**: `main` at `7656f85 fix(mtc): harden service calendars and expose route availability`.
- **Installed Test Tooling**:
  - `@ztransit/api`: **Vitest 2.1.9 + Supertest 7.0.0** (`tests/unit`, `tests/integration`, `tests/external`).
  - `@ztransit/web`: **React 18.3.1 + `react-dom/server`** + monorepo root **Vitest** (`node_modules/.bin/vitest.cmd`). No Playwright / `@testing-library/react` / `jsdom` installed; live Chrome browser automation remains unavailable in this environment (blocked by Chrome DevTools connectivity).
- **Application Routes Verified (`apps/web/src/App.tsx`)**: `/`, `/cities`, `/plan`, `/results`, `/routes`, `/routes/:id`, `/stops`, `/map`, `/schedules/route/:routeId`, `/schedules/:tripId`, `/live`.

---

## 2. 10-Workflow Validation Matrix

| # | Passenger Workflow | Preconditions | Test Action | Expected Result | Data Source / Fixture | Test Layer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Tamil Nadu city selection & Chennai active coverage | `12` TN cities seeded | `GET /api/cities`; render `CitiesPage` | Chennai `is_active: true`, `schedule_data_available`; 11 others inactive | `ztransit` `cities` + UI fixture | API Integration + Component |
| 2 | Route discovery & search (scheduled route) | Active Chennai MTC | `GET /api/routes?city=chennai&q=29A` | `provenance: 'scheduled'`, `availability: { route_discovery: true, schedule_data: true, journey_planning: true }` | `ztransit` route `18751` | API Integration |
| 3 | Discovery-only route with zero trips | `677` zero-trip routes | `GET /api/routes?q=23C`, `/api/routes/10214`, `/api/schedules/route/10214` | Discoverable (`route_discovery: true`), `schedule_data: false`, `journey_planning: false`, `patterns: []`, `departures: []` | `ztransit` route `10214` | API Integration + `RouteDetailsPage` |
| 4 | Stop search & nearby spatial lookup | `5,580` MTC stops | `GET /api/stops?q=Adyar`, `/api/stops/nearby` | Verified stop names & coordinates; spatial radius results | `ztransit` `stops` (PostGIS) | API Integration |
| 5 | Route details & ordered stops | Route `18751` (`29A`) | `GET /api/routes/18751?city=chennai` | Directional patterns, ordered stops, `> 5` stops | `ztransit` `route_patterns` | API Integration |
| 6 | Departures & trip schedule accuracy | `4` active calendars | `GET /api/schedules/route/18751`, `GET /api/schedules/:tripId` | Non-empty departures, valid monotonic `stop_times`, only `Regular`/`HSC`/`Hybrid`/`Weekend` `service_id`s | `ztransit` `trips` + `stop_times` | API Integration |
| 7 | Journey planning including transfers | Active RAPTOR snapshot | `GET /api/journeys/search?maxTransfers=2` | Direct/transfer itineraries, valid boarding/alighting stops, `fare.available: false` (never fabricated) | `ztransit` RAPTOR | API Integration |
| 8 | Map rendering & missing-shape messaging | Static GTFS without `shapes.txt` | Inspect `pattern.has_shape_geometry` & `geometry`; render `MapPage` | `has_shape_geometry: false`, `LineString` fallback coordinates match stops | `ztransit` route `18751` + `MapPage` | API Integration + Component |
| 9 | Live tracking unavailable-feed messaging | No live GPS feed | `GET /api/vehicles?city=chennai`, `/api/vehicles/BUS-101/location`; render `LiveTrackingPage` | `live_available: false`, `provenance: 'unavailable'`, `vehicles: []`, `"Live Unavailable"` badge | Live tracking adapter + `LiveTrackingPage` | API Integration + Component |
| 10 | Invalid inputs, empty states, API failures | Invalid coords, unknown ID, inactive city | Unmatched `q`, `/api/routes/NONEXISTENT`, `originLat=abc`, `city=madurai` | `200 []`, `404 NOT_FOUND`, `400 VALIDATION_ERROR`, `404`; `EmptyState`/`ErrorBanner`/`LoadingSpinner` render cleanly | API error handler + `StatusStates` | API Integration + Component |

---

## 3. Test Files Added

1. [apps/api/tests/integration/passenger-experience.test.ts](file:///d:/ZTransit/apps/api/tests/integration/passenger-experience.test.ts) — `8` integration test suites covering all `10` end-to-end passenger workflows against live PostgreSQL/PostGIS (`ztransit`).
2. [apps/web/tests/passenger-ui.test.tsx](file:///d:/ZTransit/apps/web/tests/passenger-ui.test.tsx) — `5` React SSR (`renderToStaticMarkup`) component contract tests covering `ProvenanceBadge`, `StatusStates`, `CitiesPage`, `LiveTrackingPage`, and `MapPage`.

---

## 4. Test Execution Results & Limitations

- **`apps/web/tests/passenger-ui.test.tsx`**: **5/5 passed** (`3.62s`).
- **`npm --prefix d:\ZTransit\apps\api run test:unit`**: **5/5 files, 26/26 passed**.
- **`npm --prefix d:\ZTransit\apps\api run test:integration`**: **4/4 files, 32/32 passed** (including all `8` tests in `passenger-experience.test.ts`).
- **`npm run typecheck`**, **`npm run build:api`**, **`npm run build:web`**: All passed.
- **Browser Validation Status**: **Not executed** (no Playwright installed and Chrome DevTools connectivity unavailable in this environment; UI behavior verified via React SSR component rendering + TypeScript/Vite build instead).
- **Production DB Counts (read-only)**: Unchanged (`routes: 4,611`, `stops: 5,580`, `trips: 47,047`, `stop_times: 1,360,443`, `route_patterns: 3,934`, `calendars: 4`).
- **Proposed Commit Message**: `test(e2e): add Chennai MTC passenger-experience and UI contract tests`
