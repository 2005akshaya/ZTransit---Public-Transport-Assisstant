# 2. GTFS Import Pipeline, Validation Rules & Data Governance

**Version:** 1.0  
**Scripts:** [`validate_gtfs.py`](../../scripts/gtfs-ingest/validate_gtfs.py) & [`import_gtfs.py`](../../scripts/gtfs-ingest/import_gtfs.py)

---

## 1. End-to-End GTFS Import Pipeline Architecture

```mermaid
flowchart LR
    Src["Verified GTFS Archive (.zip)"] --> Hash["Compute SHA-256 & Load City Bounds"]
    Hash --> Val["1. validate_gtfs.py (Blocking Checks + Duplicate Audit)"]
    Val -->|"errors_count > 0"| Abort["Abort Import & Retain Existing DB Snapshot"]
    Val -->|"errors_count == 0"| Pat["2. Collapse Trips -> route_patterns"]
    Pat --> Tx["3. Single PostgreSQL Transaction (BEGIN)"]
    Tx --> Clean["Delete Old city_id Static Rows"]
    Clean --> Copy["Bulk Insert + PostgreSQL COPY (stop_times)"]
    Copy --> Geom["Build Stop-to-Stop fallback_line_geom (if shapes.txt absent)"]
    Geom --> Audit["Insert dataset_imports (status = 'loaded', last_verified_at)"]
    Audit --> Commit["COMMIT Atomic Swap"]
```

---

## 2. GTFS Validation Rules (`validate_gtfs.py`)

### 2.1 Blocking Errors (Abort Import on Any Match)
1. **Required Files Present:** Must contain `agency.txt`, `routes.txt`, `stops.txt`, `trips.txt`, `stop_times.txt`, and at least one of `calendar.txt` or `calendar_dates.txt`.
2. **Primary Key Uniqueness:** No duplicate `agency_id`, `stop_id`, `route_id`, or `trip_id`.
3. **Coordinate & City-Bounds Guard:** All `stops` must have valid WGS84 coordinates (`lat != 0` and `lon != 0`) strictly inside the target city's bounding box (`Chennai: 12.50–13.60° N, 79.70–80.45° E`).
4. **Referential Integrity:** Zero orphan `routes.agency_id`, `trips.route_id`, `trips.service_id`, `stop_times.trip_id`, or `stop_times.stop_id`.
5. **Valid Schedule Timestamps:** All `arrival_time` and `departure_time` values must match `HH:MM:SS` (supporting GTFS post-midnight `>= 24:00:00`), with `departure_secs >= arrival_secs` and `stop_sequence >= 0`.

### 2.2 Non-Blocking Quality Warnings (Logged in `dataset_imports.validation_report_json`)
- Missing optional files (`shapes.txt`, `calendar_dates.txt`, `frequencies.txt`) or empty `feed_info.txt` dates.
- `NON_MONOTONIC_STOP_SEQUENCE_OR_TIME` or `ZERO_DURATION_TRIPS` (catches placeholder `00:00:15` timetables).
- `EXPIRED_CALENDAR_SERVICES` (`end_date < today`).
- Duplicate signatures (detailed below).

---

## 3. Duplicate Detection Strategy

Running `validate_gtfs.py` on real Chennai `mtc-gtfs.zip` uncovered why naive deduplication is dangerous:

| Duplicate Type | Detection Rule | Real Chennai Finding | Handling Policy |
| --- | --- | --- | --- |
| **Exact ID Collision** | Repeated `stop_id` / `route_id` / `trip_id` | `0` found in `mtc-gtfs.zip` | **Hard Error** — reject feed. |
| **Identical-Coordinate Stops** | Distinct `stop_id`s sharing rounded `(lat, lon)` to 6 decimals | **`3` clusters** found (`Vadapalani Kovil`/`S.I.M.S`, `Chennang Karanai` `8163`/`8164`, `Seemapuram` `7977`/`7978`) | **Flag as Warning**; preserve `stop_id` FKs so `stop_times` never break, and optionally group under a shared `parent_station` during curation. |
| **Near-Duplicate Named Stops (`≤ 20 m`)** | Same normalized `stop_name` within `20 m` Haversine distance | **`1,251` pairs** found (e.g., `Nessammal Nagar` `10266`/`10267` at `11.33 m`) | **Do NOT merge blindly!** In Chennai, opposite-side directional bus poles often sit 10–20 m apart across a road with identical names (`direction_id: 0` vs `1`). Keep separate `stop_id`s and disambiguate by direction. |
| **Duplicate Route Signatures** | Identical `(agency_id, route_short_name, route_long_name)` | Logged if present | Flag for curator review; preserve `route_id`s with distinct `trips`. |

---

## 4. Update, Refresh & Rollback Procedures

1. **Idempotent Staging & Atomic Swap:**
   - `import_gtfs.py` checks `file_sha256` against `dataset_imports`.
   - Validation runs **completely in memory/file** before touching PostgreSQL.
   - All `DELETE` + `INSERT` + `COPY` + `route_patterns` rebuilds run inside a single `BEGIN ... COMMIT` transaction. Any error automatically executes `ROLLBACK`, leaving the live database untouched.
2. **Superseding Prior Versions:**
   - Upon success, prior `status = 'loaded'` rows in `dataset_imports` for that `city_id` are updated to `'superseded'`, and the new import is recorded as `'loaded'`.
3. **Refresh Cadence:**
   - **Static GTFS:** Re-validate and re-import **monthly** (or immediately upon agency/community feed updates).
   - **Live Telemetry (`vehicle_positions`):** Upserted per `vehicle_id` only when `supports_live_tracking = TRUE`; records older than `300s` are filtered at query time and pruned via periodic cleanup (`DELETE FROM vehicle_positions WHERE observed_at < NOW() - INTERVAL '15 minutes'`).

---

## 5. Attribution & Timestamp Governance

- **Source Attribution:** Every city and dataset maps to `data_sources` (`source_name`, `source_url`, `license_name`, `attribution_required`, `is_official`). API responses embed `cities.attribution_text` and dataset metadata for UI footer rendering.
- **Last-Updated Timestamps:**
  - Table-level `last_updated_at` on `agencies`, `stops`, `routes`, `calendars`, `shapes`.
  - Import-level `imported_at` and `last_verified_at` in `dataset_imports`, surfaced in `/api/v1/*` `meta.last_verified_at`.
  - Telemetry-level `observed_at` vs. `ingested_at` on `vehicle_positions` so stale feeds (`> 90s` / `> 300s`) are caught accurately.
