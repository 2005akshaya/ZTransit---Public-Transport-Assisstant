# Phase 3S: Import Lifecycle Integrity, Dataset Versioning, Rollback Safety & Failure-Mode Auditing

**Repository:** `D:\ZTransit`
**Baseline commit:** `985b4a2` (`feat(data): add transit dataset freshness and provenance tracking`)
**Central Principle:** *A failed import must never destroy a working transport dataset, and a rollback must genuinely restore a previous working version.*

---

## 1. Verified Vulnerabilities vs. Already-Safe Behaviors (Stage 1 Audit)

### Verified Vulnerabilities Fixed in Phase 3S
1. **Rollback Did Not Restore Previous Dataset** (`import_gtfs.py`): `rollback_operator_source()` previously deleted active operator records and marked `dataset_imports` as `'superseded'` without restoring the prior working version.
2. **No Concurrency Lock or DB Uniqueness on Active Dataset** (`import_gtfs.py`, `dataset_imports`): Concurrent imports or import/rollback races for the same `(city_id, source_id)` lacked `pg_advisory_xact_lock` and a partial unique index (`WHERE status = 'loaded'`).
3. **Failed Imports Not Audited** (`import_gtfs.py`): Validation or insertion failures rolled back cleanly but left no `'failed'` audit row in `dataset_imports`.
4. **No Zero-Record Feed Guard** (`import_gtfs.py`): An empty `routes.txt` / `stops.txt` / `trips.txt` archive could replace a working dataset if validation were bypassed.
5. **Validator Gaps** (`validate_gtfs.py`): Missing `DUPLICATE_CALENDAR_SERVICE_ID` error and `UNEXPECTED_ROUTE_TYPE` warning checks.

### Already-Safe Behaviors (Confirmed by Audit)
- **Partial failure atomicity**: `with psycopg.connect(...) as conn: with conn.transaction():` wraps deletion, insertion, pattern generation, and audit logging in one transaction.
- **Shared record preservation**: `_delete_operator_data()` checks `NOT EXISTS (SELECT 1 FROM trips t WHERE ...)` before deleting `shapes`, `calendars`, `calendar_dates`, `stops`, or `agencies`.
- **Checksum deduplication**: `UNIQUE (city_id, dataset_version, file_sha256)` + idempotency check prevents duplicate active loads.
- **Extended GTFS times (`>= 24:00:00`)**: Supported in `parse_gtfs_time_secs()`.

---

## 2. Schema, Versioning, Activation & Rollback Guarantees (Stages 2–3)

### Migration `db/migrations/007_dataset_versioning_and_locking.sql`
Tested idempotently on `ztransit_phase3p_test` and `ztransit_phase3s_test` (NOT executed on production `ztransit`):
- Added `operator_id`, `activated_at`, `rolled_back_at`, `superseded_by_import_id`, `restored_from_import_id`, `duration_ms`, and `error_summary` to `dataset_imports`.
- Added partial unique index `idx_dataset_imports_one_active_per_source` on `(city_id, source_id) WHERE status = 'loaded'`.

### Lifecycle & State Transitions
- **Advisory Locking**: `_acquire_source_lock(cur, city_id, scope_key)` acquires `pg_advisory_xact_lock(hashtext(city_id), hashtext(scope_key))` in both `load_into_postgres()` and `rollback_operator_source()`.
- **Failed Imports**: `_record_failed_import()` writes `status = 'failed'` with `error_summary` in an independent transaction without altering the active `'loaded'` dataset.
- **Snapshot-Backed Rollback**: When `--snapshot-dir` / `ZTRANSIT_SNAPSHOT_DIR` is configured, validated `.zip` archives are archived by SHA-256 (`<snapshot_dir>/<city_id>/<source_id>/<sha256>.zip`). `rollback_operator_source(..., restore_previous=True)` marks the active import `'rolled_back'`, deletes its GTFS rows safely, verifies the prior `'superseded'` snapshot's SHA-256, and atomically re-imports and reactivates that previous version (`status = 'loaded'`, `is_active = TRUE`). Repeated rollback calls when no active dataset exists return `status: 'no_active_dataset'` idempotently.

---

## 3. Test Results (Stages 4–5)
- `scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\test_multi_operator_ingest.py`: **4/4 passed** (including `test_phase3s_versioning_rollback_concurrency_and_validation`: v1->v2 replacement, empty-feed failure preserving v2 + recording `'failed'`, genuine v1 restoration on rollback, 2-thread concurrent `operator-replace` serialization via advisory lock, idempotent rollback, and duplicate calendar / unexpected `route_type` / `24:30:00` validation).
- `npm run typecheck`: **Passed**
- `npm run build:api` & `npm run build:web`: **Passed**
- `npm --prefix d:\ZTransit\apps\api run test:unit`: **32/32 passed**
- `npm --prefix d:\ZTransit\apps\api run test:integration`: **42/42 passed**
- `npm --workspace=apps/web exec -- vitest run tests/passenger-ui.test.tsx`: **9/9 passed**
- `npm --workspace=apps/web run test:e2e`: **16/16 passed** (latest Playwright run on `ztransit_phase3m_e2e`)

---

## 4. Production Database Impact & Remaining Risks
- **Production `ztransit` DB (read-only verification)**: `routes: 4611`, `stops: 5580`, `trips: 47047`, `stop_times: 1360443`, `route_patterns: 3934`, `calendars: 4`. Zero production records modified.
- **Remaining Risks**:
  1. Genuine rollback restoration requires `ZTRANSIT_SNAPSHOT_DIR` / `--snapshot-dir` to retain historical `.zip` archives; if no snapshot exists on disk, rollback safely clears the active dataset and reports `restored_previous: false`.
  2. Migrations `005`, `006`, and `007` await production deployment authorization.
  3. `npm audit --omit=dev` remains blocked by sandbox proxy policy.
