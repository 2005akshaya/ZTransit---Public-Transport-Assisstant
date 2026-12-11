-- ============================================================================
-- ZTransit Phase 3P: Performance Index Hardening
-- Target: Eliminate sequential scan on route_patterns during route search
-- ============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS idx_route_patterns_city_route_active
    ON route_patterns (city_id, route_id)
    WHERE trip_count > 0;

COMMIT;
