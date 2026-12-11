# 2. Phase 9 Testing Report

**Date:** 2026-12-11  
**Test Environment:** `postgis/postgis:16-3.4` (`mtc-gtfs-0.1` loaded), Node.js `v24.18.0`, Vitest `v2.1.9`, Supertest, Vite `v6.4.6`

---

## 1. Automated Backend & Geospatial Test Suite (`npm run test:api`)

**Result:** **`24 / 24` tests passed across `4` test files.**

| Test File | Scope | Passed | Observed Duration |
| --- | --- | --- | --- |
| `tests/unit/raptor-engine.test.ts` | Multi-criteria RAPTOR, calendars, `>= 5 min` buffer, `arriveBy`, `< 500 m` walk, edge cases | `6 / 6` | `21 ms` |
| `tests/unit/tracking-and-geo.test.ts` | WGS84 coordinate validation (`0,0`/`NaN`/bounds), freshness SLAs (`<=90s`/`91-300s`/`>300s`), GTFS-RT entity parsing & route filtering | `3 / 3` | `11 ms` |
| `tests/unit/adapters-and-validation.test.ts` | Env validation, circuit breaker, 503→200 retry, heuristic walk fallback, 400/404 envelopes | `5 / 5` | `362 ms` |
| `tests/integration/endpoints.test.ts` | Live PostGIS `health`, `routes`, `routes/:id`, `stops`, `stops/nearby`, `schedules`, `journeys/search`, `directions/walk`, `geocoding` (Nominatim/Photon), and `vehicles` / `vehicles/:id/location` (`unavailable` for Chennai) | `10 / 10` | `68,632 ms` (incl. `~20 s` snapshot warmup) |

---

## 2. TypeScript & Production Build Verification

- `npm run typecheck` (`packages/shared`, `apps/api`, `apps/web`): **0 errors** (verified on Phase 8/9 code).
- `npm run build:api` & `npm run build:web`: **Clean compilation** producing `apps/api/dist/` and `apps/web/dist/` (`index.html`, CSS, and JS bundles).
