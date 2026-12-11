-- ============================================================================
-- ZTransit Phase 2A: Add Tiruppur & Dindigul to Tamil Nadu City Catalog
-- Note: Both cities are kept inactive (is_active = FALSE, not_yet_supported)
-- with zero fabricated routes, stops, trips, or schedules.
-- ============================================================================

BEGIN;

INSERT INTO cities (
    city_id, name, district_name, state_code, state_name, city_type, country_code, timezone,
    center_lat, center_lon, bbox_min_lat, bbox_min_lon, bbox_max_lat, bbox_max_lon,
    supports_live_tracking, coverage_status, coverage_notes, attribution_text, is_active, display_order
) VALUES
    (
        'tiruppur', 'Tiruppur', 'Tiruppur', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        11.1085, 77.3411, 11.0200, 77.2500, 11.2000, 77.4500,
        FALSE, 'not_yet_supported',
        'TNSTC Coimbatore (Tiruppur region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 11
    ),
    (
        'dindigul', 'Dindigul', 'Dindigul', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        10.3624, 77.9695, 10.2800, 77.8800, 10.4500, 78.0600,
        FALSE, 'not_yet_supported',
        'TNSTC Madurai (Dindigul region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 12
    )
ON CONFLICT (city_id) DO UPDATE SET
    district_name = EXCLUDED.district_name,
    center_lat = EXCLUDED.center_lat,
    center_lon = EXCLUDED.center_lon,
    bbox_min_lat = EXCLUDED.bbox_min_lat,
    bbox_min_lon = EXCLUDED.bbox_min_lon,
    bbox_max_lat = EXCLUDED.bbox_max_lat,
    bbox_max_lon = EXCLUDED.bbox_max_lon,
    coverage_status = EXCLUDED.coverage_status,
    coverage_notes = EXCLUDED.coverage_notes,
    display_order = EXCLUDED.display_order,
    updated_at = NOW();

COMMIT;
