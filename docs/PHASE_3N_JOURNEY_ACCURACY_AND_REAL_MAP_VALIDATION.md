# ZTransit Phase 3N: Journey Accuracy and Real Map Validation Report

**Phase:** Phase 3N — Journey Walking-Leg Accuracy & Real Map Rendering Validation  
**Baseline Commit:** `4adeb2e`  
**Policy:** Zero production DB writes, zero unverified operator activations, zero weakened assertions, zero secrets committed.

---

## 1. Workstream A: Journey Walking-Leg Accuracy

### Initial Findings & Root Cause
- **Symptom**: Phase 3M mobile journey results displayed `Walk 0 m (~1 min)` when a passenger alighted directly at the destination bus stop.
- **Root Cause (`apps/api/src/modules/journey/raptorEngine.ts`)**:
  1. `findNearbyStops()` computed `walk_meters = Math.round(c.straight * WALK_DETOUR_FACTOR)` and unconditionally applied `Math.max(30, Math.round(walk_meters / WALK_SPEED_MPS))`, assigning **30 seconds** even when `walk_meters === 0`.
  2. `buildItinerary()` unconditionally pushed `WALK` legs for access, transfer, and egress regardless of whether `walk_meters` was `0`.
- **Behavior Before → After**:
  - *Before*: Origin/destination at exact stop (`walk_meters = 0`) emitted `Walk 0 m (~1 min)` and added 30s to `arrival_time` / `total_duration_seconds`.
  - *After*:
    - `findNearbyStops()` returns `walk_seconds = 0` when `walk_meters === 0`.
    - `buildItinerary()` omits `WALK` legs whenever `walk_meters === 0` (across access, transfer, and egress) and adds `0` seconds to `arrival_time` / `total_duration_seconds`, while preserving all non-zero walking legs (`distance_meters > 0`, `duration_seconds >= 30`).
- **Files Changed**:
  - `apps/api/src/modules/journey/raptorEngine.ts`: Zero-distance walking-leg omission & `walk_seconds = 0` fix.
  - `apps/api/tests/unit/raptor-engine.test.ts`: Added 6 regression scenarios (direct stop-to-stop with 0 walking legs, non-zero egress walk, non-zero access + transfer + egress multi-walk, duration & arrival-time consistency).
  - `apps/api/tests/integration/passenger-experience.test.ts`: Verified real Chennai itineraries never emit `WALK` legs with `distance_meters === 0`.
  - `apps/web/tests/e2e/chennai-passenger.spec.ts`: Added desktop & mobile assertions that `Walk 0 m` never appears on `/results`.

---

## 2. Workstream B: Real Map Rendering Validation

- **Map Provider & Dependencies (`apps/web/src/components/TransitMap.tsx`)**:
  - Uses MapLibre GL with `style: 'https://tiles.openfreemap.org/styles/liberty'`, which loads vector tile source `planet`, sprites (`sprites/ofm_f384/ofm.json` / `.png`), glyphs, and `.pbf` vector tiles from `tiles.openfreemap.org`. No API key required.
- **Isolated Real-Map Validation Path**:
  - Created `apps/web/playwright.real-map.config.ts`, `apps/web/tests/e2e-real-map/real-map.spec.ts`, and npm script `test:e2e:real-map` — completely separate from deterministic mocked-map `test:e2e`.
  - Does **not** mock any external map style, sprite, glyph, or tile requests.
- **Observed Outcomes**:
  - **Inside Sandbox (Offline)**: Blocked cleanly by `net::ERR_NAME_NOT_RESOLVED` on `https://tiles.openfreemap.org/styles/liberty` (honest failure, never masked).
  - **Outside Sandbox (Network Enabled)**: **PASSED (`1/1` in `22.7s`)** — `styles/liberty`, sprites, glyphs, and `.pbf` tiles loaded with HTTP `200`; `real-map-journey-desktop.png` confirms Chennai streets, neighborhoods (`Anna Nagar`, `Egmore`, `Koyambedu`, `Guindy`, `Adyar`), attribution, blue route polyline, and green/orange/red markers rendered cleanly (React 18 StrictMode double-mount abort `net::ERR_ABORTED` and missing `/favicon.ico` 404 noted and filtered explicitly).
- **Evidence Screenshots**: `C:\Users\ASH\.gemini\antigravity\brain\e1756135-79ae-40df-b02f-120301e163fc\scratch\phase3n_e2e\screenshots\real-map-desktop.png` and `real-map-journey-desktop.png`.

---

## 3. Full Verification Results (After Final Edit)

| Suite / Command | Outcome | Notes |
| --- | --- | --- |
| `npm --workspace=apps/web run test:e2e` | **PASSED (`13/13`, `1.8m`)** | Mocked tiles only; desktop, tablet `768×1024`, mobile `390×844` |
| `npm --workspace=apps/web run test:e2e:real-map` (sandbox) | **BLOCKED (Offline DNS)** | `net::ERR_NAME_NOT_RESOLVED` on `tiles.openfreemap.org` |
| `npm --workspace=apps/web run test:e2e:real-map` (network) | **PASSED (`1/1`, `22.7s`)** | Unmocked OpenFreeMap style, sprites, tiles, & journey markers |
| `vitest run apps/web/tests/passenger-ui.test.tsx` | **PASSED (`5/5`, `6.32s`)** | React SSR component contracts |
| `npm --prefix apps/api run test:unit` | **PASSED (`27/27`, `13.30s`)** | Includes 6 Workstream A walking-leg tests |
| `npm --prefix apps/api run test:integration` | **PASSED (`32/32`, `53.28s`)** | Live PostGIS `ztransit` + Workstream A check |
| `npm run typecheck`, `build:api`, `build:web` | **PASSED** | `11.67s` Vite production build |

---

## 4. Production Database Integrity Confirmation

- Read-only check on `ztransit`: `routes = 4,611`, `stops = 5,580`, `trips = 47,047`, `stop_times = 1,360,443`, `route_patterns = 3,934`, `calendars = 4` (100% unchanged).
- Remaining limitation: OpenFreeMap real-map validation requires outbound internet access (unavailable in offline CI sandboxes).
