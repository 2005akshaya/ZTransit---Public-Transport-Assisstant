"""
ZTransit Phase 5: GTFS Static Feed Validator & Duplicate Detector.

Validates any GTFS .zip archive against required/optional file rules,
coordinate bounding boxes, referential integrity, monotonic stop times,
calendar coverage, and duplicate stop/route detection.

Usage:
    python scripts/gtfs-ingest/validate_gtfs.py --zip poc/data/mtc-gtfs.zip --city chennai
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import sys
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

CITY_BOUNDS: dict[str, tuple[float, float, float, float]] = {
    # Strictly Tamil Nadu (min_lat, min_lon, max_lat, max_lon)
    "chennai": (12.5000, 79.7000, 13.6000, 80.4500),
    "coimbatore": (10.8500, 76.8000, 11.1800, 77.1200),
    "madurai": (9.8000, 77.9800, 10.0500, 78.2500),
    "tiruchirappalli": (10.6800, 78.5800, 10.9200, 78.8300),
    "salem": (11.5500, 78.0200, 11.7800, 78.2800),
    "tirunelveli": (8.6000, 77.6400, 8.8300, 77.8800),
    "erode": (11.2400, 77.6000, 11.4500, 77.8300),
    "vellore": (12.8200, 79.0200, 13.0200, 79.2500),
    "thoothukudi": (8.6800, 78.0400, 8.8800, 78.2200),
    "thanjavur": (10.6900, 79.0300, 10.8800, 79.2400),
    "tiruppur": (11.0200, 77.2500, 11.2000, 77.4500),
    "dindigul": (10.2800, 77.8800, 10.4500, 78.0600),
    "tamilnadu": (8.0000, 76.2000, 13.6500, 80.4500),
}

# Explicit opt-in validation profiles for regional/suburban feeds without altering
# default city bus boundaries in CITY_BOUNDS.
VALIDATION_BOUNDS_PROFILES: dict[str, tuple[float, float, float, float]] = {
    "chennai_suburban_rail": (12.5000, 79.6500, 13.6000, 80.4500),
}

GTFS_TIME_RE = re.compile(r"^(\d{1,3}):([0-5]\d):([0-5]\d)$")
UNSAFE_SERVICE_ID_CHARS_RE = re.compile(r"[<>\"'\x00-\x1f]")
TEST_PLACEHOLDER_SERVICE_IDS = frozenset({"test", "dummy", "placeholder"})


def classify_suspicious_service_id(service_id: str) -> str | None:
    """
    Documented rule for flagging suspicious or unsafe GTFS service_id values:
    - 'html_or_quote_chars': contains <, >, ', \", or ASCII control chars
    - 'known_test_placeholder': exact case-insensitive match for test/dummy/placeholder
    """
    cleaned = service_id.strip()
    if UNSAFE_SERVICE_ID_CHARS_RE.search(cleaned):
        return "html_or_quote_chars"
    if cleaned.lower() in TEST_PLACEHOLDER_SERVICE_IDS:
        return "known_test_placeholder"
    return None

REQUIRED_FILES = ("agency.txt", "routes.txt", "stops.txt", "trips.txt", "stop_times.txt")
OPTIONAL_FILES = ("calendar.txt", "calendar_dates.txt", "shapes.txt", "frequencies.txt", "feed_info.txt")


def parse_gtfs_time_secs(value: str) -> int | None:
    """Convert GTFS HH:MM:SS (supporting >= 24:00:00) into integer seconds."""
    m = GTFS_TIME_RE.match(value.strip())
    if not m:
        return None
    h, mins, secs = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return h * 3600 + mins * 60 + secs


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def read_csv_rows(zf: zipfile.ZipFile, filename: str) -> list[dict[str, str]]:
    with zf.open(filename) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))


def parse_bounds_arg(raw: str) -> tuple[float, float, float, float]:
    """Parse and validate a 'min_lat,min_lon,max_lat,max_lon' string."""
    parts = [p.strip() for p in raw.split(",")]
    if len(parts) != 4:
        raise ValueError(f"Expected 4 comma-separated floats for bounds, got: {raw!r}")
    vals = tuple(float(p) for p in parts)
    validate_bounds_tuple(vals)  # type: ignore[arg-type]
    return vals  # type: ignore[return-value]


def validate_bounds_tuple(bounds: tuple[float, float, float, float]) -> None:
    """Ensure geographic bounding box coordinates are finite and ordered."""
    if len(bounds) != 4:
        raise ValueError("Bounds must have 4 coordinates: (min_lat, min_lon, max_lat, max_lon)")
    min_lat, min_lon, max_lat, max_lon = bounds
    for v in bounds:
        if not math.isfinite(v):
            raise ValueError(f"Non-finite bound coordinate: {v}")
    if not (-90.0 <= min_lat < max_lat <= 90.0):
        raise ValueError(f"Invalid latitude bounds: min_lat={min_lat}, max_lat={max_lat}")
    if not (-180.0 <= min_lon < max_lon <= 180.0):
        raise ValueError(f"Invalid longitude bounds: min_lon={min_lon}, max_lon={max_lon}")


def resolve_validation_bounds(
    city_id: str,
    bounds_override: tuple[float, float, float, float] | None = None,
    bounds_profile: str | None = None,
) -> tuple[tuple[float, float, float, float] | None, str]:
    """Resolve effective validation bounds without mutating CITY_BOUNDS."""
    if bounds_override is not None and bounds_profile is not None:
        raise ValueError("Specify at most one of bounds_override or bounds_profile.")
    if bounds_override is not None:
        validate_bounds_tuple(bounds_override)
        return bounds_override, "custom_override"
    if bounds_profile is not None:
        if bounds_profile not in VALIDATION_BOUNDS_PROFILES:
            raise ValueError(
                f"Unknown bounds profile {bounds_profile!r}. "
                f"Available: {', '.join(sorted(VALIDATION_BOUNDS_PROFILES))}"
            )
        prof = VALIDATION_BOUNDS_PROFILES[bounds_profile]
        validate_bounds_tuple(prof)
        return prof, f"profile:{bounds_profile}"
    return CITY_BOUNDS.get(city_id), f"city_default:{city_id}"


def validate_gtfs_archive(
    zip_path: Path,
    city_id: str,
    bounds_override: tuple[float, float, float, float] | None = None,
    bounds_profile: str | None = None,
) -> dict[str, Any]:
    """Run comprehensive GTFS structural, spatial, temporal, and duplicate checks."""
    if not zip_path.exists():
        raise FileNotFoundError(f"GTFS archive not found: {zip_path}")

    bounds, bounds_source = resolve_validation_bounds(
        city_id, bounds_override=bounds_override, bounds_profile=bounds_profile
    )
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    with zipfile.ZipFile(zip_path, "r") as zf:
        present_files = set(zf.namelist())
        missing_required = [f for f in REQUIRED_FILES if f not in present_files]
        if missing_required:
            errors.append({"rule": "REQUIRED_FILES", "missing": missing_required})

        has_calendar = "calendar.txt" in present_files
        has_calendar_dates = "calendar_dates.txt" in present_files
        if not has_calendar and not has_calendar_dates:
            errors.append({"rule": "CALENDAR_REQUIRED", "message": "Neither calendar.txt nor calendar_dates.txt present."})

        optional_present = {f: (f in present_files) for f in OPTIONAL_FILES}
        for opt in ("shapes.txt", "calendar_dates.txt", "frequencies.txt"):
            if not optional_present[opt]:
                warnings.append({
                    "rule": "OPTIONAL_FILE_ABSENT",
                    "file": opt,
                    "fallback": (
                        "Stop-to-stop LineString fallback" if opt == "shapes.txt"
                        else "Handled gracefully as empty/not applicable"
                    ),
                })

        if missing_required:
            return {
                "valid": False,
                "city_id": city_id,
                "zip_path": str(zip_path),
                "sha256": sha256_file(zip_path),
                "errors": errors,
                "warnings": warnings,
            }

        agencies = read_csv_rows(zf, "agency.txt")
        routes = read_csv_rows(zf, "routes.txt")
        stops = read_csv_rows(zf, "stops.txt")
        trips = read_csv_rows(zf, "trips.txt")
        calendars = read_csv_rows(zf, "calendar.txt") if has_calendar else []
        calendar_dates = read_csv_rows(zf, "calendar_dates.txt") if has_calendar_dates else []
        feed_info = read_csv_rows(zf, "feed_info.txt") if "feed_info.txt" in present_files else []

        # 1. Agencies
        agency_ids: set[str] = set()
        for row in agencies:
            aid = row.get("agency_id", "").strip() or "default"
            if aid in agency_ids:
                errors.append({"rule": "DUPLICATE_AGENCY_ID", "agency_id": aid})
            agency_ids.add(aid)

        # 2. Stops: coords, bounds, duplicate IDs, exact/near spatial duplicates
        stop_ids: set[str] = set()
        out_of_bounds_stops: list[str] = []
        exact_coord_groups: dict[tuple[float, float], list[dict[str, Any]]] = defaultdict(list)
        name_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
        duplicate_stop_ids: list[str] = []

        for row in stops:
            sid = row.get("stop_id", "").strip()
            sname = row.get("stop_name", "").strip()
            if not sid or not sname:
                errors.append({"rule": "STOP_MISSING_FIELDS", "row": row})
                continue
            if sid in stop_ids:
                duplicate_stop_ids.append(sid)
            stop_ids.add(sid)
            try:
                lat = float(row["stop_lat"])
                lon = float(row["stop_lon"])
            except (KeyError, ValueError):
                errors.append({"rule": "STOP_INVALID_COORD", "stop_id": sid})
                continue
            if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0.0 and lon == 0.0):
                errors.append({"rule": "STOP_ZERO_OR_INVALID_WGS84", "stop_id": sid, "lat": lat, "lon": lon})
            elif bounds and not (bounds[0] <= lat <= bounds[2] and bounds[1] <= lon <= bounds[3]):
                out_of_bounds_stops.append(sid)

            exact_coord_groups[(round(lat, 6), round(lon, 6))].append({"stop_id": sid, "stop_name": sname})
            norm_name = re.sub(r"\s+", " ", sname.lower())
            name_groups[norm_name].append({"stop_id": sid, "lat": lat, "lon": lon, "stop_name": sname})

        if duplicate_stop_ids:
            errors.append({"rule": "DUPLICATE_STOP_IDS", "count": len(duplicate_stop_ids), "sample": duplicate_stop_ids[:10]})
        if out_of_bounds_stops:
            errors.append({"rule": "STOPS_OUT_OF_CITY_BOUNDS", "count": len(out_of_bounds_stops), "sample": out_of_bounds_stops[:10]})

        identical_coord_clusters = [v for v in exact_coord_groups.values() if len(v) > 1]
        if identical_coord_clusters:
            warnings.append({
                "rule": "STOPS_SHARING_EXACT_COORDS",
                "cluster_count": len(identical_coord_clusters),
                "sample": identical_coord_clusters[:5],
            })

        near_duplicate_same_name: list[dict[str, Any]] = []
        for norm_name, grp in name_groups.items():
            if len(grp) < 2:
                continue
            for i in range(len(grp)):
                for j in range(i + 1, min(len(grp), i + 5)):
                    d = haversine_m(grp[i]["lat"], grp[i]["lon"], grp[j]["lat"], grp[j]["lon"])
                    if d <= 20.0:
                        near_duplicate_same_name.append({
                            "stop_name": norm_name,
                            "stop_a": grp[i]["stop_id"],
                            "stop_b": grp[j]["stop_id"],
                            "distance_m": round(d, 2),
                        })
        if near_duplicate_same_name:
            warnings.append({
                "rule": "NEAR_DUPLICATE_NAMED_STOPS_UNDER_20M",
                "count": len(near_duplicate_same_name),
                "sample": near_duplicate_same_name[:5],
            })

        # 3. Routes: PK uniqueness, agency FK, duplicate signature check
        route_ids: set[str] = set()
        orphan_route_agencies: list[str] = []
        route_signatures: dict[tuple[str, str, str], list[str]] = defaultdict(list)

        for row in routes:
            rid = row.get("route_id", "").strip()
            aid = row.get("agency_id", "").strip() or (next(iter(agency_ids)) if len(agency_ids) == 1 else "")
            short_n = row.get("route_short_name", "").strip()
            long_n = row.get("route_long_name", "").strip()
            if not rid:
                errors.append({"rule": "ROUTE_MISSING_ID", "row": row})
                continue
            if rid in route_ids:
                errors.append({"rule": "DUPLICATE_ROUTE_ID", "route_id": rid})
            route_ids.add(rid)
            raw_rt = (row.get("route_type") or "3").strip()
            if not raw_rt.isdigit() or int(raw_rt) not in {0, 1, 2, 3, 4, 5, 6, 7, 11, 12}:
                warnings.append({"rule": "UNEXPECTED_ROUTE_TYPE", "route_id": rid, "route_type": raw_rt})
            if aid not in agency_ids:
                orphan_route_agencies.append(rid)
            if not short_n and not long_n:
                errors.append({"rule": "ROUTE_EMPTY_NAMES", "route_id": rid})
            route_signatures[(aid, short_n.lower(), long_n.lower())].append(rid)

        if orphan_route_agencies:
            errors.append({"rule": "ORPHAN_ROUTE_AGENCY", "count": len(orphan_route_agencies), "sample": orphan_route_agencies[:10]})

        dup_route_sigs = {f"{k[1]} | {k[2]}": v for k, v in route_signatures.items() if len(v) > 1}
        if dup_route_sigs:
            warnings.append({
                "rule": "DUPLICATE_ROUTE_SHORT_AND_LONG_NAME",
                "count": len(dup_route_sigs),
                "sample": dict(list(dup_route_sigs.items())[:5]),
            })

        # 4. Calendars
        service_ids: set[str] = set()
        today_str = datetime.now(timezone.utc).strftime("%Y%m%d")
        expired_services: list[str] = []
        for row in calendars:
            sid = row.get("service_id", "").strip()
            if sid in service_ids:
                errors.append({"rule": "DUPLICATE_CALENDAR_SERVICE_ID", "service_id": sid})
            service_ids.add(sid)
            if row.get("end_date", "") < today_str:
                expired_services.append(sid)
        for row in calendar_dates:
            service_ids.add(row.get("service_id", "").strip())
        if expired_services:
            warnings.append({"rule": "EXPIRED_CALENDAR_SERVICES", "service_ids": expired_services})

        # 5. Trips
        trip_ids: set[str] = set()
        orphan_trip_routes: list[str] = []
        orphan_trip_services: list[str] = []
        for row in trips:
            tid = row.get("trip_id", "").strip()
            rid = row.get("route_id", "").strip()
            sid = row.get("service_id", "").strip()
            if tid in trip_ids:
                errors.append({"rule": "DUPLICATE_TRIP_ID", "trip_id": tid})
            trip_ids.add(tid)
            if rid not in route_ids:
                orphan_trip_routes.append(tid)
            if sid not in service_ids:
                orphan_trip_services.append(tid)

        if orphan_trip_routes:
            errors.append({"rule": "ORPHAN_TRIP_ROUTES", "count": len(orphan_trip_routes), "sample": orphan_trip_routes[:10]})
        if orphan_trip_services:
            errors.append({"rule": "ORPHAN_TRIP_SERVICES", "count": len(orphan_trip_services), "sample": orphan_trip_services[:10]})

        trip_service_refs = {row.get("service_id", "").strip() for row in trips if row.get("service_id", "").strip()}
        cd_service_refs = {row.get("service_id", "").strip() for row in calendar_dates if row.get("service_id", "").strip()}
        suspicious_services: list[dict[str, Any]] = []
        for file_name, src_rows in (("calendar.txt", calendars), ("calendar_dates.txt", calendar_dates)):
            for row in src_rows:
                sid = row.get("service_id", "").strip()
                if not sid:
                    continue
                reason = classify_suspicious_service_id(sid)
                if reason is not None:
                    suspicious_services.append({
                        "file": file_name,
                        "service_id": sid,
                        "reason": reason,
                        "referenced_by_trips": sid in trip_service_refs,
                        "referenced_by_calendar_dates": (file_name == "calendar.txt" and sid in cd_service_refs),
                    })
        if suspicious_services:
            warnings.append({
                "rule": "SUSPICIOUS_OR_UNSAFE_SERVICE_ID",
                "count": len(suspicious_services),
                "items": suspicious_services,
            })

        # 6. Stream stop_times.txt to validate sequences, timestamps, and orphans
        st_count = 0
        orphan_st_trips = 0
        orphan_st_stops = 0
        bad_time_format = 0
        non_monotonic_trips: set[str] = set()
        zero_duration_trips = 0
        last_seq_by_trip: dict[str, tuple[int, int]] = {}
        trip_span: dict[str, list[int]] = {}

        with zf.open("stop_times.txt") as f:
            reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))
            for row in reader:
                st_count += 1
                tid = row.get("trip_id", "").strip()
                sid = row.get("stop_id", "").strip()
                if tid not in trip_ids:
                    orphan_st_trips += 1
                if sid not in stop_ids:
                    orphan_st_stops += 1

                arr_s = parse_gtfs_time_secs(row.get("arrival_time", ""))
                dep_s = parse_gtfs_time_secs(row.get("departure_time", ""))
                try:
                    seq = int(row.get("stop_sequence", ""))
                except ValueError:
                    seq = -1

                if arr_s is None or dep_s is None or seq < 0 or dep_s < arr_s:
                    bad_time_format += 1
                    continue

                prev = last_seq_by_trip.get(tid)
                if prev is not None:
                    prev_seq, prev_dep = prev
                    if seq <= prev_seq or arr_s < prev_dep:
                        non_monotonic_trips.add(tid)
                last_seq_by_trip[tid] = (seq, dep_s)

                if tid not in trip_span:
                    trip_span[tid] = [arr_s, dep_s]
                else:
                    trip_span[tid][0] = min(trip_span[tid][0], arr_s)
                    trip_span[tid][1] = max(trip_span[tid][1], dep_s)

        for tid, (t_min, t_max) in trip_span.items():
            if t_max <= t_min:
                zero_duration_trips += 1

        if orphan_st_trips:
            errors.append({"rule": "ORPHAN_STOP_TIME_TRIPS", "count": orphan_st_trips})
        if orphan_st_stops:
            errors.append({"rule": "ORPHAN_STOP_TIME_STOPS", "count": orphan_st_stops})
        if bad_time_format:
            errors.append({"rule": "INVALID_STOP_TIME_FORMAT", "count": bad_time_format})
        if non_monotonic_trips:
            warnings.append({
                "rule": "NON_MONOTONIC_STOP_SEQUENCE_OR_TIME",
                "trip_count": len(non_monotonic_trips),
                "sample": sorted(non_monotonic_trips)[:10],
            })
        if zero_duration_trips:
            warnings.append({
                "rule": "ZERO_DURATION_TRIPS",
                "trip_count": zero_duration_trips,
                "note": "Trips where first arrival == last departure (possible placeholder timetables).",
            })

        # 7. feed_info metadata check
        if feed_info:
            fi = feed_info[0]
            if not fi.get("feed_start_date") or not fi.get("feed_end_date"):
                warnings.append({"rule": "FEED_INFO_MISSING_DATES", "feed_info": fi})

        return {
            "valid": len(errors) == 0,
            "validated_at_utc": datetime.now(timezone.utc).isoformat(),
            "city_id": city_id,
            "effective_bounds": (
                {
                    "source": bounds_source,
                    "min_lat": bounds[0],
                    "min_lon": bounds[1],
                    "max_lat": bounds[2],
                    "max_lon": bounds[3],
                }
                if bounds is not None
                else {"source": bounds_source}
            ),
            "zip_path": str(zip_path),
            "sha256": sha256_file(zip_path),
            "optional_files_present": optional_present,
            "row_counts": {
                "agencies": len(agencies),
                "stops": len(stops),
                "routes": len(routes),
                "calendars": len(calendars),
                "calendar_dates": len(calendar_dates),
                "trips": len(trips),
                "stop_times": st_count,
            },
            "feed_info": feed_info[0] if feed_info else None,
            "errors_count": len(errors),
            "warnings_count": len(warnings),
            "errors": errors,
            "warnings": warnings,
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate a GTFS archive for ZTransit ingestion.")
    parser.add_argument("--zip", required=True, help="Path to GTFS .zip archive")
    parser.add_argument("--city", required=True, help="Target city_id (e.g. chennai)")
    parser.add_argument(
        "--bounds-profile",
        choices=sorted(VALIDATION_BOUNDS_PROFILES.keys()),
        help="Optional named bounding-box profile (does not modify CITY_BOUNDS)",
    )
    parser.add_argument(
        "--bounds",
        help="Optional explicit bounding box 'min_lat,min_lon,max_lat,max_lon'",
    )
    parser.add_argument("--out", help="Optional path to write JSON validation report")
    args = parser.parse_args()

    bounds_override = parse_bounds_arg(args.bounds) if args.bounds else None
    report = validate_gtfs_archive(
        Path(args.zip),
        args.city,
        bounds_override=bounds_override,
        bounds_profile=args.bounds_profile,
    )
    rendered = json.dumps(report, indent=2, ensure_ascii=False)
    if args.out:
        out_path = Path(args.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(rendered, encoding="utf-8")
        print(f"Wrote validation report to {out_path}")
    else:
        print(rendered)

    sys.exit(0 if report["valid"] else 1)


if __name__ == "__main__":
    main()
