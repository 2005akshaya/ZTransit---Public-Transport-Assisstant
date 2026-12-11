# ZTransit Phase 3M: Browser E2E and Real-World Frontend Validation Report

**Phase:** Phase 3M — Browser E2E & Real-World Frontend Validation  
**Baseline Commit:** `defe210`  
**Policy:** Zero production DB writes, zero new operator/city imports, zero commits.

---

## 1. Environment, Versions & Database Safety

- **Playwright (`@playwright/test`)**: `1.66.0` (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`)
- **System Chrome**: `158.0.8127.108` (`C:\Program Files\Google\Chrome\Application\chrome.exe`, headless)
- **Test Architecture**:
  - `apps/web/tests/e2e/run-e2e.mjs` enforces `TEST_DB_NAME === 'ztransit_phase3m_e2e'`, spawns `apps/api/dist/server.js` on isolated port `3100` (`DATABASE_URL` → `ztransit_phase3m_e2e`) and Vite on `5174` (`VITE_API_PROXY_TARGET=http://127.0.0.1:3100`), executes Playwright with 1 worker / 0 retries / 30s per-test timeout / 5m global timeout, and kills both process trees on exit.
- **Disposable Database Seed (`ztransit_phase3m_e2e`)**:
  - Seeded via `setup-e2e-db.py` + `import_gtfs.py` from `poc/data/mtc-gtfs.zip`:
    `routes = 4,611`, `stops = 5,580`, `trips = 47,047`, `stop_times = 1,360,443`, `route_patterns = 3,934`, `calendars = 4` (quarantined `'test'` and `'"/><script>alert(1)</script>'`), `cities = 12`.
- **Production `ztransit` Safety Confirmation**:
  - Read-only verification after all runs: `routes = 4,611`, `stops = 5,580`, `trips = 47,047`, `stop_times = 1,360,443`, `route_patterns = 3,934`, `calendars = 4`.
  - No leftover `chrome` processes (`0`) or listeners on ports `3100`/`5174` (`0`).

---

## 2. Browser E2E Scenario Results (`13/13` Passed in `58.6s`)

| # | Scenario | Viewport | Classification | Notes |
| --- | --- | --- | --- | --- |
| 1 | Application startup (`/api/health` + Home) | `1440×900` | **PASSED** | API 200, Home renders cleanly |
| 2 | City selection (`12` TN cities, Chennai active, others pending) | `1440×900` | **PASSED** | All 12 cities & coverage badges verified |
| 3 | Route discovery (scheduled `29A`, empty, `<script>alert(1)</script>`) | `1440×900` | **PASSED** | Safe JSX rendering, empty state shown |
| 4 | Discovery-only zero-trip route (`23C` / `10214`) | `1440×900` | **PASSED** | Shows `"Route Discovery Only — No Timetable Available"`, disabled `"View Departures"` |
| 5 | Stop discovery (`Adyar`, empty search) | `1440×900` | **PASSED** | Real PostGIS stops & empty state verified |
| 6 | Timetable & departures (`29A` / `18751`) + missing-shape note | `1440×900` | **PASSED** | Real departures, trip stop-times, dashed-line note verified |
| 7 | Map initialization & `29A` overlay | `1440×900` | **PASSED** | `canvas.maplibregl-canvas` rendered with stops & route line |
| 8 | Live tracking unavailable state (`BUS-101`) | `1440×900` | **PASSED** | `"Live Unavailable"` badge, honest `501` response, no fabricated buses |
| 9 | Desktop journey planning (real RAPTOR `Periyamedu → Guindy`) | `1440×900` | **PASSED** | Empty validation + itineraries match API |
| 10 | Mobile journey planning (`Periyamedu → Guindy`) + fixed nav | `390×844` | **PASSED** | Zero horizontal overflow; fixed bottom nav verified at bottom |
| 11 | Mobile map initialization + fixed nav | `390×844` | **PASSED** | Zero horizontal overflow; stop markers & zoom controls visible |
| 12a | Tablet responsive smoke (`/cities`, `/plan`, `/routes/18751`, `/stops`, `/live`) | `768×1024` | **PASSED** | Zero horizontal overflow after `Layout.tsx` fix |
| 12b | Mobile responsive smoke (`/cities`, `/plan`, `/routes/18751`, `/stops`, `/live`) | `390×844` | **PASSED** | Zero horizontal overflow |

---

## 3. Defects Found, Fixes & Investigation Notes

1. **Fixed Defect — Tablet (`768px`) Header Horizontal Overflow (`apps/web/src/components/Layout.tsx`)**:
   - *Cause*: At `md:` (`768px`), the 7-link desktop `<nav>` (`px-3 py-2 text-sm`) overflowed `768px` to `scrollWidth = 856px`.
   - *Fix*: Adjusted `md:` nav spacing/text (`gap-0.5 lg:gap-1`, `px-2 py-2 text-xs lg:px-3 lg:text-sm`, icon `h-3.5 w-3.5 lg:h-4 lg:w-4`). Verified `scrollWidth <= 769` across all tablet smoke pages.
2. **Mobile Fixed Bottom Navigation & Full-Page Screenshots**:
   - Viewport-only mobile screenshots (`11b`, `12b`, `13b` at `390×844`) confirm the `position: fixed; bottom: 0` mobile nav bar sits cleanly anchored at the bottom (`bottom = 844px`) without overlapping content (`pb-24`). Its mid-image appearance in earlier `fullPage: true` captures was Chromium's full-page stitch artifact.
3. **`"Walk 0 m (~1 min)"` Investigation (`apps/api/src/modules/journey/raptorEngine.ts`)**:
   - Confirmed in `raptorEngine.ts:169–170`: when an itinerary alights directly at the selected destination stop (`straight = 0`), `walk_meters = 0` and `walk_seconds = Math.max(30, 0) = 30s`, which rounds to `~1 min` in the UI.
4. **Suspected Stale Search Race (Unconfirmed)**:
   - On `Routes` / `Stops`, an initial unfiltered fetch runs on mount before a fast search submit; not reproduced in the passing suite, documented as an unconfirmed edge case.

---

## 4. Mocked External Dependencies & Explicit Limitations

- **Mocked External Hosts (`chennai-passenger.spec.ts`)**: Only `tiles.openfreemap.org` and `*.tile.openstreetmap.org` are fulfilled locally (`{ version: 8, sources: {}, layers: [] }` for style, `204` for tiles) so MapLibre initializes offline. All internal `/api/*` calls hit the real backend + `ztransit_phase3m_e2e`.
- **Unverified Limitation**: **Real OpenFreeMap vector map-tile rendering** is **explicitly unverified** in this offline sandbox; the blank map background in screenshots is exclusively caused by the mocked empty style.

---

## 5. Console, Network & Regression Suite Results

- **Browser Console / Network**: `0` uncaught `pageerror`s, `0` unexpected `/api/*` `4xx`/`5xx` responses (only the expected `501` on `GET /api/vehicles/BUS-101/location` when no live feed exists).
- **Artifacts**: Screenshots & `request-timings.jsonl` stored in `C:\Users\ASH\.gemini\antigravity\brain\e1756135-79ae-40df-b02f-120301e163fc\scratch\phase3m_e2e\`.
- **Full Verification Commands (All Passed After Final Edit)**:
  - `npm --workspace=apps/web run test:e2e`: **13/13 passed** (`58.6s`)
  - `d:\ZTransit\node_modules\.bin\vitest.cmd run d:\ZTransit\apps\web\tests\passenger-ui.test.tsx`: **5/5 passed** (`2.28s`)
  - `npm --prefix d:\ZTransit\apps\api run test:unit`: **5/5 files, 26/26 passed** (`12.67s`)
  - `npm --prefix d:\ZTransit\apps\api run test:integration`: **4/4 files, 32/32 passed** (`38.45s`)
  - `npm run typecheck`: Passed (`@ztransit/shared`, `@ztransit/api`, `@ztransit/web`)
  - `npm run build:api` & `npm run build:web`: Both passed (`9.07s` Vite build)

---

## 6. Git Status (Uncommitted)

- **Modified**: `apps/web/package.json`, `apps/web/src/components/Layout.tsx`, `apps/web/vite.config.ts`, `package-lock.json`
- **Untracked Phase 3M**: `apps/web/playwright.config.ts`, `apps/web/tests/e2e/`, `apps/web/test-results/`, `docs/PHASE_3M_BROWSER_E2E_VALIDATION_REPORT.md`
- **Preserved**: `D docs/ZTransit-Final-Project-Report.md` and `?? docs/PHASE_3B`..`3K_A` reports.
