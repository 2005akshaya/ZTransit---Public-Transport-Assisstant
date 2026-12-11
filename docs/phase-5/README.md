# Phase 5: Database Design and Transport Data Engineering

This directory contains the PostgreSQL + PostGIS database architecture, GTFS validation & ingestion pipeline, sample spatial/schedule SQL queries, and empirical Chennai data governance documentation.

## Deliverables

| Deliverable | Location | Contents |
| --- | --- | --- |
| **1. Database Schema SQL** | [`db/migrations/001_init_postgis_schema.sql`](../../db/migrations/001_init_postgis_schema.sql), [`db/seeds/001_seed_chennai_metadata.sql`](../../db/seeds/001_seed_chennai_metadata.sql) | Multi-city GTFS + PostGIS DDL with composite keys, GIST/GIN/B-Tree indexes, and capability-gated live/alert tables. |
| **2. ER Diagram & Data Model** | [`01-er-diagram-and-data-model.md`](01-er-diagram-and-data-model.md) | Mermaid `erDiagram`, GTFS mapping, PostGIS spatial choices, and missing/incomplete data handling. |
| **3 & 4. GTFS Import Pipeline & Validation Scripts** | [`scripts/gtfs-ingest/validate_gtfs.py`](../../scripts/gtfs-ingest/validate_gtfs.py), [`scripts/gtfs-ingest/import_gtfs.py`](../../scripts/gtfs-ingest/import_gtfs.py), [`02-gtfs-pipeline-validation-and-governance.md`](02-gtfs-pipeline-validation-and-governance.md) | Automated GTFS validation, duplicate stop/route detection, atomic PostgreSQL COPY loader, refresh procedures & governance. |
| **5, 6 & 7. DB Setup Guide, Sample Queries & Data Sources** | [`db/queries/sample_queries.sql`](../../db/queries/sample_queries.sql), [`docker-compose.yml`](../../docker-compose.yml), [`03-database-setup-and-data-sources.md`](03-database-setup-and-data-sources.md) | Local PostGIS Docker setup, tested query catalog, and verified Chennai data source documentation. |
