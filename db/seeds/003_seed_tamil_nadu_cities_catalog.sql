-- ============================================================================
-- ZTransit Phase 3 (Tamil Nadu Expansion): Tamil Nadu City Discovery Catalog
-- Note: Does NOT fabricate any routes, stops, or schedules for unsupported cities.
-- Only Chennai has is_active = TRUE with verified static GTFS schedules.
-- ============================================================================

BEGIN;

UPDATE cities
SET
    district_name = 'Chennai',
    coverage_status = 'schedule_data_available',
    coverage_notes = 'MTC static bus schedules verified (4,611 routes, 5,580 stops). Live GPS/GTFS-RT unavailable.',
    updated_at = NOW()
WHERE city_id = 'chennai';

INSERT INTO cities (
    city_id, name, district_name, state_code, state_name, city_type, country_code, timezone,
    center_lat, center_lon, bbox_min_lat, bbox_min_lon, bbox_max_lat, bbox_max_lon,
    supports_live_tracking, coverage_status, coverage_notes, attribution_text, is_active, display_order
) VALUES
    (
        'coimbatore', 'Coimbatore', 'Coimbatore', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        11.0168, 76.9558, 10.8500, 76.8000, 11.1800, 77.1200,
        FALSE, 'integration_pending',
        'TNSTC Coimbatore & city bus GTFS/schedule data audit pending. No fabricated schedules.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 2
    ),
    (
        'madurai', 'Madurai', 'Madurai', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        9.9252, 78.1198, 9.8000, 77.9800, 10.0500, 78.2500,
        FALSE, 'integration_pending',
        'TNSTC Madurai & city bus schedule data audit pending. No fabricated schedules.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 3
    ),
    (
        'tiruchirappalli', 'Tiruchirappalli', 'Tiruchirappalli', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        10.7905, 78.7047, 10.6800, 78.5800, 10.9200, 78.8300,
        FALSE, 'not_yet_supported',
        'TNSTC Kumbakonam (Trichy region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 4
    ),
    (
        'salem', 'Salem', 'Salem', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        11.6643, 78.1460, 11.5500, 78.0200, 11.7800, 78.2800,
        FALSE, 'not_yet_supported',
        'TNSTC Salem dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 5
    ),
    (
        'tirunelveli', 'Tirunelveli', 'Tirunelveli', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        8.7139, 77.7567, 8.6000, 77.6400, 8.8300, 77.8800,
        FALSE, 'not_yet_supported',
        'TNSTC Tirunelveli dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 6
    ),
    (
        'erode', 'Erode', 'Erode', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        11.3410, 77.7172, 11.2400, 77.6000, 11.4500, 77.8300,
        FALSE, 'not_yet_supported',
        'TNSTC Coimbatore (Erode region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 7
    ),
    (
        'vellore', 'Vellore', 'Vellore', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        12.9165, 79.1325, 12.8200, 79.0200, 13.0200, 79.2500,
        FALSE, 'not_yet_supported',
        'TNSTC Villupuram (Vellore region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 8
    ),
    (
        'thoothukudi', 'Thoothukudi', 'Thoothukudi', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        8.7642, 78.1348, 8.6800, 78.0400, 8.8800, 78.2200,
        FALSE, 'not_yet_supported',
        'TNSTC Tirunelveli (Thoothukudi region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 9
    ),
    (
        'thanjavur', 'Thanjavur', 'Thanjavur', 'TN', 'Tamil Nadu', 'municipal_corporation', 'IN', 'Asia/Kolkata',
        10.7870, 79.1378, 10.6900, 79.0300, 10.8800, 79.2400,
        FALSE, 'not_yet_supported',
        'TNSTC Kumbakonam (Thanjavur region) dataset not yet onboarded.',
        'Map data © OpenStreetMap contributors (ODbL).', FALSE, 10
    )
ON CONFLICT (city_id) DO UPDATE SET
    district_name = EXCLUDED.district_name,
    coverage_status = EXCLUDED.coverage_status,
    coverage_notes = EXCLUDED.coverage_notes,
    display_order = EXCLUDED.display_order,
    updated_at = NOW();

COMMIT;
