# 3. Database Setup Guide, Sample Queries & Data Source Documentation

**Version:** 1.0  
**Tested Datasets:** `poc/data/mtc-gtfs.zip` (`sha256: e4e3d8301b8cf4661c317377f10d3a6c3aa8718fa73580ad97ec22957c7e3539`)

---

## 1. Local PostgreSQL + PostGIS Setup Guide

### Option A: Automated Setup with Docker Compose (Recommended)
1. Ensure Docker Desktop is running (`docker.exe` verified available on host).
2. Start PostgreSQL 16 + PostGIS 3.4 (automatically runs [`001_init_postgis_schema.sql`](../../db/migrations/001_init_postgis_schema.sql) and [`001_seed_chennai_metadata.sql`](../../db/seeds/001_seed_chennai_metadata.sql) on first boot):
   ```powershell
   docker compose up -d postgres
   ```
3. Verify health & extensions:
   ```powershell
   docker exec -it ztransit-postgis psql -U ztransit -d ztransit -c "SELECT PostGIS_Version();"
   ```

### Option B: Manual PostgreSQL Setup
1. Install PostgreSQL 15+ with PostGIS 3.3+.
2. Create database `ztransit` and execute:
   ```powershell
   psql -U postgres -d ztransit -f db\migrations\001_init_postgis_schema.sql
   psql -U postgres -d ztransit -f db\seeds\001_seed_chennai_metadata.sql
   ```

### Running GTFS Validation & Import
1. Validate the Chennai GTFS archive (runs offline without DB):
   ```powershell
   python scripts\gtfs-ingest\validate_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai --out scripts\gtfs-ingest\output\mtc_validation_report.json
   ```
2. Dry-run pattern generation (no DB required):
   ```powershell
   python scripts\gtfs-ingest\import_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai --source chennai-mtc-community-gtfs --version mtc-gtfs-0.1 --dry-run
   ```
3. Live load into PostgreSQL (requires `pip install "psycopg[binary]"`):
   ```powershell
   $env:DATABASE_URL="postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit"
   python scripts\gtfs-ingest\import_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai --source chennai-mtc-community-gtfs --version mtc-gtfs-0.1
   ```

---

## 2. Empirical Validation & Dry-Run Results on `mtc-gtfs.zip`

Running `validate_gtfs.py` and `import_gtfs.py --dry-run` on `poc/data/mtc-gtfs.zip` produced [`mtc_validation_report.json`](../../scripts/gtfs-ingest/output/mtc_validation_report.json) and [`mtc_dry_run.json`](../../scripts/gtfs-ingest/output/mtc_dry_run.json):

| Metric / Check | Observed Value |
| --- | --- |
| `valid` | `true` (`errors_count: 0`, `warnings_count: 6`) |
| `agencies` | `1` (`MTC`, `agency_id: 69`, `Asia/Kolkata`) |
| `stops` | `5,580` (`0` out-of-bounds; `12.6148–13.4904° N, 79.8019–80.3358° E`) |
| `routes` | `4,611` (`route_type: 3`) |
| `calendars` | `6` (`20240501`–`20300501`, `0` expired) |
| `trips` | `47,047` |
| `stop_times` | `1,360,443` (`0` orphan trips/stops, `0` non-monotonic sequences, `0` zero-duration trips) |
| Derived `route_patterns` | `3,934` unique directional stop-sequence patterns |
| Absent Optional Files | `shapes.txt`, `calendar_dates.txt`, `frequencies.txt` |

---

## 3. Sample Queries

All 7 production-style SQL queries are stored in [`db/queries/sample_queries.sql`](../../db/queries/sample_queries.sql):
1. **Nearby Stops (`ST_DWithin` + `ST_Distance`):** Finds stops within `600 m` of Chennai Central and aggregates serving `route_short_name` arrays via `route_patterns`.
2. **Trigram Route Search (`pg_trgm`):** Ranks matches for `"21G"` / `"Kilambakkam"`.
3. **Directional Ordered Stop Sequence:** Unnests `route_patterns.ordered_stop_ids` with ordinality to return stops in boarding order.
4. **Scheduled Stop Departures:** Resolves active `service_id`s from `calendars` + `calendar_dates` for a target IST date and tags rows `'scheduled'`.
5. **Transfer Stop Pairs:** Computes inter-stop pairs within `250 m` walk distance with `walk_secs + 300s` (`5 min`) buffer.
6. **Dataset Freshness & Attribution Audit:** Joins `cities`, latest `'loaded'` `dataset_imports`, and `data_sources`.
7. **Capability-Gated Live Vehicles:** Joins `agencies.supports_live_tracking = TRUE` and enforces `<= 90s` (`live`) / `<= 300s` (`stale`).

---

## 4. Data Source Documentation (Verified Status)

| Source ID | Source Name & URL | Coverage | Official? | License & Attribution | Status in ZTransit |
| --- | --- | --- | --- | --- | --- |
| `chennai-mtc-community-gtfs` | UngalSoththu `ChennaiGTFS` (`mtc-gtfs.zip`) — https://github.com/ungalsoththu/ChennaiGTFS | Chennai MTC Buses (`4,611` routes, `5,580` stops) | **No** (community-compiled from MTC app data) | Repo: `MIT`; underlying MTC schedule redistribution rights require formal confirmation prior to commercial launch | **Active MVP Static Dataset** (validated `0` errors) |
| `mdb-3360` | Mobility Database Catalog (`in-chennai-transport-gtfs-3360.json`) — https://github.com/MobilityData/mobility-database-catalogs | Chennai unified GTFS reference | **No** (`is_official: "False"`, `status: "inactive"`) | Catalog metadata: `CC0 1.0` | **Discovery Catalog Only** (older bounding box `0.0..28.8` superseded by direct repo check) |
| `mtc-official-portal` | MTC Chennai Portal — https://mtcbus.tn.gov.in/ | Chennai MTC Buses | **Yes** | Copyright MTC Chennai (HTML website only; no public API/GTFS download) | **Reference Only** (not machine-ingested) |
| `chennai-live-telemetry` | *None verified* | Chennai MTC Live GPS | N/A | N/A | **Missing / Unavailable** (`vehicle_positions` remains empty; `supports_live_tracking = FALSE`) |
| `osm-geofabrik` | OpenStreetMap Southern India `.osm.pbf` — https://download.geofabrik.de/ | Pedestrian walkways & basemap | Community | **ODbL 1.0** (`© OpenStreetMap contributors`) | **Active Spatial & Basemap Source** |
