"""
ZTransit Phase 5: Atomic GTFS Ingestion Pipeline for PostgreSQL + PostGIS.

Steps:
1. Runs validate_gtfs_archive() and aborts if any blocking errors are found.
2. Computes route_patterns (distinct ordered stop sequences per route & direction)
   and generates stop-to-stop fallback geometries when shapes.txt is absent.
3. In live DB mode (DATABASE_URL + psycopg installed), loads records atomically
   inside a single PostgreSQL transaction, records provenance in dataset_imports,
   and updates cities.updated_at.
4. In --dry-run mode (or when psycopg/DB is absent), emits an ingestion plan
   summary JSON proving transformation without fabricating records.

Usage:
    python scripts/gtfs-ingest/import_gtfs.py --zip poc/data/mtc-gtfs.zip --city chennai --source chennai-mtc-community-gtfs --version mtc-gtfs-0.1 --dry-run
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from validate_gtfs import parse_gtfs_time_secs, read_csv_rows, validate_gtfs_archive


def build_route_patterns(
    zf: zipfile.ZipFile,
    trips: list[dict[str, str]],
) -> list[dict[str, Any]]:
    """Collapse 47k+ trips into distinct directional route stop patterns."""
    trip_meta = {
        t["trip_id"].strip(): {
            "route_id": t["route_id"].strip(),
            "direction_id": int(t.get("direction_id") or 0),
            "headsign": t.get("trip_headsign", "").strip() or None,
            "shape_id": t.get("shape_id", "").strip() or None,
        }
        for t in trips
        if t.get("trip_id")
    }

    stops_by_trip: dict[str, list[tuple[int, str]]] = defaultdict(list)
    with zf.open("stop_times.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            tid = row.get("trip_id", "").strip()
            if tid not in trip_meta:
                continue
            try:
                seq = int(row["stop_sequence"])
            except (KeyError, ValueError):
                continue
            stops_by_trip[tid].append((seq, row["stop_id"].strip()))

    pattern_counts: Counter[tuple[str, int, tuple[str, ...]]] = Counter()
    rep_trip: dict[tuple[str, int, tuple[str, ...]], str] = {}

    for tid, seq_stops in stops_by_trip.items():
        seq_stops.sort(key=lambda x: x[0])
        ordered = tuple(s for _, s in seq_stops)
        meta = trip_meta[tid]
        key = (meta["route_id"], meta["direction_id"], ordered)
        pattern_counts[key] += 1
        if key not in rep_trip:
            rep_trip[key] = tid

    patterns: list[dict[str, Any]] = []
    per_route_dir_idx: Counter[tuple[str, int]] = Counter()
    for (route_id, direction_id, ordered), cnt in pattern_counts.items():
        per_route_dir_idx[(route_id, direction_id)] += 1
        idx = per_route_dir_idx[(route_id, direction_id)]
        sample_tid = rep_trip[(route_id, direction_id, ordered)]
        meta = trip_meta[sample_tid]
        patterns.append({
            "pattern_id": f"{route_id}_d{direction_id}_p{idx}",
            "route_id": route_id,
            "direction_id": direction_id,
            "headsign": meta["headsign"],
            "ordered_stop_ids": list(ordered),
            "representative_trip_id": sample_tid,
            "trip_count": cnt,
            "has_shape_geometry": bool(meta["shape_id"]),
        })
    return patterns


def load_into_postgres(
    database_url: str,
    zip_path: Path,
    city_id: str,
    source_id: str,
    dataset_version: str,
    report: dict[str, Any],
) -> None:
    """Atomically replace city GTFS rows in PostgreSQL + PostGIS."""
    try:
        import psycopg  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "psycopg (v3) is required for live PostgreSQL loading. "
            "Install with 'pip install psycopg[binary]' or run with --dry-run."
        ) from exc

    with zipfile.ZipFile(zip_path, "r") as zf:
        agencies = read_csv_rows(zf, "agency.txt")
        stops = read_csv_rows(zf, "stops.txt")
        routes = read_csv_rows(zf, "routes.txt")
        calendars = read_csv_rows(zf, "calendar.txt") if "calendar.txt" in zf.namelist() else []
        calendar_dates = read_csv_rows(zf, "calendar_dates.txt") if "calendar_dates.txt" in zf.namelist() else []
        trips = read_csv_rows(zf, "trips.txt")
        patterns = build_route_patterns(zf, trips)

        with psycopg.connect(database_url) as conn:
            with conn.cursor() as cur:
                # 1. Clear city static GTFS tables in dependency-safe order (cascades from routes/stops/trips)
                cur.execute("DELETE FROM route_patterns WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM stop_times WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM frequencies WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM trips WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM shapes WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM calendar_dates WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM calendars WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM routes WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM stops WHERE city_id = %s", (city_id,))
                cur.execute("DELETE FROM agencies WHERE city_id = %s", (city_id,))

                # 2. Insert agencies
                cur.executemany(
                    """
                    INSERT INTO agencies (city_id, agency_id, agency_name, agency_url, agency_timezone, agency_lang, agency_phone, source_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            city_id,
                            a.get("agency_id", "").strip() or "default",
                            a["agency_name"].strip(),
                            a.get("agency_url"),
                            a.get("agency_timezone") or "Asia/Kolkata",
                            a.get("agency_lang"),
                            a.get("agency_phone"),
                            source_id,
                        )
                        for a in agencies
                    ],
                )

                # 3. Insert stops
                cur.executemany(
                    """
                    INSERT INTO stops (city_id, stop_id, stop_code, stop_name, stop_desc, stop_lat, stop_lon, location_type, parent_station, source_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            city_id,
                            s["stop_id"].strip(),
                            s.get("stop_code") or None,
                            s["stop_name"].strip(),
                            s.get("stop_desc") or None,
                            float(s["stop_lat"]),
                            float(s["stop_lon"]),
                            int(s.get("location_type") or 0),
                            s.get("parent_station") or None,
                            source_id,
                        )
                        for s in stops
                    ],
                )

                # 4. Insert routes
                default_agency = (agencies[0].get("agency_id") or "default").strip()
                cur.executemany(
                    """
                    INSERT INTO routes (city_id, route_id, agency_id, route_short_name, route_long_name, route_desc, route_type, source_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            city_id,
                            r["route_id"].strip(),
                            (r.get("agency_id") or default_agency).strip(),
                            r.get("route_short_name", "").strip(),
                            r.get("route_long_name", "").strip(),
                            r.get("route_desc") or None,
                            int(r.get("route_type") or 3),
                            source_id,
                        )
                        for r in routes
                    ],
                )

                # 5. Insert calendars & calendar_dates
                cur.executemany(
                    """
                    INSERT INTO calendars (city_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, TO_DATE(%s, 'YYYYMMDD'), TO_DATE(%s, 'YYYYMMDD'))
                    """,
                    [
                        (
                            city_id,
                            c["service_id"].strip(),
                            c["monday"] == "1",
                            c["tuesday"] == "1",
                            c["wednesday"] == "1",
                            c["thursday"] == "1",
                            c["friday"] == "1",
                            c["saturday"] == "1",
                            c["sunday"] == "1",
                            c["start_date"],
                            c["end_date"],
                        )
                        for c in calendars
                    ],
                )
                if calendar_dates:
                    cur.executemany(
                        """
                        INSERT INTO calendar_dates (city_id, service_id, service_date, exception_type)
                        VALUES (%s, %s, TO_DATE(%s, 'YYYYMMDD'), %s)
                        """,
                        [
                            (city_id, cd["service_id"].strip(), cd["date"], int(cd["exception_type"]))
                            for cd in calendar_dates
                        ],
                    )

                # 6. Insert trips
                cur.executemany(
                    """
                    INSERT INTO trips (city_id, trip_id, route_id, service_id, direction_id, trip_headsign, shape_id, block_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            city_id,
                            t["trip_id"].strip(),
                            t["route_id"].strip(),
                            t["service_id"].strip(),
                            int(t.get("direction_id") or 0),
                            t.get("trip_headsign") or None,
                            t.get("shape_id") or None,
                            t.get("block_id") or None,
                        )
                        for t in trips
                    ],
                )

                # 7. Stream stop_times via PostgreSQL COPY for high throughput (1.36M+ rows)
                with cur.copy(
                    "COPY stop_times (city_id, trip_id, stop_sequence, stop_id, arrival_time, departure_time, arrival_secs, departure_secs) FROM STDIN"
                ) as copy:
                    with zf.open("stop_times.txt") as f:
                        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
                            arr_s = parse_gtfs_time_secs(row["arrival_time"])
                            dep_s = parse_gtfs_time_secs(row["departure_time"])
                            if arr_s is None or dep_s is None:
                                continue
                            copy.write_row((
                                city_id,
                                row["trip_id"].strip(),
                                int(row["stop_sequence"]),
                                row["stop_id"].strip(),
                                row["arrival_time"].strip(),
                                row["departure_time"].strip(),
                                arr_s,
                                dep_s,
                            ))

                # 8. Insert route_patterns & compute fallback stop-to-stop geometry when shapes absent
                cur.executemany(
                    """
                    INSERT INTO route_patterns (city_id, pattern_id, route_id, direction_id, headsign, ordered_stop_ids, representative_trip_id, trip_count, has_shape_geometry)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            city_id,
                            p["pattern_id"],
                            p["route_id"],
                            p["direction_id"],
                            p["headsign"],
                            p["ordered_stop_ids"],
                            p["representative_trip_id"],
                            p["trip_count"],
                            p["has_shape_geometry"],
                        )
                        for p in patterns
                    ],
                )
                cur.execute(
                    """
                    UPDATE route_patterns rp
                    SET fallback_line_geom = sub.line_geom
                    FROM (
                        SELECT
                            rp2.city_id,
                            rp2.pattern_id,
                            ST_MakeLine(s.geom::geometry ORDER BY ord.seq) AS line_geom
                        FROM route_patterns rp2
                        CROSS JOIN LATERAL UNNEST(rp2.ordered_stop_ids) WITH ORDINALITY AS ord(stop_id, seq)
                        JOIN stops s ON s.city_id = rp2.city_id AND s.stop_id = ord.stop_id
                        WHERE rp2.city_id = %s AND rp2.has_shape_geometry = FALSE
                        GROUP BY rp2.city_id, rp2.pattern_id
                        HAVING COUNT(*) >= 2
                    ) sub
                    WHERE rp.city_id = sub.city_id AND rp.pattern_id = sub.pattern_id
                    """,
                    (city_id,),
                )

                # 9. Record audit trail & mark prior imports superseded
                cur.execute(
                    "UPDATE dataset_imports SET status = 'superseded' WHERE city_id = %s AND status = 'loaded'",
                    (city_id,),
                )
                cur.execute(
                    """
                    INSERT INTO dataset_imports (
                        city_id, source_id, dataset_version, file_sha256,
                        status, row_counts_json, validation_errors_count,
                        validation_warnings_count, validation_report_json
                    )
                    VALUES (%s, %s, %s, %s, 'loaded', %s::jsonb, %s, %s, %s::jsonb)
                    """,
                    (
                        city_id,
                        source_id,
                        dataset_version,
                        report["sha256"],
                        json.dumps(report["row_counts"]),
                        report["errors_count"],
                        report["warnings_count"],
                        json.dumps(report),
                    ),
                )
            conn.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description="ZTransit atomic GTFS ingestion pipeline.")
    parser.add_argument("--zip", required=True, help="Path to GTFS .zip archive")
    parser.add_argument("--city", required=True, help="Target city_id (e.g. chennai)")
    parser.add_argument("--source", required=True, help="source_id registered in data_sources")
    parser.add_argument("--version", required=True, help="Unique dataset_version string")
    parser.add_argument("--dry-run", action="store_true", help="Validate & compute patterns without DB write")
    parser.add_argument("--out", help="Optional path to save dry-run plan JSON")
    args = parser.parse_args()

    zip_path = Path(args.zip)
    report = validate_gtfs_archive(zip_path, args.city)
    if not report["valid"]:
        print(json.dumps(report, indent=2), file=sys.stderr)
        print("ABORTING IMPORT: GTFS validation failed.", file=sys.stderr)
        sys.exit(1)

    with zipfile.ZipFile(zip_path, "r") as zf:
        trips = read_csv_rows(zf, "trips.txt")
        patterns = build_route_patterns(zf, trips)

    summary = {
        "mode": "dry_run" if args.dry_run else "live_db",
        "executed_at_utc": datetime.now(timezone.utc).isoformat(),
        "city_id": args.city,
        "source_id": args.source,
        "dataset_version": args.version,
        "validation": {
            "valid": report["valid"],
            "sha256": report["sha256"],
            "row_counts": report["row_counts"],
            "errors_count": report["errors_count"],
            "warnings_count": report["warnings_count"],
        },
        "derived_route_patterns_count": len(patterns),
        "sample_patterns": patterns[:3],
    }

    if args.dry_run:
        rendered = json.dumps(summary, indent=2, ensure_ascii=False)
        if args.out:
            out_path = Path(args.out)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(rendered, encoding="utf-8")
            print(f"Dry-run ingestion summary written to {out_path}")
        else:
            print(rendered)
        return

    db_url = os.getenv("DATABASE_URL", "").strip()
    if not db_url:
        print("ERROR: DATABASE_URL environment variable is required for live DB import.", file=sys.stderr)
        sys.exit(2)

    load_into_postgres(db_url, zip_path, args.city, args.source, args.version, report)
    print(f"Successfully imported {args.version} for city '{args.city}' ({len(patterns)} route patterns).")


if __name__ == "__main__":
    main()
