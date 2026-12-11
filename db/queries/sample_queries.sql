-- ============================================================================
-- ZTransit Phase 5: Sample PostgreSQL + PostGIS Operational Queries
-- ============================================================================

-- 1. Discover nearby bus stops within 600 meters using PostGIS spatial index
--    Also aggregates routes departing from each stop pole.
SELECT
    s.stop_id,
    s.stop_name,
    s.direction_hint,
    s.stop_lat,
    s.stop_lon,
    ROUND(ST_Distance(
        s.geom,
        ST_SetSRID(ST_MakePoint(80.2707, 13.0827), 4326)::geography
    )::numeric, 1) AS distance_meters,
    COALESCE(
        ARRAY_AGG(DISTINCT r.route_short_name ORDER BY r.route_short_name)
        FILTER (WHERE r.route_short_name IS NOT NULL),
        '{}'
    ) AS serving_routes
FROM stops s
LEFT JOIN route_patterns rp
    ON rp.city_id = s.city_id
   AND s.stop_id = ANY(rp.ordered_stop_ids)
LEFT JOIN routes r
    ON r.city_id = rp.city_id
   AND r.route_id = rp.route_id
WHERE s.city_id = 'chennai'
  AND ST_DWithin(
        s.geom,
        ST_SetSRID(ST_MakePoint(80.2707, 13.0827), 4326)::geography,
        600
      )
GROUP BY s.city_id, s.stop_id, s.stop_name, s.direction_hint, s.stop_lat, s.stop_lon, s.geom
ORDER BY distance_meters ASC
LIMIT 20;

-- 2. Search bus routes by route code or corridor using trigram similarity
SELECT
    r.route_id,
    r.route_short_name,
    r.route_long_name,
    r.service_tier,
    a.agency_name,
    r.last_updated_at
FROM routes r
JOIN agencies a
    ON a.city_id = r.city_id AND a.agency_id = r.agency_id
WHERE r.city_id = 'chennai'
  AND (
      r.route_short_name ILIKE '%21G%'
      OR r.route_long_name ILIKE '%Kilambakkam%'
      OR similarity(r.route_short_name || ' ' || r.route_long_name, '21G Kilambakkam') > 0.2
  )
ORDER BY
    (r.route_short_name ILIKE '21G%') DESC,
    similarity(r.route_short_name, '21G') DESC
LIMIT 25;

-- 3. Retrieve directional ordered stop sequence for a route
SELECT
    rp.direction_id,
    rp.headsign,
    rp.has_shape_geometry,
    ord.seq AS stop_sequence,
    s.stop_id,
    s.stop_name,
    s.stop_lat,
    s.stop_lon
FROM route_patterns rp
CROSS JOIN LATERAL UNNEST(rp.ordered_stop_ids) WITH ORDINALITY AS ord(stop_id, seq)
JOIN stops s
    ON s.city_id = rp.city_id AND s.stop_id = ord.stop_id
WHERE rp.city_id = 'chennai'
  AND rp.route_id = '18751'
ORDER BY rp.direction_id ASC, ord.seq ASC;

-- 4. Retrieve upcoming scheduled departures from a stop for a given date & time window
--    Explicitly tags provenance as 'scheduled' (Tier 1).
WITH active_services AS (
    SELECT c.service_id
    FROM calendars c
    WHERE c.city_id = 'chennai'
      AND DATE '2026-12-11' BETWEEN c.start_date AND c.end_date
      AND (
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 1 AND c.monday) OR
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 2 AND c.tuesday) OR
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 3 AND c.wednesday) OR
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 4 AND c.thursday) OR
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 5 AND c.friday) OR
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 6 AND c.saturday) OR
          (EXTRACT(ISODOW FROM DATE '2026-12-11') = 7 AND c.sunday)
      )
    UNION
    SELECT cd.service_id
    FROM calendar_dates cd
    WHERE cd.city_id = 'chennai'
      AND cd.service_date = DATE '2026-12-11'
      AND cd.exception_type = 1
    EXCEPT
    SELECT cd.service_id
    FROM calendar_dates cd
    WHERE cd.city_id = 'chennai'
      AND cd.service_date = DATE '2026-12-11'
      AND cd.exception_type = 2
)
SELECT
    r.route_short_name,
    r.route_long_name,
    t.direction_id,
    st.departure_time,
    'scheduled'::text AS provenance
FROM stop_times st
JOIN trips t
    ON t.city_id = st.city_id AND t.trip_id = st.trip_id
JOIN routes r
    ON r.city_id = t.city_id AND r.route_id = t.route_id
JOIN active_services svc
    ON svc.service_id = t.service_id
WHERE st.city_id = 'chennai'
  AND st.stop_id = '9731'
  AND st.departure_secs BETWEEN (12 * 3600) AND (14 * 3600)
ORDER BY st.departure_secs ASC
LIMIT 30;

-- 5. Find valid walking transfer stop pairs (<= 250m apart) between distinct stops
SELECT
    s1.stop_id AS from_stop_id,
    s1.stop_name AS from_stop_name,
    s2.stop_id AS to_stop_id,
    s2.stop_name AS to_stop_name,
    ROUND(ST_Distance(s1.geom, s2.geom)::numeric, 1) AS walk_meters,
    CEIL(ST_Distance(s1.geom, s2.geom) / 1.2) + 300 AS min_transfer_buffer_secs
FROM stops s1
JOIN stops s2
    ON s1.city_id = s2.city_id
   AND s1.stop_id < s2.stop_id
   AND ST_DWithin(s1.geom, s2.geom, 250)
WHERE s1.city_id = 'chennai'
LIMIT 25;

-- 6. Audit dataset freshness, attribution, and capability flags per city
SELECT
    c.city_id,
    c.name,
    c.supports_live_tracking,
    c.attribution_text,
    di.dataset_version,
    ds.source_url,
    ds.license_name,
    di.imported_at,
    di.last_verified_at,
    di.row_counts_json
FROM cities c
LEFT JOIN LATERAL (
    SELECT *
    FROM dataset_imports di2
    WHERE di2.city_id = c.city_id AND di2.status = 'loaded'
    ORDER BY di2.imported_at DESC
    LIMIT 1
) di ON TRUE
LEFT JOIN data_sources ds ON ds.source_id = di.source_id;

-- 7. Capability-gated live vehicle positions query (enforces <= 90s Live / <= 300s Stale)
SELECT
    vp.vehicle_id,
    vp.route_id,
    vp.trip_id,
    vp.latitude,
    vp.longitude,
    vp.bearing,
    EXTRACT(EPOCH FROM (NOW() - vp.observed_at))::integer AS telemetry_age_secs,
    CASE
        WHEN EXTRACT(EPOCH FROM (NOW() - vp.observed_at)) <= 90 THEN 'live'
        ELSE 'stale'
    END AS provenance
FROM vehicle_positions vp
JOIN agencies a
    ON a.city_id = vp.city_id AND a.agency_id = vp.agency_id
WHERE vp.city_id = 'chennai'
  AND a.supports_live_tracking = TRUE
  AND vp.observed_at >= NOW() - INTERVAL '300 seconds';
