-- ============================================================================
-- ZTransit Phase 3 (Tamil Nadu Expansion): City District & Coverage Metadata
-- ============================================================================

BEGIN;

ALTER TABLE cities
    ADD COLUMN IF NOT EXISTS district_name TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS coverage_status TEXT NOT NULL DEFAULT 'not_yet_supported'
        CHECK (coverage_status IN (
            'fully_available',
            'partially_available',
            'schedule_data_available',
            'integration_pending',
            'not_yet_supported'
        )),
    ADD COLUMN IF NOT EXISTS coverage_notes TEXT;

COMMIT;
