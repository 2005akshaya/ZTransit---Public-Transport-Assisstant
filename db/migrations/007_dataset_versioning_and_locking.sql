-- ============================================================================
-- ZTransit Phase 3S: Dataset Versioning, Activation Locking & Rollback Audit
-- Additive, idempotent migration preserving all historical import records.
-- ============================================================================

BEGIN;

ALTER TABLE dataset_imports
    ADD COLUMN IF NOT EXISTS operator_id TEXT,
    ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS rolled_back_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS superseded_by_import_id BIGINT REFERENCES dataset_imports(import_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS restored_from_import_id BIGINT REFERENCES dataset_imports(import_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS duration_ms INTEGER,
    ADD COLUMN IF NOT EXISTS error_summary TEXT;

-- Backfill activated_at for currently loaded rows if unset
UPDATE dataset_imports
SET activated_at = imported_at
WHERE status = 'loaded' AND activated_at IS NULL;

-- Enforce at most ONE active ('loaded') dataset per (city_id, source_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_dataset_imports_one_active_per_source
    ON dataset_imports (city_id, source_id)
    WHERE status = 'loaded';

COMMIT;
