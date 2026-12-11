# Phase 3R: Transit Data Freshness, Source Provenance & Service Accuracy

**Repository:** `D:\ZTransit`
**Baseline commit:** `d6e8f1a` (`feat(reliability): improve real-world passenger journey validation`)
**Principle:** *ZTransit must distinguish what it knows, what it can verify, and what it does not know.*

---

## 1. Existing Provenance Gaps (Phase 3R-A Audit)
- `dataset_imports` recorded `imported_at`, `last_verified_at`, `dataset_version` (`mtc-gtfs-0.1`), `file_sha256`, `validation_errors_count`, and `validation_warnings_count`, but lacked `source_updated_at`, `retrieved_at`, `importer_version`, `is_active`, and a `'rolled_back'` status value.
- `feed_start_date` and `feed_end_date` were `NULL` on `dataset_imports` (`import_id = 1`) because `ChennaiGTFS` (`mtc-gtfs.zip`) omits `feed_info.txt`, even though `calendars` spans `2024-05-01` to `2030-05-01`.
- Neither the API nor the UI surfaced an explicit freshness classification or non-technical passenger transparency notices explaining unverified update dates or missing holiday exceptions.

---

## 2. Freshness Model & Thresholds (Phase 3R-B)
Implemented in `apps/api/src/modules/provenance/freshness.ts` (`evaluateDatasetFreshness`) with configurable defaults:
- `freshMaxAgeDays = 30`: `fresh` only when verified `source_updated_at` is `<= 30` days old and service period has not ended.
- `agingMaxAgeDays = 90`: `aging` when `source_updated_at` is `31..90` days old; `stale` when `> 90` days old.
- `expired`: `service_end_date < today` (takes precedence over `source_updated_at`).
- `unknown`: `source_updated_at` is `NULL` (cannot verify upstream update date) and service period has not ended. A future calendar end date or recent `imported_at` never promotes a dataset to `fresh`.
- `unavailable`: no active `loaded` dataset exists for the city.
- Diagnostics thresholds: `importGapWarnDays = 60`, `countDropWarnPct = 20%` drop in `routes`/`stops`/`trips` vs. prior `superseded` import, plus `failed_imports_count`, `rolled_back_imports_count`, and `multiple_active_datasets`.

---

## 3. Schema Changes (Phase 3R-C)
Created `db/migrations/006_dataset_provenance_freshness.sql` (tested idempotently on `ztransit_phase3p_test`; NOT executed on production `ztransit`):
- Added `source_updated_at TIMESTAMPTZ`, `retrieved_at TIMESTAMPTZ`, `importer_version TEXT`, `is_active BOOLEAN NOT NULL DEFAULT FALSE` to `dataset_imports`.
- Extended `dataset_imports_status_check` to include `'rolled_back'` so rollback history is preserved.
- Synced `is_active = (status = 'loaded')`.

---

## 4. API & Frontend Changes (Phase 3R-D & 3R-E)
- **Shared Types (`packages/shared/src/index.ts`)**: Added `DatasetFreshnessStatus`, `ProvenanceDiagnosticsDto`, and `CityProvenanceDto`.
- **Provenance Repository (`apps/api/src/modules/provenance/provenance.repository.ts`)**: Queries `dataset_imports`, `data_sources`, `calendars` min/max dates, `calendar_dates` count, `shapes` count, and zero-trip route count. Automatically adapts to both pre-006 (`ztransit`) and post-006 (`ztransit_phase3p_test`) schemas.
- **Endpoint (`GET /api/cities/:cityId/provenance`)**: Wired in `cities.router.ts` and `cities.controller.ts`. Returns `freshness_status: 'unknown'` for Chennai (`source_updated_at: null`, `service_start_date: '2024-05-01'`, `service_end_date: '2030-05-01'`) and `'unavailable'` for inactive cities (e.g. Madurai).
- **Frontend Transparency (`apps/web/src/api/client.ts`, `apps/web/src/pages/HomePage.tsx`)**: Fetches `getCityProvenance` for the active city and displays concise passenger notices (`Scheduled timetable available.`, `Data update date not verified.`, `Live bus tracking is unavailable.`, `Some holiday service changes may not be reflected.`) without fabricating update dates.

---

## 5. Test Results
- `npm --workspace=packages/shared run build` & `npm run typecheck`: **Passed**
- `npm run build:api` & `npm run build:web`: **Passed**
- `npm --prefix d:\ZTransit\apps\api run test:unit`: **32/32 passed** (includes 5 fixed-clock freshness tests in `freshness-and-provenance.test.ts`)
- `npm --prefix d:\ZTransit\apps\api run test:integration`: **42/42 passed** (includes 3 provenance API tests in `provenance-api.test.ts`)
- `npm --workspace=apps/web exec -- vitest run tests/passenger-ui.test.tsx`: **9/9 passed**
- `npm --workspace=apps/web run test:e2e`: **16/16 passed** (Chrome against `ztransit_phase3m_e2e`)

---

## 6. Production Database Impact & Deployment Instructions
- **Production `ztransit` DB (read-only verification)**: `routes: 4611`, `stops: 5580`, `trips: 47047`, `stop_times: 1360443`, `route_patterns: 3934`, `calendars: 4`. Zero production records modified.
- **Deployment**: Apply `db/migrations/006_dataset_provenance_freshness.sql` (and `005_performance_indexes.sql`) to production when authorized; existing API code remains backward-compatible before and after applying `006`.
- **Known Limitations**: Upstream `ChennaiGTFS` provides no authoritative `source_updated_at` timestamp, `shapes.txt`, or `calendar_dates.txt` holiday exceptions; CMRL, SRR, and Madurai remain blocked pending source validation and authorization.
