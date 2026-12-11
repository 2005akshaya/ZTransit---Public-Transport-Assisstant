-- ============================================================================
-- ZTransit Phase 5: Initial City & Data Source Seed (Chennai, Tamil Nadu)
-- Note: Does NOT fabricate any routes, stops, or schedules.
-- Routes, stops, trips, and stop_times enter strictly via scripts/gtfs-ingest/
-- ============================================================================

BEGIN;

INSERT INTO cities (
    city_id,
    name,
    state_name,
    country_code,
    timezone,
    center_lat,
    center_lon,
    bbox_min_lat,
    bbox_min_lon,
    bbox_max_lat,
    bbox_max_lon,
    supports_live_tracking,
    attribution_text,
    is_active
) VALUES (
    'chennai',
    'Chennai',
    'Tamil Nadu',
    'IN',
    'Asia/Kolkata',
    13.0827,
    80.2707,
    12.5000,
    79.7000,
    13.6000,
    80.4500,
    FALSE,
    'Map data © OpenStreetMap contributors (ODbL). Chennai bus schedule data compiled from community MTC GTFS archive (IthuUngalSoththu / ChennaiGTFS).',
    TRUE
)
ON CONFLICT (city_id) DO UPDATE SET
    attribution_text = EXCLUDED.attribution_text,
    updated_at = NOW();

INSERT INTO data_sources (
    source_id,
    city_id,
    name,
    source_type,
    source_url,
    license_name,
    attribution_required,
    is_official,
    notes
) VALUES (
    'chennai-mtc-community-gtfs',
    'chennai',
    'UngalSoththu ChennaiGTFS (mtc-gtfs.zip)',
    'community_gtfs',
    'https://github.com/ungalsoththu/ChennaiGTFS',
    'MIT (Repo) / Underlying MTC Schedule Rights Unverified for Commercial Redistribution',
    'Schedule data compiled from ChennaiGTFS (IthuUngalSoththu)',
    FALSE,
    'Static MTC bus schedule archive (4,611 routes, 5,580 stops, 47,047 trips verified in Phase 3). No shapes.txt or real-time feed included.'
)
ON CONFLICT (source_id) DO UPDATE SET
    notes = EXCLUDED.notes;

COMMIT;
