-- ============================================================================
-- ZTransit Phase 3R: Dataset Provenance & Freshness Metadata Hardening
-- Additive, idempotent schema extension preserving existing import history.
-- ============================================================================

BEGIN;

ALTER TABLE dataset_imports
    ADD COLUMN IF NOT EXISTS source_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS retrieved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS importer_version TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT FALSE;

-- Preserve audit history on rollback by allowing 'rolled_back' status
ALTER TABLE dataset_imports
    DROP CONSTRAINT IF EXISTS dataset_imports_status_check;

ALTER TABLE dataset_imports
    ADD CONSTRAINT dataset_imports_status_check
    CHECK (status IN ('validating', 'loaded', 'failed', 'superseded', 'rolled_back'));

-- Sync is_active for currently loaded rows without altering historical rows
UPDATE dataset_imports
SET is_active = (status = 'loaded')
WHERE is_active IS DISTINCT FROM (status = 'loaded');

COMMIT;
