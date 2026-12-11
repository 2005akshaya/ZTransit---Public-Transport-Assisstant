-- ============================================================================
-- ZTransit Phase 5: PostgreSQL + PostGIS Database Schema
-- Compatible with GTFS Static + Multi-City Partitioning + Provenance Tracking
-- Target PostgreSQL: 15+ with PostGIS 3.3+ and pg_trgm
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ----------------------------------------------------------------------------
-- 1. Multi-City Configuration & Provenance Governance
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS cities (
    city_id                 TEXT PRIMARY KEY,              -- e.g. 'chennai', 'delhi', 'bengaluru'
    name                    TEXT NOT NULL,                 -- e.g. 'Chennai'
    state_name              TEXT NOT NULL,                 -- e.g. 'Tamil Nadu'
    country_code            CHAR(2) NOT NULL DEFAULT 'IN',
    timezone                TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    center_lat              DOUBLE PRECISION NOT NULL CHECK (center_lat BETWEEN -90 AND 90),
    center_lon              DOUBLE PRECISION NOT NULL CHECK (center_lon BETWEEN -180 AND 180),
    bbox_min_lat            DOUBLE PRECISION NOT NULL,
    bbox_min_lon            DOUBLE PRECISION NOT NULL,
    bbox_max_lat            DOUBLE PRECISION NOT NULL,
    bbox_max_lon            DOUBLE PRECISION NOT NULL,
    supports_live_tracking  BOOLEAN NOT NULL DEFAULT FALSE,
    attribution_text        TEXT NOT NULL,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (bbox_min_lat < bbox_max_lat AND bbox_min_lon < bbox_max_lon)
);

CREATE TABLE IF NOT EXISTS data_sources (
    source_id               TEXT PRIMARY KEY,              -- e.g. 'chennai-mtc-community-gtfs'
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    name                    TEXT NOT NULL,
    source_type             TEXT NOT NULL CHECK (source_type IN ('official_gtfs', 'community_gtfs', 'official_gtfs_rt', 'osm_extract')),
    source_url              TEXT NOT NULL,
    license_name            TEXT NOT NULL,                 -- e.g. 'MIT', 'ODbL 1.0', 'Unverified - Audit Required'
    attribution_required    TEXT NOT NULL,
    is_official             BOOLEAN NOT NULL DEFAULT FALSE,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dataset_imports (
    import_id               BIGSERIAL PRIMARY KEY,
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    source_id               TEXT NOT NULL REFERENCES data_sources(source_id),
    dataset_version         TEXT NOT NULL,
    file_sha256             CHAR(64) NOT NULL,
    feed_start_date         DATE,                          -- Nullable when feed_info omits dates
    feed_end_date           DATE,
    status                  TEXT NOT NULL CHECK (status IN ('validating', 'loaded', 'failed', 'superseded')),
    row_counts_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
    validation_errors_count INTEGER NOT NULL DEFAULT 0,
    validation_warnings_count INTEGER NOT NULL DEFAULT 0,
    validation_report_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    imported_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_verified_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (city_id, dataset_version, file_sha256)
);

-- ----------------------------------------------------------------------------
-- 2. GTFS Static Core Entities (Composite Keys Scoped by city_id)
-- ----------------------------------------------------------------------------

-- GTFS: agency.txt
CREATE TABLE IF NOT EXISTS agencies (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    agency_id               TEXT NOT NULL,
    agency_name             TEXT NOT NULL,
    agency_url              TEXT,
    agency_timezone         TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    agency_lang             TEXT,
    agency_phone            TEXT,
    supports_live_tracking  BOOLEAN NOT NULL DEFAULT FALSE,
    gtfs_rt_vehicle_url     TEXT,                          -- Null unless genuine verified feed exists
    gtfs_rt_alerts_url      TEXT,
    source_id               TEXT REFERENCES data_sources(source_id),
    last_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, agency_id)
);

-- GTFS: stops.txt
CREATE TABLE IF NOT EXISTS stops (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    stop_id                 TEXT NOT NULL,
    stop_code               TEXT,
    stop_name               TEXT NOT NULL,
    stop_desc               TEXT,
    stop_lat                DOUBLE PRECISION NOT NULL CHECK (stop_lat BETWEEN -90 AND 90),
    stop_lon                DOUBLE PRECISION NOT NULL CHECK (stop_lon BETWEEN -180 AND 180),
    geom                    GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (
                                ST_SetSRID(ST_MakePoint(stop_lon, stop_lat), 4326)::geography
                            ) STORED,
    location_type           SMALLINT NOT NULL DEFAULT 0 CHECK (location_type IN (0, 1, 2, 3, 4)),
    parent_station          TEXT,
    direction_hint          TEXT,                          -- e.g. 'Towards Guindy' (derived or curated)
    bearing_deg             SMALLINT CHECK (bearing_deg BETWEEN 0 AND 359),
    source_id               TEXT REFERENCES data_sources(source_id),
    last_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, stop_id),
    FOREIGN KEY (city_id, parent_station) REFERENCES stops(city_id, stop_id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);

-- Colloquial & Bilingual Stop Aliases (e.g. 'CMBT' -> 'Koyambedu')
CREATE TABLE IF NOT EXISTS stop_aliases (
    alias_id                BIGSERIAL PRIMARY KEY,
    city_id                 TEXT NOT NULL,
    stop_id                 TEXT NOT NULL,
    alias                   TEXT NOT NULL,
    lang                    TEXT NOT NULL DEFAULT 'en',
    FOREIGN KEY (city_id, stop_id) REFERENCES stops(city_id, stop_id) ON DELETE CASCADE,
    UNIQUE (city_id, stop_id, alias)
);

-- GTFS: routes.txt
CREATE TABLE IF NOT EXISTS routes (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    route_id                TEXT NOT NULL,
    agency_id               TEXT NOT NULL,
    route_short_name        TEXT NOT NULL DEFAULT '',
    route_long_name         TEXT NOT NULL DEFAULT '',
    route_desc              TEXT,
    route_type              SMALLINT NOT NULL DEFAULT 3,   -- 3 = Bus, 1 = Metro, 2 = Rail
    service_tier            TEXT NOT NULL DEFAULT 'Ordinary', -- e.g. Ordinary, Express, Deluxe, AC
    route_color             CHAR(6),
    route_text_color        CHAR(6),
    source_id               TEXT REFERENCES data_sources(source_id),
    last_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, route_id),
    FOREIGN KEY (city_id, agency_id) REFERENCES agencies(city_id, agency_id) ON DELETE CASCADE,
    CHECK (route_short_name <> '' OR route_long_name <> '')
);

-- GTFS: calendar.txt
CREATE TABLE IF NOT EXISTS calendars (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    service_id              TEXT NOT NULL,
    monday                  BOOLEAN NOT NULL,
    tuesday                 BOOLEAN NOT NULL,
    wednesday               BOOLEAN NOT NULL,
    thursday                BOOLEAN NOT NULL,
    friday                  BOOLEAN NOT NULL,
    saturday                BOOLEAN NOT NULL,
    sunday                  BOOLEAN NOT NULL,
    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL,
    last_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, service_id),
    CHECK (start_date <= end_date)
);

-- GTFS: calendar_dates.txt (Optional exceptions: 1 = Service Added, 2 = Service Removed)
CREATE TABLE IF NOT EXISTS calendar_dates (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    service_id              TEXT NOT NULL,
    service_date            DATE NOT NULL,
    exception_type          SMALLINT NOT NULL CHECK (exception_type IN (1, 2)),
    PRIMARY KEY (city_id, service_id, service_date)
);

-- GTFS: shapes.txt (Optional route geometry; LineString built per shape_id)
CREATE TABLE IF NOT EXISTS shapes (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    shape_id                TEXT NOT NULL,
    geom                    GEOMETRY(LineString, 4326) NOT NULL,
    point_count             INTEGER NOT NULL CHECK (point_count >= 2),
    length_meters           DOUBLE PRECISION,
    last_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, shape_id)
);

-- GTFS: trips.txt
CREATE TABLE IF NOT EXISTS trips (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    trip_id                 TEXT NOT NULL,
    route_id                TEXT NOT NULL,
    service_id              TEXT NOT NULL,
    direction_id            SMALLINT NOT NULL DEFAULT 0 CHECK (direction_id IN (0, 1)),
    trip_headsign           TEXT,
    shape_id                TEXT,                          -- Nullable when shapes.txt is absent
    block_id                TEXT,
    PRIMARY KEY (city_id, trip_id),
    FOREIGN KEY (city_id, route_id) REFERENCES routes(city_id, route_id) ON DELETE CASCADE,
    FOREIGN KEY (city_id, shape_id) REFERENCES shapes(city_id, shape_id) ON DELETE SET NULL
);

-- GTFS: stop_times.txt
-- Stores both raw GTFS HH:MM:SS text and normalized integer seconds since service day midnight
-- (supporting post-midnight trips >= 24:00:00 such as 24:30:00 -> 88200 seconds)
CREATE TABLE IF NOT EXISTS stop_times (
    city_id                 TEXT NOT NULL,
    trip_id                 TEXT NOT NULL,
    stop_sequence           INTEGER NOT NULL CHECK (stop_sequence >= 0),
    stop_id                 TEXT NOT NULL,
    arrival_time            TEXT NOT NULL,                 -- e.g. '06:20:00'
    departure_time          TEXT NOT NULL,
    arrival_secs            INTEGER NOT NULL CHECK (arrival_secs >= 0),
    departure_secs          INTEGER NOT NULL CHECK (departure_secs >= arrival_secs),
    pickup_type             SMALLINT NOT NULL DEFAULT 0 CHECK (pickup_type IN (0, 1, 2, 3)),
    drop_off_type           SMALLINT NOT NULL DEFAULT 0 CHECK (drop_off_type IN (0, 1, 2, 3)),
    timepoint               SMALLINT NOT NULL DEFAULT 1 CHECK (timepoint IN (0, 1)),
    PRIMARY KEY (city_id, trip_id, stop_sequence),
    FOREIGN KEY (city_id, trip_id) REFERENCES trips(city_id, trip_id) ON DELETE CASCADE,
    FOREIGN KEY (city_id, stop_id) REFERENCES stops(city_id, stop_id) ON DELETE CASCADE
);

-- GTFS: frequencies.txt (Optional headway-based schedules)
CREATE TABLE IF NOT EXISTS frequencies (
    city_id                 TEXT NOT NULL,
    trip_id                 TEXT NOT NULL,
    start_time              TEXT NOT NULL,
    end_time                TEXT NOT NULL,
    start_secs              INTEGER NOT NULL CHECK (start_secs >= 0),
    end_secs                INTEGER NOT NULL CHECK (end_secs >= start_secs),
    headway_secs            INTEGER NOT NULL CHECK (headway_secs > 0),
    exact_times             SMALLINT NOT NULL DEFAULT 0 CHECK (exact_times IN (0, 1)),
    PRIMARY KEY (city_id, trip_id, start_secs),
    FOREIGN KEY (city_id, trip_id) REFERENCES trips(city_id, trip_id) ON DELETE CASCADE
);

-- Precomputed Route Pattern & Stop-Route Lookup Tables (populated during GTFS import)
CREATE TABLE IF NOT EXISTS route_patterns (
    city_id                 TEXT NOT NULL,
    pattern_id              TEXT NOT NULL,                 -- e.g. '<route_id>_d<direction_id>_<hash>'
    route_id                TEXT NOT NULL,
    direction_id            SMALLINT NOT NULL CHECK (direction_id IN (0, 1)),
    headsign                TEXT,
    ordered_stop_ids        TEXT[] NOT NULL,
    representative_trip_id  TEXT NOT NULL,
    trip_count              INTEGER NOT NULL DEFAULT 1,
    has_shape_geometry      BOOLEAN NOT NULL DEFAULT FALSE,
    fallback_line_geom      GEOMETRY(LineString, 4326),    -- Stop-to-stop geometry if shapes.txt absent
    PRIMARY KEY (city_id, pattern_id),
    FOREIGN KEY (city_id, route_id) REFERENCES routes(city_id, route_id) ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 3. Conditional Real-Time & Service Alert Tables (Data-Gated)
--    Empty by default when agencies.supports_live_tracking = FALSE (Chennai MVP)
-- ----------------------------------------------------------------------------

-- GTFS-RT: VehiclePositions (ephemeral, strictly TTL-governed)
CREATE TABLE IF NOT EXISTS vehicle_positions (
    city_id                 TEXT NOT NULL,
    agency_id               TEXT NOT NULL,
    vehicle_id              TEXT NOT NULL,
    trip_id                 TEXT,
    route_id                TEXT,
    latitude                DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude               DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom                    GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (
                                ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
                            ) STORED,
    bearing                 REAL,
    speed_mps               REAL,
    observed_at             TIMESTAMPTZ NOT NULL,          -- Feed telemetry timestamp
    ingested_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source_id               TEXT NOT NULL REFERENCES data_sources(source_id),
    PRIMARY KEY (city_id, agency_id, vehicle_id),
    FOREIGN KEY (city_id, agency_id) REFERENCES agencies(city_id, agency_id) ON DELETE CASCADE
);

-- GTFS-RT: ServiceAlerts (or verified operator diversion notices)
CREATE TABLE IF NOT EXISTS service_alerts (
    alert_id                BIGSERIAL PRIMARY KEY,
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    agency_id               TEXT,
    external_alert_id       TEXT,
    route_id                TEXT,
    stop_id                 TEXT,
    cause                   TEXT NOT NULL DEFAULT 'UNKNOWN_CAUSE',
    effect                  TEXT NOT NULL DEFAULT 'UNKNOWN_EFFECT',
    header_text             TEXT NOT NULL,
    description_text        TEXT,
    active_from             TIMESTAMPTZ NOT NULL,
    active_until            TIMESTAMPTZ,
    source_id               TEXT REFERENCES data_sources(source_id),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Indexes (Spatial GIST, Trigram Search GIN, and Timetable B-Tree)
-- ----------------------------------------------------------------------------

-- Spatial indexes
CREATE INDEX IF NOT EXISTS idx_stops_geom_gist
    ON stops USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_shapes_geom_gist
    ON shapes USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_vehicle_positions_geom_gist
    ON vehicle_positions USING GIST (geom);

-- Fuzzy / Autocomplete trigram text search indexes
CREATE INDEX IF NOT EXISTS idx_stops_name_trgm
    ON stops USING GIN (stop_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_stop_aliases_trgm
    ON stop_aliases USING GIN (alias gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_routes_short_name_trgm
    ON routes USING GIN (route_short_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_routes_long_name_trgm
    ON routes USING GIN (route_long_name gin_trgm_ops);

-- Fast operational & RAPTOR lookup indexes
CREATE INDEX IF NOT EXISTS idx_routes_city_short
    ON routes (city_id, route_short_name);

CREATE INDEX IF NOT EXISTS idx_trips_city_route_dir
    ON trips (city_id, route_id, direction_id, service_id);

CREATE INDEX IF NOT EXISTS idx_stop_times_city_stop_dep
    ON stop_times (city_id, stop_id, departure_secs);

CREATE INDEX IF NOT EXISTS idx_stop_times_city_stop_arr
    ON stop_times (city_id, stop_id, arrival_secs);

CREATE INDEX IF NOT EXISTS idx_stop_times_city_trip_seq
    ON stop_times (city_id, trip_id, stop_sequence);

CREATE INDEX IF NOT EXISTS idx_route_patterns_stop_ids_gin
    ON route_patterns USING GIN (ordered_stop_ids);

CREATE INDEX IF NOT EXISTS idx_vehicle_positions_observed
    ON vehicle_positions (city_id, route_id, observed_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_alerts_active
    ON service_alerts (city_id, is_active, active_from, active_until);

CREATE INDEX IF NOT EXISTS idx_dataset_imports_latest
    ON dataset_imports (city_id, status, imported_at DESC);

COMMIT;
