-- ============================================================================
-- ZTransit Phase 2 (Tamil Nadu Expansion): Chennai City Hubs & Operator Metadata
-- Note: Strictly additive; preserves all existing Chennai routes, stops, trips.
-- Does NOT fabricate routes/stops/schedules for unsupported cities.
-- ============================================================================

BEGIN;

UPDATE cities
SET
    state_code = 'TN',
    city_type = 'metro',
    display_order = 1,
    updated_at = NOW()
WHERE city_id = 'chennai';

-- Curated Chennai transit hubs (moved from hardcoded frontend CHENNAI_HUBS)
INSERT INTO city_hubs (city_id, hub_id, hub_name, hub_lat, hub_lon, hub_type, display_order) VALUES
    ('chennai', 'chennai-central', 'Chennai Central', 13.0827, 80.2707, 'transit_hub', 1),
    ('chennai', 't-nagar', 'T. Nagar', 13.0386, 80.2336, 'bus_terminus', 2),
    ('chennai', 'koyambedu-cmbt', 'Koyambedu (CMBT)', 13.0694, 80.2054, 'bus_terminus', 3),
    ('chennai', 'guindy', 'Guindy', 13.0087, 80.2126, 'transit_hub', 4),
    ('chennai', 'adyar', 'Adyar', 13.0065, 80.2578, 'bus_terminus', 5)
ON CONFLICT (city_id, hub_id) DO UPDATE SET
    hub_name = EXCLUDED.hub_name,
    hub_lat = EXCLUDED.hub_lat,
    hub_lon = EXCLUDED.hub_lon,
    hub_type = EXCLUDED.hub_type,
    display_order = EXCLUDED.display_order;

-- Annotate existing Chennai MTC agency with operator metadata
UPDATE agencies
SET
    operator_code = 'MTC',
    primary_mode_id = 3,
    provider_adapter = 'static_gtfs',
    operator_config = '{"gtfs_source": "chennai-mtc-community-gtfs"}'::jsonb,
    last_updated_at = NOW()
WHERE city_id = 'chennai'
  AND (operator_code IS NULL OR operator_code = 'MTC');

COMMIT;
