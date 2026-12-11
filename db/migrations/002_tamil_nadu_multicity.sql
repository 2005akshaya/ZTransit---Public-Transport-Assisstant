-- ============================================================================
-- ZTransit Phase 2 (Tamil Nadu Expansion): Multi-City & Multi-Operator Schema
-- Scope: STRICTLY Tamil Nadu, India (state_code = 'TN')
-- Additive & backward-compatible: preserves all existing Chennai records.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. State Registry (Strictly Tamil Nadu)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS states (
    state_code              TEXT PRIMARY KEY CHECK (state_code = 'TN'),
    state_name              TEXT NOT NULL UNIQUE,
    country_code            CHAR(2) NOT NULL DEFAULT 'IN',
    default_timezone        TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO states (state_code, state_name, country_code, default_timezone, is_active)
VALUES ('TN', 'Tamil Nadu', 'IN', 'Asia/Kolkata', TRUE)
ON CONFLICT (state_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Transport Modes Registry (GTFS route_type aligned)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transport_modes (
    mode_id                 SMALLINT PRIMARY KEY,          -- GTFS route_type: 1=Metro, 2=Rail, 3=Bus, 4=Ferry
    mode_code               TEXT NOT NULL UNIQUE,          -- 'METRO', 'RAIL', 'BUS', 'FERRY'
    display_name            TEXT NOT NULL,
    description             TEXT
);

INSERT INTO transport_modes (mode_id, mode_code, display_name, description) VALUES
    (1, 'METRO', 'Metro Rail', 'Urban rapid transit / metro rail'),
    (2, 'RAIL', 'Suburban / Commuter Rail', 'Suburban or regional passenger rail'),
    (3, 'BUS', 'Bus', 'City, metropolitan, or mofussil bus service'),
    (4, 'FERRY', 'Ferry', 'Inland or coastal passenger ferry')
ON CONFLICT (mode_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Enhance Cities Table for Tamil Nadu Multi-City Configuration
-- ----------------------------------------------------------------------------
ALTER TABLE cities
    ADD COLUMN IF NOT EXISTS state_code TEXT NOT NULL DEFAULT 'TN' REFERENCES states(state_code),
    ADD COLUMN IF NOT EXISTS city_type TEXT NOT NULL DEFAULT 'metro' CHECK (city_type IN ('metro', 'municipal_corporation', 'intercity', 'town')),
    ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 100;

-- Enforce Tamil Nadu scope on cities
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_cities_tamil_nadu_state'
    ) THEN
        ALTER TABLE cities
            ADD CONSTRAINT chk_cities_tamil_nadu_state
            CHECK (state_code = 'TN' AND state_name = 'Tamil Nadu');
    END IF;
END $$;

-- Curated City Transit Hubs (replaces hardcoded frontend CHENNAI_HUBS)
CREATE TABLE IF NOT EXISTS city_hubs (
    hub_id                  TEXT NOT NULL,
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    hub_name                TEXT NOT NULL,
    hub_lat                 DOUBLE PRECISION NOT NULL CHECK (hub_lat BETWEEN -90 AND 90),
    hub_lon                 DOUBLE PRECISION NOT NULL CHECK (hub_lon BETWEEN -180 AND 180),
    hub_type                TEXT NOT NULL DEFAULT 'bus_terminus' CHECK (hub_type IN ('bus_terminus', 'railway_station', 'metro_station', 'transit_hub')),
    display_order           INTEGER NOT NULL DEFAULT 100,
    PRIMARY KEY (city_id, hub_id)
);

-- ----------------------------------------------------------------------------
-- 4. Enhance Agencies (Transport Operators) & Data Sources
-- ----------------------------------------------------------------------------
ALTER TABLE agencies
    ADD COLUMN IF NOT EXISTS operator_code TEXT,
    ADD COLUMN IF NOT EXISTS primary_mode_id SMALLINT NOT NULL DEFAULT 3 REFERENCES transport_modes(mode_id),
    ADD COLUMN IF NOT EXISTS provider_adapter TEXT NOT NULL DEFAULT 'static_gtfs',
    ADD COLUMN IF NOT EXISTS operator_config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Allow curated_timetable in data_sources alongside GTFS/OSM types
ALTER TABLE data_sources
    DROP CONSTRAINT IF EXISTS data_sources_source_type_check;

ALTER TABLE data_sources
    ADD CONSTRAINT data_sources_source_type_check
    CHECK (source_type IN ('official_gtfs', 'community_gtfs', 'official_gtfs_rt', 'osm_extract', 'curated_timetable'));

-- ----------------------------------------------------------------------------
-- 5. Fare Information (GTFS fare_attributes & fare_rules, city-scoped)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fare_attributes (
    city_id                 TEXT NOT NULL REFERENCES cities(city_id) ON DELETE CASCADE,
    fare_id                 TEXT NOT NULL,
    agency_id               TEXT,
    price                   NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    currency_type           CHAR(3) NOT NULL DEFAULT 'INR',
    payment_method          SMALLINT NOT NULL DEFAULT 0 CHECK (payment_method IN (0, 1)), -- 0=Onboard, 1=Before boarding
    transfers               SMALLINT CHECK (transfers IN (0, 1, 2)),                     -- NULL = unlimited
    transfer_duration       INTEGER CHECK (transfer_duration >= 0),
    service_tier            TEXT,                                                        -- e.g. Ordinary, Express, Deluxe, AC
    notes                   TEXT,
    source_id               TEXT REFERENCES data_sources(source_id),
    last_updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (city_id, fare_id),
    FOREIGN KEY (city_id, agency_id) REFERENCES agencies(city_id, agency_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS fare_rules (
    rule_id                 BIGSERIAL PRIMARY KEY,
    city_id                 TEXT NOT NULL,
    fare_id                 TEXT NOT NULL,
    route_id                TEXT,
    origin_id               TEXT,
    destination_id          TEXT,
    contains_id             TEXT,
    FOREIGN KEY (city_id, fare_id) REFERENCES fare_attributes(city_id, fare_id) ON DELETE CASCADE,
    FOREIGN KEY (city_id, route_id) REFERENCES routes(city_id, route_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fare_rules_city_route
    ON fare_rules (city_id, route_id);

CREATE INDEX IF NOT EXISTS idx_city_hubs_city_order
    ON city_hubs (city_id, display_order);

CREATE INDEX IF NOT EXISTS idx_agencies_city_mode
    ON agencies (city_id, primary_mode_id);

COMMIT;
