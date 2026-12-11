-- ============================================================================
-- ZTransit Phase 4 (Tamil Nadu Data Integration): Verified Data Sources Registry
-- Note: Registers verified static GTFS sources for Chennai CMRL & Suburban Rail
-- alongside existing MTC. Does NOT fabricate routes/stops/trips for any city.
-- ============================================================================

BEGIN;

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
) VALUES
    (
        'chennai-cmrl-community-gtfs',
        'chennai',
        'UngalSoththu ChennaiGTFS — CMRL Metro (cmrl-gtfs.zip)',
        'community_gtfs',
        'https://github.com/ungalsoththu/ChennaiGTFS',
        'MIT (Repo) / Underlying CMRL Schedule Rights Unverified for Commercial Redistribution',
        'Metro schedule data compiled from ChennaiGTFS (IthuUngalSoththu)',
        FALSE,
        'Verified static GTFS archive for Chennai Metro Rail (CMRL). Pending ingestion into multi-operator Chennai dataset.'
    ),
    (
        'chennai-srr-community-gtfs',
        'chennai',
        'UngalSoththu ChennaiGTFS — Suburban Rail (srr-gtfs.zip)',
        'community_gtfs',
        'https://github.com/ungalsoththu/ChennaiGTFS',
        'MIT (Repo) / Underlying Southern Railway Schedule Rights Unverified',
        'Suburban rail schedule data compiled from ChennaiGTFS (IthuUngalSoththu)',
        FALSE,
        'Verified static GTFS archive for Chennai Suburban Rail (SRR). Pending ingestion into multi-operator Chennai dataset.'
    )
ON CONFLICT (source_id) DO UPDATE SET
    notes = EXCLUDED.notes;

COMMIT;
