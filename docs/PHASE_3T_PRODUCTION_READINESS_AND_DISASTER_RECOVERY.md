# Phase 3T: Production Deployment Readiness, Disaster Recovery & Operational Resilience

**Repository:** `D:\ZTransit`
**Baseline commit:** `56bafc3` (`fix(ingestion): harden dataset versioning and rollback integrity`)
**Central Requirement:** *ZTransit must be able to recover its database, dataset history and application service after a failure without silently losing verified passenger data.*

---

## 1. Deployment Architecture Audit & Verified Fixes (Stages 1 & 3)
- **Container Build Context (`.dockerignore`)**: Previously absent, risking inclusion of `.env`, `node_modules/`, `dist/`, `.venv/`, and `poc/data/` in Docker build contexts. **Fixed**: Added `.dockerignore`.
- **Non-Root Container & Healthcheck (`apps/api/Dockerfile`)**: Previously ran as `root` with no `HEALTHCHECK`. **Fixed**: Set `chown -R node:node /app`, `USER node`, and `HEALTHCHECK` probing `/api/health/ready`.
- **Production `DATABASE_URL` Enforcement (`apps/api/src/config/env.ts`)**: Previously allowed `NODE_ENV=production` to silently fall back to `ztransit_dev_password`. **Fixed**: `loadEnv()` throws if `NODE_ENV === 'production'` and `DATABASE_URL` is omitted.
- **Liveness vs. Readiness**: `/api/health/live` returns `200 alive`; `/api/health/ready` returns `200 ready` or `503 unavailable` without leaking DB credentials.

---

## 2. Database Backup & Restoration Evidence (Stage 4)
Tested inside `ztransit-postgis` (PostgreSQL 16.4 + PostGIS 3.4) using disposable databases ONLY:
- **Backup**: `pg_dump -U ztransit -Fc -d ztransit_phase3p_test -f /tmp/ztransit_3t.dump` → `16 MB` compressed custom archive.
- **Restore into empty database (`ztransit_phase3t_restore`)**: `pg_restore -U ztransit -d ztransit_phase3t_restore --no-owner` completed cleanly.
- **Verified Post-Restore State**:
  - PostGIS: `3.4 USE_GEOS=1 USE_PROJ=1 USE_STATS=1`
  - Counts: `routes: 4,611`, `stops: 5,580`, `trips: 47,047`, `stop_times: 1,360,443`, `route_patterns: 3,934`, `calendars: 4`
  - Indexes (`idx_stops_geom_gist`, `idx_route_patterns_city_route_active`, `idx_dataset_imports_one_active_per_source`): `3/3` present.
  - **API Verification against Restored DB**: `/api/health/ready` (`ready`), `/api/routes?city=chennai&q=29A` (`200`), `/api/stops/nearby` (`200`), `/api/journeys/search` (`200`).
- **Recommended RPO / RTO**:
  - **RPO**: 24 hours (daily automated `pg_dump -Fc` to encrypted off-machine object storage; pre-import dump before every GTFS ingestion).
  - **RTO**: `< 15 minutes` (measured ~69s for `pg_dump` + `pg_restore` on Chennai MTC dataset, plus container startup & RAPTOR warmup).

---

## 3. Snapshot Durability & Atomic Recovery (`scripts/gtfs-ingest/import_gtfs.py`)
- **Vulnerability Fixed**: Previously used non-atomic `shutil.copy2(zip_path, snap_file)` without verifying existing target files.
- **Hardening Implemented**:
  - `_archive_snapshot_atomic()` writes to `.tmp-<pid>-<tid>-<sha256>.zip`, `os.fsync()`s, verifies SHA-256 + `zipfile.testzip() is None`, and atomically renames via `os.replace()`.
  - `_verify_snapshot_archive()` rejects truncated/corrupted archives on both archival and `rollback_operator_source()`, healing corrupted targets without leaving `.tmp-*` leftovers.
- **Production Persistence**: Production containers MUST mount a persistent volume at `ZTRANSIT_SNAPSHOT_DIR` so snapshots survive container recreation.

---

## 4. Migration Deployment Runbook (`005`, `006`, `007`)
All three migrations are additive, idempotent (`IF NOT EXISTS`), and verified sequentially on `ztransit_phase3p_test` and `ztransit_phase3s_test`:
1. **Precheck**: Confirm `SELECT COUNT(*) FROM dataset_imports WHERE status = 'loaded' GROUP BY city_id, source_id HAVING COUNT(*) > 1;` returns `0` rows (verified: Chennai has 1 `'loaded'` row).
2. **Backup**: Take verified `pg_dump -Fc` before running migrations.
3. **Execute sequentially**: `005_performance_indexes.sql` (`CREATE INDEX CONCURRENTLY` recommended for zero write-locking) → `006_dataset_provenance_freshness.sql` → `007_dataset_versioning_and_locking.sql`.
4. **Rollback Distinction**: Application code rollback is safe without reverting `005`–`007` (existing queries ignore new additive columns); dataset rollback uses `import_gtfs.py --rollback-source`; full disaster recovery uses `pg_restore`.

---

## 5. Security & Dependency Audit Status
- `npm audit --omit=dev`: **Unverified / Blocked by sandbox proxy** (`403 Forbidden` to `registry.npmjs.org`). Must run in networked CI/CD before public launch.
- Python `.venv`: `pip==24.0`, `psycopg==3.3.10`, `psycopg-binary==3.3.10`, `typing_extensions==4.16.0`, `tzdata==2026.6` (`pip-audit` not installed offline; unverified).

---

## 6. Test Results & Production Safety
- `test_multi_operator_ingest.py`: **4/4 passed** (includes snapshot corruption & atomic replacement verification).
- `npm run typecheck`, `npm run build:api`, `npm run build:web`: **Passed**.
- `apps/api` unit tests: **32/32 passed**.
- `apps/api` integration tests: **42/42 passed**.
- `apps/web` Vitest UI tests: **9/9 passed**.
- **Production `ztransit` DB (read-only verification)**: `routes: 4611`, `stops: 5580`, `trips: 47047`, `stop_times: 1360443`, `route_patterns: 3934`, `calendars: 4`. Zero production records modified.
