-- ============================================================================
-- ZTransit Phase 2A: Database & Multi-City Architecture Hardening
-- 1. Canonical 7-value coverage_status model with explicit legacy mapping
-- 2. City identifier format & duplicate (state_code, LOWER(name)) prevention
-- 3. Active-city safety check (unsupported/pending cities cannot be active)
-- 4. Referential integrity for routes.route_type & service_alerts -> agencies
-- 5. Spatial GIST index on route_patterns.fallback_line_geom
-- Note: Idempotent; never modifies already-applied 001/002/003 migrations.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Canonical Coverage Status Mapping & Constraint
-- ----------------------------------------------------------------------------
ALTER TABLE cities
    DROP CONSTRAINT IF EXISTS cities_coverage_status_check;

-- Explicit mapping from Phase 3 legacy values to canonical Phase 2A statuses
UPDATE cities
SET coverage_status = CASE coverage_status
    WHEN 'fully_available' THEN 'fully_supported'
    WHEN 'partially_available' THEN 'partial_data_available'
    ELSE coverage_status
END
WHERE coverage_status IN ('fully_available', 'partially_available');

ALTER TABLE cities
    ADD CONSTRAINT cities_coverage_status_check
    CHECK (coverage_status IN (
        'fully_supported',
        'route_data_available',
        'schedule_data_available',
        'partial_data_available',
        'live_tracking_available',
        'integration_pending',
        'not_yet_supported'
    ));

-- Prevent unsupported or integration-pending cities from being marked active
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_cities_active_requires_supported_status'
    ) THEN
        ALTER TABLE cities
            ADD CONSTRAINT chk_cities_active_requires_supported_status
            CHECK (NOT is_active OR coverage_status NOT IN ('integration_pending', 'not_yet_supported'));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. City Identifier Format & Duplicate City Prevention
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_cities_id_format'
    ) THEN
        ALTER TABLE cities
            ADD CONSTRAINT chk_cities_id_format
            CHECK (city_id ~ '^[a-z0-9-]+$');
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cities_state_name_unique
    ON cities (state_code, LOWER(name));

-- ----------------------------------------------------------------------------
-- 3. Referential Integrity & Operator Isolation
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_routes_route_type_mode'
    ) THEN
        ALTER TABLE routes
            ADD CONSTRAINT fk_routes_route_type_mode
            FOREIGN KEY (route_type) REFERENCES transport_modes(mode_id);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_service_alerts_city_agency'
    ) THEN
        ALTER TABLE service_alerts
            ADD CONSTRAINT fk_service_alerts_city_agency
            FOREIGN KEY (city_id, agency_id) REFERENCES agencies(city_id, agency_id) ON DELETE SET NULL;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Spatial Index Hardening
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_route_patterns_fallback_geom_gist
    ON route_patterns USING GIST (fallback_line_geom);

COMMIT;
