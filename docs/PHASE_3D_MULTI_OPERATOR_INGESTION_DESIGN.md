# ZTransit Phase 3D: Safe Multi-Operator GTFS Ingestion Design

**Phase:** Phase 3D — Safe Multi-Operator GTFS Ingestion Engineering  
**Target:** Multi-operator coexistence in Chennai (`MTC` + `CMRL` + `SRR`) and future Tamil Nadu cities.  
**Policy:** Importer engineering & isolated disposable-DB testing only. Zero production DB modifications, zero CMRL/SRR production ingestion, zero commits.

---

## 1. Audit of Legacy Importer & Single-Operator Assumptions

Prior to Phase 3D, `scripts/gtfs-ingest/import_gtfs.py` had four critical single-operator assumptions:
1. **City-Wide Destructive Wipe (`DELETE FROM ... WHERE city_id = %s`)**: Deleting `route_patterns`, `stop_times`, `frequencies`, `trips`, `shapes`, `calendar_dates`, `calendars`, `routes`, `stops`, and `agencies` for the entire `city_id` would destroy all `4,611` Chennai MTC routes whenever a second operator (`CMRL` or `SRR`) was imported.
2. **Global `dataset_imports` Superseding**: `UPDATE dataset_imports SET status = 'superseded' WHERE city_id = %s` marked every prior operator's import superseded.
3. **Un-namespaced GTFS Identifiers**: Numeric `stop_id`/`route_id`/`trip_id` values across feeds could collide on `(city_id, stop_id)` / `(city_id, route_id)`.
4. **Missing Optional GTFS Tables**: `shapes.txt`, `fare_attributes.txt`, `fare_rules.txt`, and `frequencies.txt` were not ingested, and `route_patterns` fallback geometry updates scanned the entire city.

---

## 2. Architecture & Database Interaction Strategy

### 2.1 Operator-Scoped Modes (`--mode`)
- **`operator-append`** *(default, safe)*: Verifies `(city_id, agency_id)` has `0` existing routes; aborts if already present, preserving all other operators.
- **`operator-replace`**: Calls `_delete_operator_data(cur, city_id, operator_id, source_id)` to remove ONLY routes, trips, `stop_times`, `frequencies`, `route_patterns`, `fare_rules`, `fare_attributes`, `stops` (scoped by `source_id`), `agencies`, and unreferenced `shapes`/`calendars`/`calendar_dates` belonging to that operator.
- **`city-replace`**: Explicit legacy full-city replacement (must be requested explicitly).

### 2.2 Deterministic ID Namespacing (`--id-prefix`)
- Helper `ns_id(raw_id, prefix)` prefixes `stop_id`, `parent_station`, `route_id`, `trip_id`, `service_id`, `shape_id`, `fare_id`, and `pattern_id` with `<prefix>` (e.g., `CMRL:217`, `SRR:40001`).
- **Colliding `agency_id` Protection**: Single-agency feeds map `agency_id` to `--operator` (`primary_agency_id`); multi-agency feeds apply `ns_id(agency_id, id_prefix)`. `fare_attributes.agency_id` references `primary_agency_id` to guarantee FK consistency.
- Keeps existing Chennai MTC IDs untouched (`id_prefix=""`) while preventing primary-key collisions or cross-operator references.

### 2.3 Expanded GTFS Support & Provenance
- **`shapes.txt`**: Builds WKT `LINESTRING(lon lat, ...)` and computes `ST_Length(...::geography)` into `shapes`; sets `route_patterns.has_shape_geometry = TRUE` only when the representative trip's `shape_id` exists in `shapes`.
- **`fare_attributes.txt` & `fare_rules.txt`**: Ingested into `fare_attributes` and `fare_rules` (scoped by `city_id`, `agency_id`, `source_id`), unlocking verified fares in `journey.service.ts`.
- **`frequencies.txt`**: Ingested into `frequencies` with normalized `start_secs`/`end_secs`.
- **Provenance & Idempotency**: `dataset_imports` checks `(city_id, dataset_version, file_sha256)` with `status = 'loaded'`; identical re-imports return `skipped_idempotent` without mutating rows. Prior imports are superseded per `(city_id, source_id)`.

### 2.4 Transaction & Rollback Design
- All deletes, `COPY stop_times`, `shapes`, `fare_*`, `route_patterns`, and `dataset_imports` writes execute inside a single `with conn.transaction():` block. Any validation, FK, or runtime error rolls back the entire transaction atomically.

---

## 3. CLI Reference

```powershell
# 1. Dry-run validation (no DB writes)
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py `
  --zip path\to\cmrl-gtfs.zip --city chennai --operator CMRL `
  --source chennai-cmrl-community-gtfs --version cmrl-0.2.0 --id-prefix "CMRL:" --dry-run

# 2. Operator-scoped append (preserves existing MTC data)
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py `
  --zip path\to\cmrl-gtfs.zip --city chennai --operator CMRL `
  --source chennai-cmrl-community-gtfs --version cmrl-0.2.0 --id-prefix "CMRL:" --mode operator-append

# 3. Operator-scoped replacement
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py `
  --zip path\to\cmrl-gtfs.zip --city chennai --operator CMRL `
  --source chennai-cmrl-community-gtfs --version cmrl-0.2.1 --id-prefix "CMRL:" --mode operator-replace

# 4. Inspect operators, route/trip counts, and dataset_imports for a city
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py `
  --city chennai --inspect

# 5. Rollback / remove a single operator source
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py `
  --city chennai --operator CMRL --source chennai-cmrl-community-gtfs --rollback-source
```

---

## 4. Final Hardening Test Evidence

1. **Isolated Disposable-DB Tests (`scripts/gtfs-ingest/test_multi_operator_ingest.py`)**: **2/2 passed** (`3.272s`):
   - **9 Hardened Scenarios Verified**:
     1. Colliding `agency_id = '1'` and colliding `route_id`/`stop_id`/`service_id`/`trip_id` across `OP_A` & `OP_B` cleanly isolated via `--operator` + `--id-prefix OP_B:`.
     2. `parent_station` (`DEFERRABLE INITIALLY DEFERRED`) verified with child stop before parent station.
     3. `shapes.txt` (`has_shape_geometry = TRUE`), `fare_attributes`/`fare_rules`, `frequencies`, `calendar`, and `calendar_dates` verified.
     4. Duplicate dataset detection (`skipped_idempotent` on `operator-replace`, `RuntimeError` guard on `operator-append`).
     5. Transaction rollback on failure at 4 distinct stages (invalid `stops` lat CHECK, invalid `trips` route FK, invalid `fare_attributes` price CHECK, unregistered `source_id` FK) — **`OP_B` v1 and `OP_A` preserved 100%**.
     6. Operator-scoped replacement (`--mode operator-replace`) updates `OP_B` without affecting `OP_A`.
     7. `--rollback-source` removes `OP_B` only while preserving `OP_A` stops & calendars.
   - **Production Chennai MTC Counts Verified Untouched**: `(4611, 5580, 47047)` routes/stops/trips.
2. **Python Syntax Validation (`py_compile`)**: Passed on `validate_gtfs.py`, `import_gtfs.py`, `test_multi_operator_ingest.py`.
3. **CMRL Dry-Run (`import_gtfs.py ... --id-prefix "CMRL:" --dry-run`)**: Passed (`valid: true`, `errors_count: 0`, `derived_shapes_count: 13`, `derived_route_patterns_count: 29`).
4. **API Unit & Integration Regression**: `test:unit` **26/26 passed**; `test:integration` **24/24 passed**.

---

## 5. Known Limitations & Production-Ingestion Safety Checklist

### Known Limitations
- **`--rollback-source` Does Not Restore Prior `.zip` Versions**: Rolling back an operator removes its active rows and marks `dataset_imports.status = 'superseded'`. To restore a prior version, keep the previous `.zip` archive and re-run `--mode operator-replace` with that `.zip` and `--version`, or restore from a pre-import DB backup.
- **Upstream Feed Gaps**: `cmrl-gtfs.zip` has an expired `2021-12-31` calendar (`sunday = 0`), and `srr-gtfs.zip` has `27` stops west of Chennai's `79.7000° E` bbox + `4` invalid `stop_times` + `route_type = 1` instead of `2`.

### Production-Ingestion Safety Checklist (Before Phase 4 Execution)
- [ ] Take a pre-ingestion PostgreSQL backup (`pg_dump` or verified snapshot) of `ztransit`.
- [ ] Confirm `source_id` is registered in `data_sources` and `--operator` / `--id-prefix` are explicitly set.
- [ ] Run `validate_gtfs.py` and `import_gtfs.py --dry-run` with `errors_count == 0`.
- [ ] Run `import_gtfs.py --mode operator-append` (never `city-replace` for secondary operators).
- [ ] Run `import_gtfs.py --city chennai --inspect` and verify MTC (`4,611` routes) remains intact.
- [ ] Restart API / clear `TimetableSnapshot` cache and run `test:integration`.
