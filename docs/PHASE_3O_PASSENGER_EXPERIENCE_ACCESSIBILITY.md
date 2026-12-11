# Phase 3O: Passenger Experience, Accessibility and Edge-Case Hardening

**Repository:** `D:\ZTransit`
**Baseline commit:** `5e5fca0` (`fix(journey): improve walking-leg accuracy and validate real maps`)
**Scope:** Search reliability, journey result clarity, error/empty state recovery, accessibility, and responsive validation across Chennai MTC and Tamil Nadu city views.

---

## 1. Workstreams Implemented

### A. Search Reliability & Stale-Response Protection
- **`apps/web/src/api/client.ts`**:
  - Added `isAbortError(err)` helper to cleanly distinguish intentional request cancellations from real errors.
  - Added `signal?: AbortSignal` parameter to `requestJson`, `searchRoutes`, `getRouteDetail`, `searchStops`, `getNearbyStops`, `autocompleteLocations`, and `searchJourneys`.
  - Normalized network/parse failures into passenger-friendly `ApiClientError` messages (`NETWORK_ERROR`, `INVALID_RESPONSE`) without leaking stack traces or internal details.
- **`apps/web/src/components/LocationInput.tsx`**:
  - Added `AbortController` + monotonic `reqIdRef` stale-response guard on debounced autocomplete queries (`220ms`).
  - Cleared suggestions and aborted pending autocomplete requests on `selectedCityId` change and component unmount.
  - Added `Escape` key handler to close the autocomplete listbox.
- **`apps/web/src/pages/RouteDetailsPage.tsx`**:
  - Added `AbortController` + `reqIdRef` guard for both route search and route detail requests, ignoring aborted/stale responses.
  - Cleared stale `routes`, `detail`, `error`, and `selectedAgencyId` on `selectedCityId` changes.
  - Connected `onRetry` on `<ErrorBanner>` to `loadRouteData`.
- **`apps/web/src/pages/NearbyStopsPage.tsx`**:
  - Added `AbortController` + `reqIdRef` guard for both PostGIS nearby queries and text stop searches, aborting on unmount.
  - Cleared `stopQuery` and `stops` on `selectedCityId` change.
  - Connected mode-aware `onRetry` on `<ErrorBanner>` so retrying a failed text stop search re-runs text search rather than nearby GPS search.
- **`apps/web/src/pages/JourneyResultsPage.tsx`**:
  - Added `AbortController` + `reqIdRef` guard on `fetchResults` with unmount cleanup.

### B. Journey Result Clarity
- **`apps/web/src/pages/JourneyResultsPage.tsx`**:
  - Displayed `"No walking"` instead of `"Walk 0 m"` when `itin.total_walk_meters === 0`.
  - Added explicit transfer badges (`Transfer at <stop_name>`) before transfer bus legs and labeled intermediate transfer walks (`Transfer walk: ...`) with `from_stop → to_stop` context.

### C. Error & Empty States
- **`apps/web/src/components/TransitMap.tsx`**:
  - Replaced silent `map.on('error', () => {})` with a non-blocking `tileWarning` status banner when OpenFreeMap base style/tile resources fail, while keeping route lines and stop markers usable.
- **`apps/web/src/pages/RouteDetailsPage.tsx` & `NearbyStopsPage.tsx`**:
  - Added working `Retry` actions on recoverable API errors.

### D. Accessibility (Keyboard & Touch Targets)
- **`apps/web/src/components/Layout.tsx`**:
  - Added document-level `Escape` key handler to close the city selector dropdown.
  - Added `aria-haspopup="menu"` and `focus-visible:ring-2` on the city selector trigger.
  - Added `min-h-[44px]` touch targets and `focus-visible:ring-2` rings to mobile bottom navigation links.
- **`apps/web/src/components/LocationInput.tsx`**:
  - Added combobox semantics (`role="combobox"`, `aria-autocomplete="list"`, `aria-expanded`, `aria-controls="${id}-listbox"`).
- **`apps/web/src/pages/JourneyResultsPage.tsx`**:
  - Made itinerary cards keyboard-focusable and selectable (`role="button"`, `tabIndex={0}`, `aria-pressed={isSelected}`, `Enter`/`Space` handling, `focus-visible:ring-2`).

---

## 2. Verification & Regression Results

| Check | Command | Result |
|---|---|---|
| Workspace Typecheck (`shared`, `api`, `web`) | `npm run typecheck` | **Passed** |
| API Production Build | `npm run build:api` | **Passed** |
| Web Production Build | `npm run build:web` | **Passed** |
| Web UI Contract Tests (`vitest`) | `npm --workspace=apps/web exec -- vitest run tests/passenger-ui.test.tsx` | **9/9 passed** |
| API Unit Tests (`vitest`) | `npm --prefix d:\ZTransit\apps\api run test:unit` | **27/27 passed** |
| API Integration Tests (`vitest`) | `npm --prefix d:\ZTransit\apps\api run test:integration` | **32/32 passed** |
| Playwright Browser E2E (`ztransit_phase3m_e2e`) | `npm --workspace=apps/web run test:e2e` | **16/16 passed** (desktop `1440×900`, tablet `768×1024`, mobile `390×844`) |

---

## 3. Production Database Safety Confirmation

Read-only verification against `ztransit` after all tests:
- `routes`: `4,611`
- `stops`: `5,580`
- `trips`: `47,047`
- `stop_times`: `1,360,443`
- `route_patterns`: `3,934`
- `calendars`: `4`

Production data remains completely untouched.
