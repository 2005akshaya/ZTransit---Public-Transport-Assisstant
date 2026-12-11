"""
ZTransit Phase 3M: Disposable Browser E2E PostgreSQL/PostGIS Database Setup.

Creates `ztransit_phase3m_e2e`, asserts `current_database() == 'ztransit_phase3m_e2e'`
before any schema or data write, applies migrations 001..004 and seeds 001..005,
and seeds verified Chennai MTC GTFS data via `import_gtfs.py`.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import psycopg

REPO_ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "gtfs-ingest"))

from import_gtfs import load_into_postgres
from validate_gtfs import validate_gtfs_archive

MTC_ZIP = REPO_ROOT / "poc" / "data" / "mtc-gtfs.zip"
TARGET_DB = "ztransit_phase3m_e2e"

BASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit",
).rsplit("/", 1)[0]
ADMIN_DB_URL = f"{BASE_URL}/postgres"
E2E_DB_URL = f"{BASE_URL}/{TARGET_DB}"


def main() -> int:
    with psycopg.connect(ADMIN_DB_URL, autocommit=True) as conn:
        conn.execute(f"DROP DATABASE IF EXISTS {TARGET_DB} WITH (FORCE)")
        conn.execute(f"CREATE DATABASE {TARGET_DB}")

    with psycopg.connect(E2E_DB_URL) as conn:
        db_name = conn.execute("SELECT current_database()").fetchone()[0]
        if db_name != TARGET_DB:
            raise RuntimeError(f"Refusing setup: connected to {db_name!r}, expected {TARGET_DB!r}")

        for rel in (
            "db/migrations/001_init_postgis_schema.sql",
            "db/seeds/001_seed_chennai_metadata.sql",
            "db/migrations/002_tamil_nadu_multicity.sql",
            "db/seeds/002_seed_tamil_nadu_metadata.sql",
            "db/migrations/003_tamil_nadu_city_coverage.sql",
            "db/seeds/003_seed_tamil_nadu_cities_catalog.sql",
            "db/migrations/004_canonical_coverage_and_integrity.sql",
            "db/seeds/004_tamil_nadu_data_sources.sql",
            "db/seeds/005_seed_tiruppur_dindigul.sql",
        ):
            conn.execute((REPO_ROOT / rel).read_text(encoding="utf-8"))
        conn.commit()

    mtc_report = validate_gtfs_archive(MTC_ZIP, "chennai")
    if not mtc_report["valid"]:
        raise RuntimeError(f"MTC GTFS failed validation: {mtc_report['errors']}")

    res = load_into_postgres(
        E2E_DB_URL,
        MTC_ZIP,
        city_id="chennai",
        operator_id="MTC",
        source_id="chennai-mtc-community-gtfs",
        dataset_version="mtc-phase3m-e2e",
        report=mtc_report,
        mode="operator-append",
        id_prefix="",
    )
    if res["status"] != "loaded":
        raise RuntimeError(f"Unexpected import status: {res}")

    with psycopg.connect(E2E_DB_URL) as conn:
        db_name = conn.execute("SELECT current_database()").fetchone()[0]
        if db_name != TARGET_DB:
            raise RuntimeError(f"Isolation error: {db_name}")
        counts = {
            "routes": conn.execute("SELECT COUNT(*)::int FROM routes WHERE city_id='chennai'").fetchone()[0],
            "stops": conn.execute("SELECT COUNT(*)::int FROM stops WHERE city_id='chennai'").fetchone()[0],
            "trips": conn.execute("SELECT COUNT(*)::int FROM trips WHERE city_id='chennai'").fetchone()[0],
            "stop_times": conn.execute("SELECT COUNT(*)::int FROM stop_times WHERE city_id='chennai'").fetchone()[0],
            "route_patterns": conn.execute("SELECT COUNT(*)::int FROM route_patterns WHERE city_id='chennai'").fetchone()[0],
            "calendars": conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai'").fetchone()[0],
            "cities": conn.execute("SELECT COUNT(*)::int FROM cities").fetchone()[0],
        }
    print(f"Seeded {TARGET_DB} successfully:", counts)
    print("Skipped unsafe service IDs:", res.get("skipped_unsafe_service_ids", []))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
