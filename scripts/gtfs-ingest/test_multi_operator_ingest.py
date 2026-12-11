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

from import_gtfs import (
    _archive_snapshot_atomic,
    _verify_snapshot_archive,
    inspect_city_db,
    load_into_postgres,
    rollback_operator_source,
)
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
    with_unused_calendars: bool = False,
    stop1_lon: float = 80.2707,
    headsign: str = "Central",
    bad_stop_lat: bool = False,
    bad_trip_route_fk: bool = False,
    bad_fare_price: bool = False,
) -> Path:
    stops_csv = (
        "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\n"
        + (
            f"1,Child Platform,{999.0 if bad_stop_lat else 13.0827},{stop1_lon},0,PARENT1\n"
            if with_parent_station
            else f"1,Stop One,{999.0 if bad_stop_lat else 13.0827},{stop1_lon},0,\n"
        )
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
            + (
                "SVC_UNUSED_1,1,1,1,1,1,0,1,20250101,20301231\n"
                "SVC_UNUSED_2,0,0,0,0,0,1,0,20250101,20301231\n"
                if with_unused_calendars
                else ""
            )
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
        files["calendar_dates.txt"] = (
            "date,service_id,exception_type\n20261225,SVC1,2\n"
            + ("20261226,SVC_UNUSED_1,1\n" if with_unused_calendars else "")
        )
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
                    ('src-op-b', 'chennai', 'Operator B Feed', 'community_gtfs', 'https://example.org/b', 'MIT', 'Op B'),
                    ('src-op-c', 'chennai', 'Operator C Feed', 'community_gtfs', 'https://example.org/c', 'MIT', 'Op C')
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

            # 7. Three-operator coexistence, unused calendars & calendar_dates cleanup,
            #    operator-replace re-import + idempotency, and calendar-delete rollback atomicity.
            zip_c = make_gtfs_zip(
                tmp_dir / "op_c.zip",
                agency_id="1",
                agency_name="Operator Gamma",
                route_type=2,
                with_calendar_dates=True,
                with_unused_calendars=True,
            )
            rep_c = validate_gtfs_archive(zip_c, "chennai")
            res_c = load_into_postgres(TEST_DB_URL, zip_c, "chennai", "OP_C", "src-op-c", "c-1.0", rep_c, mode="operator-append", id_prefix="OP_C:")
            self.assertEqual(res_c["status"], "loaded")

            # Also re-add OP_B with unused calendars using an overlapping-looking prefix ("OP_B:") while OP_C has "OP_C:"
            zip_b_unused = make_gtfs_zip(
                tmp_dir / "op_b_unused.zip",
                agency_id="1",
                agency_name="Operator Beta UnusedCal",
                route_type=2,
                with_calendar_dates=True,
                with_unused_calendars=True,
            )
            rep_b_u = validate_gtfs_archive(zip_b_unused, "chennai")
            load_into_postgres(TEST_DB_URL, zip_b_unused, "chennai", "OP_B", "src-op-b", "b-unused-1.0", rep_b_u, mode="operator-append", id_prefix="OP_B:")

            # Operator-replace OP_B with unused calendars must succeed without calendars_pkey collision!
            zip_b_unused_v2 = make_gtfs_zip(
                tmp_dir / "op_b_unused_v2.zip",
                agency_id="1",
                agency_name="Operator Beta UnusedCal V2",
                route_type=2,
                with_calendar_dates=True,
                with_unused_calendars=True,
                headsign="Tambaram",
            )
            rep_b_u2 = validate_gtfs_archive(zip_b_unused_v2, "chennai")
            res_b_u2 = load_into_postgres(TEST_DB_URL, zip_b_unused_v2, "chennai", "OP_B", "src-op-b", "b-unused-2.0", rep_b_u2, mode="operator-replace", id_prefix="OP_B:")
            self.assertEqual(res_b_u2["status"], "loaded")

            # Idempotent re-import after operator-replace must return skipped_idempotent
            idem_after_replace = load_into_postgres(TEST_DB_URL, zip_b_unused_v2, "chennai", "OP_B", "src-op-b", "b-unused-2.0", rep_b_u2, mode="operator-replace", id_prefix="OP_B:")
            self.assertEqual(idem_after_replace["status"], "skipped_idempotent")

            # Inject failure during calendar deletion using a temporary trigger on calendars in disposable DB
            with psycopg.connect(TEST_DB_URL) as conn:
                conn.execute(
                    """
                    CREATE OR REPLACE FUNCTION fail_op_b_cal_delete() RETURNS trigger AS $$
                    BEGIN
                        IF OLD.service_id LIKE 'OP_B:%' THEN
                            RAISE EXCEPTION 'Simulated calendar deletion failure';
                        END IF;
                        RETURN OLD;
                    END;
                    $$ LANGUAGE plpgsql;
                    CREATE TRIGGER trg_fail_op_b_cal_delete
                    BEFORE DELETE ON calendars
                    FOR EACH ROW EXECUTE FUNCTION fail_op_b_cal_delete();
                    """
                )
                conn.commit()
            try:
                with self.assertRaises(Exception):
                    rollback_operator_source(TEST_DB_URL, "chennai", "OP_B", "src-op-b")
                # Failed calendar deletion must roll back route/trip/stop/calendar_date deletions atomically!
                with psycopg.connect(TEST_DB_URL) as conn:
                    self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM routes WHERE city_id='chennai' AND agency_id='OP_B'").fetchone()[0], 1)
                    self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai' AND service_id LIKE 'OP_B:%'").fetchone()[0], 3)
            finally:
                with psycopg.connect(TEST_DB_URL) as conn:
                    conn.execute("DROP TRIGGER IF EXISTS trg_fail_op_b_cal_delete ON calendars")
                    conn.execute("DROP FUNCTION IF EXISTS fail_op_b_cal_delete()")
                    conn.commit()

            # Now rollback-source for OP_B must remove ALL 3 OP_B calendars (including unused) and both OP_B calendar_dates,
            # while preserving OP_A (1 cal, 1 cd) and OP_C (3 cals, 2 cds)!
            rb_unused = rollback_operator_source(TEST_DB_URL, "chennai", "OP_B", "src-op-b")
            self.assertEqual(rb_unused["deleted_calendars"], 3)
            self.assertEqual(rb_unused["deleted_calendar_dates"], 2)
            with psycopg.connect(TEST_DB_URL) as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai' AND service_id LIKE 'OP_B:%'").fetchone()[0], 0)
                self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai' AND service_id LIKE 'OP_C:%'").fetchone()[0], 3)
                self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM calendars WHERE city_id='chennai' AND service_id = 'SVC1'").fetchone()[0], 1)
                self.assertEqual(conn.execute("SELECT COUNT(*)::int FROM calendar_dates WHERE city_id='chennai'").fetchone()[0], 3)

            # Verify legacy dataset_imports row without operator_provenance still cleans up trip-referenced records safely
            with psycopg.connect(TEST_DB_URL) as conn:
                conn.execute(
                    """
                    UPDATE dataset_imports
                    SET validation_report_json = validation_report_json - 'operator_provenance'
                    WHERE city_id='chennai' AND source_id='src-op-c' AND status='loaded'
                    """
                )
                conn.commit()
            rb_legacy_c = rollback_operator_source(TEST_DB_URL, "chennai", "OP_C", "src-op-c")
            self.assertEqual(rb_legacy_c["deleted_routes"], 1)
            self.assertEqual(rb_legacy_c["deleted_calendars"], 1)  # SVC1 referenced by trip; unused ones untouched when provenance absent

    def test_configurable_geographic_validation_bounds(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            zip_rail = make_gtfs_zip(
                Path(tmp) / "rail_west.zip",
                agency_id="SR",
                agency_name="Southern Railway",
                route_type=2,
                stop1_lon=79.6696,  # Arakkonam longitude (west of 79.7000 bus bbox)
            )
            # Default Chennai bus bounds preserve 79.7000 and flag 79.6696
            bus_rep = validate_gtfs_archive(zip_rail, "chennai")
            self.assertFalse(bus_rep["valid"])
            self.assertEqual(bus_rep["effective_bounds"]["min_lon"], 79.7)
            self.assertEqual(bus_rep["errors"][0]["rule"], "STOPS_OUT_OF_CITY_BOUNDS")

            # Explicit suburban rail profile passes without modifying CITY_BOUNDS
            rail_rep = validate_gtfs_archive(zip_rail, "chennai", bounds_profile="chennai_suburban_rail")
            self.assertTrue(rail_rep["valid"])
            self.assertEqual(rail_rep["effective_bounds"]["min_lon"], 79.65)
            self.assertEqual(rail_rep["effective_bounds"]["source"], "profile:chennai_suburban_rail")

            # Invalid bounds are rejected cleanly
            with self.assertRaises(ValueError):
                validate_gtfs_archive(zip_rail, "chennai", bounds_override=(13.6, 79.65, 12.5, 80.45))

    def test_suspicious_service_id_handling(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            with psycopg.connect(TEST_DB_URL) as conn:
                conn.execute(
                    """
                    INSERT INTO data_sources (source_id, city_id, name, source_type, source_url, license_name, attribution_required)
                    VALUES ('src-op-sec', 'chennai', 'Security Feed', 'community_gtfs', 'https://example.org/sec', 'MIT', 'Sec')
                    ON CONFLICT (source_id) DO NOTHING
                    """
                )
                conn.commit()

            # 1. Suspicious unreferenced service IDs: validator warns, importer quarantines/skips cleanly
            zip_unref = tmp_dir / "sec_unref.zip"
            with zipfile.ZipFile(zip_unref, "w") as zf:
                zf.writestr("agency.txt", "agency_id,agency_name,agency_url,agency_timezone\nSEC,Sec Op,https://example.org,Asia/Kolkata\n")
                zf.writestr("stops.txt", "stop_id,stop_name,stop_lat,stop_lon\n1,Stop A,13.0827,80.2707\n2,Stop B,13.0500,80.2500\n")
                zf.writestr("routes.txt", "route_id,agency_id,route_short_name,route_long_name,route_type\n100,SEC,R100,A-B,3\n")
                zf.writestr(
                    "calendar.txt",
                    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                    "SVC1,1,1,1,1,1,1,1,20250101,20301231\n"
                    "test ,1,1,1,0,0,0,0,20250101,20301231\n"
                    "'/><script>alert(1)</script>,1,0,0,0,0,0,0,20250101,20301231\n",
                )
                zf.writestr("trips.txt", "route_id,service_id,trip_id,direction_id,trip_headsign\n100,SVC1,T1,0,B\n")
                zf.writestr("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,08:00:00,08:00:00,1,1\nT1,08:15:00,08:15:00,2,2\n")

            rep_unref = validate_gtfs_archive(zip_unref, "chennai")
            self.assertTrue(rep_unref["valid"])
            warn_map = {w["rule"]: w for w in rep_unref["warnings"]}
            self.assertIn("SUSPICIOUS_OR_UNSAFE_SERVICE_ID", warn_map)
            self.assertEqual(warn_map["SUSPICIOUS_OR_UNSAFE_SERVICE_ID"]["count"], 2)
            self.assertTrue(all(not item["referenced_by_trips"] for item in warn_map["SUSPICIOUS_OR_UNSAFE_SERVICE_ID"]["items"]))

            res_unref = load_into_postgres(TEST_DB_URL, zip_unref, "chennai", "OP_SEC", "src-op-sec", "sec-1.0", rep_unref, mode="operator-append", id_prefix="OP_SEC:")
            self.assertEqual(res_unref["status"], "loaded")
            self.assertEqual(set(res_unref["skipped_unsafe_service_ids"]), {"test", "'/><script>alert(1)</script>"})
            with psycopg.connect(TEST_DB_URL) as conn:
                sec_cals = [
                    r[0]
                    for r in conn.execute("SELECT service_id FROM calendars WHERE city_id='chennai' AND service_id LIKE 'OP_SEC:%'").fetchall()
                ]
                self.assertEqual(sec_cals, ["OP_SEC:SVC1"])

            # 2. Suspicious referenced service ID: validator flags referenced_by_trips=True, importer halts safely
            zip_ref = tmp_dir / "sec_ref.zip"
            with zipfile.ZipFile(zip_ref, "w") as zf:
                zf.writestr("agency.txt", "agency_id,agency_name,agency_url,agency_timezone\nSEC,Sec Op,https://example.org,Asia/Kolkata\n")
                zf.writestr("stops.txt", "stop_id,stop_name,stop_lat,stop_lon\n1,Stop A,13.0827,80.2707\n2,Stop B,13.0500,80.2500\n")
                zf.writestr("routes.txt", "route_id,agency_id,route_short_name,route_long_name,route_type\n100,SEC,R100,A-B,3\n")
                zf.writestr(
                    "calendar.txt",
                    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                    "'/><script>alert(1)</script>,1,0,0,0,0,0,0,20250101,20301231\n",
                )
                zf.writestr("trips.txt", "route_id,service_id,trip_id,direction_id,trip_headsign\n100,'/><script>alert(1)</script>,T1,0,B\n")
                zf.writestr("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,08:00:00,08:00:00,1,1\nT1,08:15:00,08:15:00,2,2\n")

            rep_ref = validate_gtfs_archive(zip_ref, "chennai")
            ref_warn = next(w for w in rep_ref["warnings"] if w["rule"] == "SUSPICIOUS_OR_UNSAFE_SERVICE_ID")
            self.assertTrue(ref_warn["items"][0]["referenced_by_trips"])
            with self.assertRaises(ValueError):
                load_into_postgres(TEST_DB_URL, zip_ref, "chennai", "OP_SEC", "src-op-sec", "sec-2.0", rep_ref, mode="operator-replace", id_prefix="OP_SEC:")

            # Cleanup synthetic operator from disposable DB
            rollback_operator_source(TEST_DB_URL, "chennai", "OP_SEC", "src-op-sec")

    def test_phase3s_versioning_rollback_concurrency_and_validation(self) -> None:
        """Phase 3S: Verify failed-import audit, genuine snapshot rollback, concurrency lock, and validator edge cases."""
        from concurrent.futures import ThreadPoolExecutor

        tmp_dir = Path(tempfile.mkdtemp(prefix="ztransit_3s_"))
        snap_dir = tmp_dir / "snapshots"
        db_3s_name = "ztransit_phase3s_test"
        db_3s_url = PROD_DB_URL.rsplit("/", 1)[0] + f"/{db_3s_name}"
        try:
            with psycopg.connect(ADMIN_DB_URL, autocommit=True) as conn:
                conn.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = %s AND pid <> pg_backend_pid()",
                    (db_3s_name,),
                )
                conn.execute(f"DROP DATABASE IF EXISTS {db_3s_name}")
                conn.execute(f"CREATE DATABASE {db_3s_name}")

            with psycopg.connect(db_3s_url) as conn:
                for mig in sorted((REPO_ROOT / "db" / "migrations").glob("*.sql")):
                    conn.execute(mig.read_text(encoding="utf-8"))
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
                    ) ON CONFLICT (city_id) DO NOTHING
                    """
                )
                conn.execute(
                    """
                    INSERT INTO data_sources (source_id, city_id, name, source_type, source_url, license_name, attribution_required, is_official)
                    VALUES ('src-op-3s', 'chennai', 'Phase 3S Op', 'community_gtfs', 'https://example.org/3s', 'MIT', '3S Test', false)
                    ON CONFLICT (source_id) DO NOTHING
                    """
                )
                conn.commit()

            # 1. Load v1 with snapshot archival
            zip_v1 = make_gtfs_zip(tmp_dir / "v1.zip", "OP3S", "Op 3S", headsign="V1 Headsign")
            rep_v1 = validate_gtfs_archive(zip_v1, "chennai")
            self.assertTrue(rep_v1["valid"])
            res_v1 = load_into_postgres(
                db_3s_url, zip_v1, "chennai", "OP3S", "src-op-3s", "v1.0", rep_v1,
                mode="operator-append", id_prefix="OP3S:", snapshot_dir=snap_dir,
            )
            self.assertEqual(res_v1["status"], "loaded")

            # 2. Replace with v2 (headsign="V2 Headsign")
            zip_v2 = make_gtfs_zip(tmp_dir / "v2.zip", "OP3S", "Op 3S", headsign="V2 Headsign")
            rep_v2 = validate_gtfs_archive(zip_v2, "chennai")
            res_v2 = load_into_postgres(
                db_3s_url, zip_v2, "chennai", "OP3S", "src-op-3s", "v2.0", rep_v2,
                mode="operator-replace", id_prefix="OP3S:", snapshot_dir=snap_dir,
            )
            self.assertEqual(res_v2["status"], "loaded")

            with psycopg.connect(db_3s_url) as conn:
                headsign = conn.execute(
                    "SELECT trip_headsign FROM trips WHERE city_id = 'chennai' AND trip_id = 'OP3S:T1'"
                ).fetchone()[0]
                self.assertEqual(headsign, "V2 Headsign")

            # 3. Attempt empty/invalid feed replacement -> must fail, record 'failed', and preserve v2!
            empty_zip = tmp_dir / "empty.zip"
            with zipfile.ZipFile(empty_zip, "w") as zf:
                zf.writestr("agency.txt", "agency_id,agency_name,agency_url,agency_timezone\nOP3S,Op 3S,https://example.org,Asia/Kolkata\n")
                zf.writestr("stops.txt", "stop_id,stop_name,stop_lat,stop_lon\n")
                zf.writestr("routes.txt", "route_id,agency_id,route_short_name,route_long_name,route_type\n")
                zf.writestr("trips.txt", "route_id,service_id,trip_id,direction_id,trip_headsign\n")
                zf.writestr("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n")
            rep_empty = validate_gtfs_archive(empty_zip, "chennai")
            with self.assertRaises(ValueError):
                load_into_postgres(
                    db_3s_url, empty_zip, "chennai", "OP3S", "src-op-3s", "v3-empty", rep_empty,
                    mode="operator-replace", id_prefix="OP3S:", snapshot_dir=snap_dir,
                )
            with psycopg.connect(db_3s_url) as conn:
                headsign_after_fail = conn.execute(
                    "SELECT trip_headsign FROM trips WHERE city_id = 'chennai' AND trip_id = 'OP3S:T1'"
                ).fetchone()[0]
                self.assertEqual(headsign_after_fail, "V2 Headsign")
                failed_cnt = conn.execute(
                    "SELECT COUNT(*)::int FROM dataset_imports WHERE city_id = 'chennai' AND source_id = 'src-op-3s' AND status = 'failed'"
                ).fetchone()[0]
                self.assertGreaterEqual(failed_cnt, 1)

            # 4. Rollback v2 -> must genuinely restore v1 GTFS records & reactivate v1!
            rb_res = rollback_operator_source(db_3s_url, "chennai", "OP3S", "src-op-3s", restore_previous=True)
            self.assertTrue(rb_res["restored_previous"])
            self.assertEqual(rb_res["restored_version"], "v1.0")
            with psycopg.connect(db_3s_url) as conn:
                restored_hs = conn.execute(
                    "SELECT trip_headsign FROM trips WHERE city_id = 'chennai' AND trip_id = 'OP3S:T1'"
                ).fetchone()[0]
                self.assertEqual(restored_hs, "V1 Headsign")
                statuses = conn.execute(
                    "SELECT dataset_version, status FROM dataset_imports WHERE city_id = 'chennai' AND source_id = 'src-op-3s' ORDER BY import_id"
                ).fetchall()
                status_map = {ver: st for ver, st in statuses}
                self.assertEqual(status_map["v1.0"], "loaded")
                self.assertEqual(status_map["v2.0"], "rolled_back")

            # 5. Concurrent operator-replace imports for same source -> serialized via advisory lock, exactly 1 active!
            zip_c1 = make_gtfs_zip(tmp_dir / "c1.zip", "OP3S", "Op 3S", headsign="C1")
            zip_c2 = make_gtfs_zip(tmp_dir / "c2.zip", "OP3S", "Op 3S", headsign="C2")
            rep_c1 = validate_gtfs_archive(zip_c1, "chennai")
            rep_c2 = validate_gtfs_archive(zip_c2, "chennai")
            with ThreadPoolExecutor(max_workers=2) as pool:
                f1 = pool.submit(
                    load_into_postgres, db_3s_url, zip_c1, "chennai", "OP3S", "src-op-3s",
                    "v-conc-1", rep_c1, "operator-replace", "OP3S:", snap_dir,
                )
                f2 = pool.submit(
                    load_into_postgres, db_3s_url, zip_c2, "chennai", "OP3S", "src-op-3s",
                    "v-conc-2", rep_c2, "operator-replace", "OP3S:", snap_dir,
                )
                self.assertEqual(f1.result()["status"], "loaded")
                self.assertEqual(f2.result()["status"], "loaded")

            with psycopg.connect(db_3s_url) as conn:
                active_cnt = conn.execute(
                    "SELECT COUNT(*)::int FROM dataset_imports WHERE city_id = 'chennai' AND source_id = 'src-op-3s' AND status = 'loaded'"
                ).fetchone()[0]
                self.assertEqual(active_cnt, 1)

            # 6. Idempotent rollback without restore
            rb_clear = rollback_operator_source(db_3s_url, "chennai", "OP3S", "src-op-3s", restore_previous=False)
            self.assertEqual(rb_clear["status"], "rolled_back")
            rb_again = rollback_operator_source(db_3s_url, "chennai", "OP3S", "src-op-3s", restore_previous=False)
            self.assertEqual(rb_again["status"], "no_active_dataset")

            # 7. Validator edge cases: duplicate calendar service_id & unexpected route_type & >24:00 times
            zip_val = tmp_dir / "val_edge.zip"
            with zipfile.ZipFile(zip_val, "w") as zf:
                zf.writestr("agency.txt", "agency_id,agency_name,agency_url,agency_timezone\nOPV,Op Val,https://example.org,Asia/Kolkata\n")
                zf.writestr("stops.txt", "stop_id,stop_name,stop_lat,stop_lon\n1,A,13.0827,80.2707\n2,B,13.0500,80.2500\n")
                zf.writestr("routes.txt", "route_id,agency_id,route_short_name,route_long_name,route_type\n100,OPV,R1,A-B,999\n")
                zf.writestr(
                    "calendar.txt",
                    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                    "WKD,1,1,1,1,1,0,0,20250101,20301231\n"
                    "WKD,1,1,1,1,1,0,0,20250101,20301231\n",
                )
                zf.writestr("trips.txt", "route_id,service_id,trip_id,direction_id,trip_headsign\n100,WKD,T1,0,B\n")
                zf.writestr("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,23:55:00,23:55:00,1,1\nT1,24:30:00,24:30:00,2,2\n")
            rep_edge = validate_gtfs_archive(zip_val, "chennai")
            self.assertFalse(rep_edge["valid"])
            err_rules = {e["rule"] for e in rep_edge["errors"]}
            warn_rules = {w["rule"] for w in rep_edge["warnings"]}
            self.assertIn("DUPLICATE_CALENDAR_SERVICE_ID", err_rules)
            self.assertIn("UNEXPECTED_ROUTE_TYPE", warn_rules)

            # 8. Phase 3T: Snapshot corruption & atomic replacement verification
            snap_file = snap_dir / "chennai" / "src-op-3s" / f"{rep_v1['sha256']}.zip"
            self.assertTrue(_verify_snapshot_archive(snap_file, rep_v1["sha256"]))
            # Corrupt the snapshot on disk and verify _verify_snapshot_archive rejects it
            snap_file.write_bytes(b"corrupted-zip-bytes")
            self.assertFalse(_verify_snapshot_archive(snap_file, rep_v1["sha256"]))
            # Atomic re-archival heals the corrupted snapshot without leaving .tmp files
            healed = _archive_snapshot_atomic(zip_v1, snap_file.parent, rep_v1["sha256"])
            self.assertTrue(_verify_snapshot_archive(healed, rep_v1["sha256"]))
            tmp_leftovers = list(snap_file.parent.glob(".tmp-*"))
            self.assertEqual(tmp_leftovers, [])
        finally:
            with psycopg.connect(ADMIN_DB_URL, autocommit=True) as conn:
                conn.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = %s AND pid <> pg_backend_pid()",
                    (db_3s_name,),
                )
                conn.execute(f"DROP DATABASE IF EXISTS {db_3s_name}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
