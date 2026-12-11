# 1. ER Diagram, Relational Model & PostGIS Design

**Version:** 1.0  
**Engine:** PostgreSQL 15+ with **PostGIS 3.3+** (`GEOGRAPHY` / `GEOMETRY`) and **`pg_trgm`**  

---

## 1. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    CITIES ||--o{ DATA_SOURCES : "registers"
    CITIES ||--o{ DATASET_IMPORTS : "audits"
    DATA_SOURCES ||--o{ DATASET_IMPORTS : "supplies"
    CITIES ||--o{ AGENCIES : "hosts"
    CITIES ||--o{ STOPS : "contains"
    CITIES ||--o{ ROUTES : "operates"
    CITIES ||--o{ CALENDARS : "defines"
    CITIES ||--o{ CALENDAR_DATES : "overrides"
    CITIES ||--o{ SHAPES : "geometries"

    AGENCIES ||--o{ ROUTES : "operates"
    STOPS ||--o{ STOP_ALIASES : "known_as"
    STOPS ||--o| STOPS : "parent_station"
    ROUTES ||--o{ TRIPS : "schedules"
    ROUTES ||--o{ ROUTE_PATTERNS : "summarizes"
    CALENDARS ||--o{ TRIPS : "governs"
    SHAPES ||--o{ TRIPS : "traces"
    TRIPS ||--o{ STOP_TIMES : "stops_at"
    STOPS ||--o{ STOP_TIMES : "visited_by"
    TRIPS ||--o{ FREQUENCIES : "headways"

    AGENCIES ||--o{ VEHICLE_POSITIONS : "emits_when_enabled"
    CITIES ||--o{ SERVICE_ALERTS : "publishes_when_enabled"

    CITIES {
        text city_id PK
        text name
        text timezone
        boolean supports_live_tracking
        text attribution_text
    }
    DATA_SOURCES {
        text source_id PK
        text city_id FK
        text license_name
        boolean is_official
    }
    DATASET_IMPORTS {
        bigserial import_id PK
        text city_id FK
        text source_id FK
        text dataset_version
        char file_sha256
        text status
        timestamptz last_verified_at
    }
    AGENCIES {
        text city_id PK,FK
        text agency_id PK
        text agency_name
        boolean supports_live_tracking
        timestamptz last_updated_at
    }
    STOPS {
        text city_id PK,FK
        text stop_id PK
        text stop_name
        double stop_lat
        double stop_lon
        geography geom
        text direction_hint
    }
    STOP_ALIASES {
        bigserial alias_id PK
        text city_id FK
        text stop_id FK
        text alias
    }
    ROUTES {
        text city_id PK,FK
        text route_id PK
        text agency_id FK
        text route_short_name
        text route_long_name
        smallint route_type
        text service_tier
    }
    CALENDARS {
        text city_id PK,FK
        text service_id PK
        boolean monday_to_sunday
        date start_date
        date end_date
    }
    TRIPS {
        text city_id PK,FK
        text trip_id PK
        text route_id FK
        text service_id FK
        smallint direction_id
        text shape_id FK
    }
    STOP_TIMES {
        text city_id PK,FK
        text trip_id PK,FK
        integer stop_sequence PK
        text stop_id FK
        integer arrival_secs
        integer departure_secs
    }
    ROUTE_PATTERNS {
        text city_id PK,FK
        text pattern_id PK
        text route_id FK
        smallint direction_id
        text_array ordered_stop_ids
        geometry fallback_line_geom
    }
    VEHICLE_POSITIONS {
        text city_id PK,FK
        text agency_id PK,FK
        text vehicle_id PK
        double latitude
        double longitude
        timestamptz observed_at
    }
```

---

## 2. GTFS Compatibility & Scope Decisions

Every core table aligns directly with official GTFS Static (`gtfs.org`) and GTFS-RT semantics while introducing a mandatory **`city_id` composite partition key** so multiple Indian cities coexist cleanly without ID collisions (e.g., stop `"101"` in Chennai vs. stop `"101"` in Bengaluru):

| GTFS File | ZTransit Table(s) | Included in Chennai MVP? | Purpose & Notes |
| --- | --- | --- | --- |
| `agency.txt` | `agencies` | **Yes** | Operator metadata (`MTC`, timezone `Asia/Kolkata`, live tracking capability flag). |
| `stops.txt` | `stops` + `stop_aliases` | **Yes** | Bus stop coordinates (`stop_lat`, `stop_lon`), generated PostGIS `GEOGRAPHY(Point, 4326)` column, and colloquial aliases (`CMBT` ↔ `Koyambedu`). |
| `routes.txt` | `routes` | **Yes** | Bus route numbers (`21G`, `29A`), corridor long names, `route_type`, and service tier tags. |
| `trips.txt` | `trips` + `route_patterns` | **Yes** | Links routes to active service calendars and directional patterns (`direction_id` `0` / `1`). |
| `stop_times.txt` | `stop_times` | **Yes** | Ordered stop sequences and departure/arrival times stored both as GTFS `HH:MM:SS` strings and integer seconds since midnight (`>= 0`, supporting post-midnight `24:xx:xx` trips). |
| `calendar.txt` | `calendars` | **Yes** | Weekday/Saturday/Sunday applicability and validity date window (`start_date`..`end_date`). |
| `calendar_dates.txt` | `calendar_dates` | **Optional Schema Ready** | Absent in `mtc-gtfs.zip`; table exists so holiday/exception schedules import seamlessly when present. |
| `shapes.txt` | `shapes` | **Optional Schema Ready** | Absent in `mtc-gtfs.zip`; `route_patterns.fallback_line_geom` generates stop-to-stop `LineString` geometry automatically when `shapes.txt` is missing. |
| `frequencies.txt` | `frequencies` | **Optional Schema Ready** | Supports headway-based routes (`every N mins`) without fabricating exact departures. |
| `feed_info.txt` | `dataset_imports` | **Yes** | Audited into `dataset_imports` alongside SHA-256 hash and `last_verified_at`. |
| GTFS-RT (`VehiclePositions` / `ServiceAlerts`) | `vehicle_positions`, `service_alerts` | **Schema Ready, Disabled for Chennai** | Strictly gated by `agencies.supports_live_tracking = FALSE`; empty for Chennai MVP. |

---

## 3. Geographical Support (PostGIS) & Indexing Strategy

1. **`GEOGRAPHY(Point, 4326)` for Stops & Vehicles:**
   - `stops.geom` is a PostgreSQL `GENERATED ALWAYS AS (... ) STORED` column computed automatically from `(stop_lon, stop_lat)`. Using `GEOGRAPHY` (spheroidal meters) ensures `ST_DWithin(geom, point, 600)` and `ST_Distance` calculate accurate meter distances without manual UTM zone projection per city.
   - Indexed via `idx_stops_geom_gist` (`GIST`).
2. **`GEOMETRY(LineString, 4326)` for Route Shapes & Fallbacks:**
   - Indexed via `idx_shapes_geom_gist` (`GIST`) for bounding-box viewport queries.
3. **Fuzzy & Trigram Text Search (`pg_trgm`):**
   - `GIN (stop_name gin_trgm_ops)`, `GIN (alias gin_trgm_ops)`, `GIN (route_short_name gin_trgm_ops)`, `GIN (route_long_name gin_trgm_ops)` enable sub-10ms typo-tolerant autocomplete and corridor search.
4. **Timetable & Pattern Lookup Indexes:**
   - `idx_stop_times_city_stop_dep (city_id, stop_id, departure_secs)` powers fast upcoming stop departures and RAPTOR access scans.
   - `idx_route_patterns_stop_ids_gin` (`GIN` on `ordered_stop_ids TEXT[]`) lets `Stop Service` find every route serving a stop pole in a single index lookup (`stop_id = ANY(ordered_stop_ids)`).

---

## 4. Handling Missing or Incomplete Data

Transport datasets in Indian cities frequently omit optional GTFS fields or files. ZTransit handles every gap explicitly without fabricating data:

| Missing / Incomplete Condition | Database & Pipeline Behavior | UI / API Provenance Behavior |
| --- | --- | --- |
| **`shapes.txt` absent** *(verified in `mtc-gtfs.zip`)* | `trips.shape_id` remains `NULL`; `route_patterns.has_shape_geometry = FALSE`; `fallback_line_geom` builds stop-to-stop `LineString` via `ST_MakeLine`. | Map renders dashed stop-to-stop connectors with `"Approximate route path (stop-to-stop)"`. |
| **`calendar_dates.txt` or `frequencies.txt` absent** | Tables remain empty for that `city_id`; SQL queries handle empty sets cleanly. | Standard `calendars` or `stop_times` drive schedules. |
| **`trip_headsign` or `direction_hint` missing** | Stored as `NULL` in DB (never guessed at DB level); API derives display label from `route_long_name` or final stop name in `ordered_stop_ids`. | Displays `"Towards <last_stop_name>"`. |
| **`feed_start_date` / `feed_end_date` empty in `feed_info.txt`** | `dataset_imports.feed_start_date` is nullable; `calendars` min/max dates + `last_verified_at` are surfaced instead. | Displays `"Dataset verified on <date>"`. |
| **No GTFS-RT live feed (`supports_live_tracking = FALSE`)** | `vehicle_positions` stays empty; live ingestion worker is disabled for `chennai`. | `Tracking Service` returns `live_available: false`; UI displays `"Live tracking unavailable"`. |
| **Zero/corrupt coordinates or out-of-bounds stops** | Rejected by `validate_gtfs.py` before DB transaction begins (`STOPS_OUT_OF_CITY_BOUNDS` error). | Corrupt feeds never overwrite production tables. |
