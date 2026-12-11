"""
ZTransit Phase 3D Final Hardening: Comprehensive Isolated Multi-Operator GTFS Tests.

Creates a disposable PostgreSQL database (`ztransit_phase3d_test`), applies
migrations 001..004, tests all 9 multi-operator safety, namespacing, FK, and
rollback guarantees using synthetic GTFS fixtures, and drops the disposable DB.
Production `ztransit` is NEVER modified (read-only count verification only).
"""

from __future__ import annotations

import os
import tempfile
import unittest
import zipfile
from pathlib import Path

import psycopg

from import_gtfs import inspect_city_db, load_into_postgres, rollback_operator_source
from validate_gtfs import validate_gtfs_archive

PROD_DB_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit",
)
ADMIN_DB_URL = PROD_DB_URL.rsplit("/", 1)[0] + "/postgres"
TEST_DB_NAME = "ztransit_phase3d_test"
TEST_DB_URL = PROD_DB_URL.rsplit("/", 1)[0] + f"/{TEST_DB_NAME}"
REPO_ROOT = Path(__file__).resolve().parents[2]


def make_gtfs_zip(
    path: Path,
    agency_id: str,
    agency_name: str,
    route_type: int = 3,
    with_shapes: bool = False,
    with_fares: bool = False,
    with_frequencies: bool = False,
    with_calendar_dates: bool = False,
    with_parent_station: bool = False,
    headsign: str = "Central",
    bad_stop_lat: bool = False,
    bad_trip_route_fk: bool = False,
    bad_fare_price: bool = False,
) -> Path:
    stops_csv = (
        "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
        + (f"1,Child Platform,{999.0 if bad_stop_lat else 13.0827},80.2707,0,PARENT1\n" if with_parent_station else f"1,Stop One,{999.0 if bad_stop_lat else 13.0827},80.2707,0,\n")
        + "2,Stop Two,13.0500,80.2500,0,\n"
        + ("PARENT1,Main Station,13.0828,80.2708,1,\n" if with_parent_station else "")
    )
    trip_route = "MISSING_ROUTE" if bad_trip_route_fk else "100"
    files: dict[str, str] = {
        "agency.txt": f"agency_id,agency_name,agency_url,agency_timezone\n{agency_id},{agency_name},https://example.org,Asia/Kolkata\n",
        "stops.txt": stops_csv,
        "routes.txt": (
            "route_id,agency_id,route_short_name,route_long_name,route_type\n"
            f"100,{agency_id},R100,Stop One - Stop Two,{route_type}\n"
        ),
        "calendar.txt": (
            "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
            "SVC1,1,1,1,1,1,1,1,20250101,20301231\n"
        ),
        "trips.txt": (
            "route_id,service_id,trip_id,direction_id,trip_headsign,shape_id\n"
            f"{trip_route},SVC1,T1,0,{headsign},{'SHP1' if with_shapes else ''}\n"
        ),
        "stop_times.txt": (
            "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
            "T1,08:00:00,08:00:00,1,1\n"
            "T1,08:15:00,08:15:00,2,2\n"
        ),
    }
    if with_calendar_dates:
        files["calendar_dates.txt"] = "date,service_id,exception_type\n20261225,SVC1,2\n"
    if with_shapes:
        files["shapes.txt"] = (
            "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n"
            "SHP1,13.0827,80.2707,1\n"
            "SHP1,13.0650,80.2600,2\n"
            "SHP1,13.0500,80.2500,3\n"
        )
    if with_fares:
        price = "-10" if bad_fare_price else "20"
        files["fare_attributes.txt"] = (
            "fare_id,price,currency_type,payment_method,transfers,transfer_duration\n"
            f"F1,{price},INR,1,0,3600\n"
        )
        files["fare_rules.txt"] = "fare_id,route_id\nF1,100\n"
    if with_frequencies:
        files["frequencies.txt"] = "trip_id,start_time,end_time,headway_secs,exact_times\nT1,08:00:00,10:00:00,600,0\n"

    with zipfile.ZipFile(path, "w") as zf:
        for name, content in files.items():
            zf.writestr(name, content)
    return path


class TestMultiOperatorIngestionHardened(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with psycopg.connect(ADMIN_DB_URL, autocommit=True) as conn:
            conn.execute(f"DROP DATABASE IF EXISTS {TEST_DB_NAME} WITH (FORCE)")
            conn.execute(f"CREATE DATABASE {TEST_DB_NAME}")

        with psycopg.connect(TEST_DB_URL) as conn:
            for mig in (
                "db/migrations/001_init_postgis_schema.sql",
                "db/migrations/002_tamil_nadu_multicity.sql",
                "db/migrations/003_tamil_nadu_city_coverage.sql",
                "db/migrations/004_canonical_coverage_and_integrity.sql",
            ):
                conn.execute((REPO_ROOT / mig).read_text(encoding="utf-8"))
            conn.execute(
                """
                INSERT INTO cities (
                    city_id, name, district_name, state_code, state_name,
                    center_lat, center_lon, bbox_min_lat, bbox_min_lon, bbox_max_lat, bbox_max_lon,
                    attribution_text, coverage_status, is_active
                ) VALUES (
                    'chennai', 'Chennai', 'Chennai', 'TN', 'Tamil Nadu',
                    13.0827, 80.2707, 12.5, 79.7, 13.6, 80.45,
                    'Test Attribution', 'schedule_data_available', TRUE
                )
                """
            )
            conn.execute(
                """
                INSERT INTO data_sources (source_id, city_id, name, source_type, source_url, license_name, attribution_required)
                VALUES
                    ('src-op-a', 'chennai', 'Operator A Feed', 'community_gtfs', 'https://example.org/a', 'MIT', 'Op A'),
                    ('src-op-b', 'chennai', 'Operator B Feed', 'community_gtfs', 'https://example.org/b', 'MIT', 'Op B')
                """
            )
            conn.commit()

    @classmethod
    def tearDownClass(cls) -> None:
        with psycopg.connect(ADMIN_DB_URL, autocommit=True) as conn:
            conn.execute(f"DROP DATABASE IF EXISTS {TEST_DB_NAME} WITH (FORCE)")

    def test_full_multi_operator_hardening_suite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            # Both feeds have colliding agency_id='1', route_id='100', stop_id='1','2', service_id='SVC1', trip_id='T1'
            zip_a = make_gtfs_zip(
                tmp_dir / "op_a.zip",
                agency_id="1",
                agency_name="Operator Alpha",
                route_type=3,
                with_calendar_dates=True,
            )
            zip_b = make_gtfs_zip(
                tmp_dir / "op_b.zip",
                agency_id="1",
                agency_name="Operator Beta",
                route_type=1,
                with_shapes=True,
                with_fares=True,
                with_frequencies=True,
                with_calendar_dates=True,
                with_parent_station=True,
                headsign="Airport",
            )
            zip_b_v2 = make_gtfs_zip(
                tmp_dir / "op_b_v2.zip",
                agency_id="1",
                agency_name="Operator Beta V2",
                route_type=1,
                with_shapes=True,
                with_fares=True,
                headsign="Wimco Nagar",
            )

            rep_a = validate_gtfs_archive(zip_a, "chennai")
            rep_b = validate_gtfs_archive(zip_b, "chennai")
            rep_b_v2 = validate_gtfs_archive(zip_b_v2, "chennai")
            self.assertTrue(rep_a["valid"])
            self.assertTrue(rep_b["valid"])
            self.assertTrue(rep_b_v2["valid"])

            # 1. Import Operator A
            res_a = load_into_postgres(TEST_DB_URL, zip_a, "chennai", "OP_A", "src-op-a", "a-1.0", rep_a, mode="operator-append", id_prefix="")
            self.assertEqual(res_a["status"], "loaded")

            # 2. Import Operator B with colliding agency_id='1' & colliding IDs via --id-prefix OP_B:
            res_b = load_into_postgres(TEST_DB_URL, zip_b, "chennai", "OP_B", "src-op-b", "b-1.0", rep_b, mode="operator-append", id_prefix="OP_B:")
            self.assertEqual(res_b["status"], "loaded")

            # Verify parent_station, shapes, route_patterns, calendars, calendar_dates, and fare_rules references
            with psycopg.connect(TEST_DB_URL) as conn:
                parent = conn.execute(
                    "SELECT parent_station FROM stops WHERE city_id='chennai' AND stop_id='OP_B:1'"
                ).fetchone()[0]
                self.assertEqual(parent, "OP_B:PARENT1")

                has_shape = conn.execute(
                    "SELECT has_shape_geometry FROM route_patterns WHERE city_id='chennai' AND route_id='OP_B:100'"
                ).fetchone()[0]
                self.assertTrue(has_shape)

                cal_cnt = conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai'").fetchone()[0]
                cd_cnt = conn.execute("SELECT COUNT(*)::int FROM calendar_dates WHERE city_id='chennai'").fetchone()[0]
                self.assertEqual(cal_cnt, 2)
                self.assertEqual(cd_cnt, 2)

                fr_row = conn.execute(
                    "SELECT fare_id, route_id FROM fare_rules WHERE city_id='chennai'"
                ).fetchone()
                self.assertEqual(fr_row, ("OP_B:F1", "OP_B:100"))

            # 3. Duplicate dataset detection (idempotent re-import & operator-append guard)
            dup_res = load_into_postgres(TEST_DB_URL, zip_b, "chennai", "OP_B", "src-op-b", "b-1.0", rep_b, mode="operator-replace", id_prefix="OP_B:")
            self.assertEqual(dup_res["status"], "skipped_idempotent")
            with self.assertRaises(RuntimeError):
                load_into_postgres(TEST_DB_URL, zip_b_v2, "chennai", "OP_B", "src-op-b", "b-2.0", rep_b_v2, mode="operator-append", id_prefix="OP_B:")

            # 4. Transaction failure during multiple stages (stops CHECK, trips FK, fare_attributes CHECK, dataset_imports FK)
            # Every failure during operator-replace must roll back completely and preserve OP_B v1 + OP_A!
            bad_stops = make_gtfs_zip(tmp_dir / "bad_stops.zip", "1", "Bad", bad_stop_lat=True)
            bad_trips = make_gtfs_zip(tmp_dir / "bad_trips.zip", "1", "Bad", bad_trip_route_fk=True)
            bad_fares = make_gtfs_zip(tmp_dir / "bad_fares.zip", "1", "Bad", with_fares=True, bad_fare_price=True)

            for bad_zip, src in [(bad_stops, "src-op-b"), (bad_trips, "src-op-b"), (bad_fares, "src-op-b"), (zip_b_v2, "unregistered-src")]:
                with self.assertRaises(Exception):
                    load_into_postgres(TEST_DB_URL, bad_zip, "chennai", "OP_B", src, "b-fail", rep_b_v2, mode="operator-replace", id_prefix="OP_B:")
                with psycopg.connect(TEST_DB_URL) as conn:
                    # OP_B v1 must remain intact!
                    name_b = conn.execute("SELECT agency_name FROM agencies WHERE city_id='chennai' AND agency_id='OP_B'").fetchone()[0]
                    self.assertEqual(name_b, "Operator Beta")
                    op_b_routes = conn.execute("SELECT COUNT(*)::int FROM routes WHERE city_id='chennai' AND agency_id='OP_B'").fetchone()[0]
                    self.assertEqual(op_b_routes, 1)

            # 5. Operator-scoped replacement succeeds and preserves OP_A
            res_b2 = load_into_postgres(TEST_DB_URL, zip_b_v2, "chennai", "OP_B", "src-op-b", "b-2.0", rep_b_v2, mode="operator-replace", id_prefix="OP_B:")
            self.assertEqual(res_b2["status"], "loaded")

            # 6. Rollback isolation removes OP_B only while preserving OP_A + its calendars/stops
            rb = rollback_operator_source(TEST_DB_URL, "chennai", "OP_B", "src-op-b")
            self.assertEqual(rb["deleted_routes"], 1)
            inspected = inspect_city_db(TEST_DB_URL, "chennai")
            self.assertEqual([a["agency_id"] for a in inspected["agencies"]], ["OP_A"])
            with psycopg.connect(TEST_DB_URL) as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai'").fetchone()[0], 1)
                self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM stops WHERE city_id='chennai'").fetchone()[0], 2)

    def test_production_chennai_mtc_records_untouched(self) -> None:
        with psycopg.connect(PROD_DB_URL) as conn:
            row = conn.execute(
                """
                SELECT
                  (SELECT COUNT(*)::int FROM routes WHERE city_id='chennai'),
                  (SELECT COUNT(*)::int FROM stops WHERE city_id='chennai'),
                  (SELECT COUNT(*)::int FROM trips WHERE city_id='chennai')
                """
            ).fetchone()
            self.assertEqual(row, (4611, 5580, 47047))


if __name__ == "__main__":
    unittest.main(verbosity=2)
