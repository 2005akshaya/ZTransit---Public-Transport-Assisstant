"""
ZTransit Phase 3D: Multi-Operator Atomic GTFS Ingestion Pipeline for PostgreSQL + PostGIS.

Supports:
- Operator-scoped ingestion (--mode operator-append | operator-replace | city-replace)
- Deterministic ID namespacing (--id-prefix e.g. 'CMRL:', 'SRR:') to prevent collisions
- shapes.txt, fare_attributes.txt, fare_rules.txt, frequencies.txt, calendar_dates.txt
- Idempotent re-imports (via dataset_version + file_sha256 check)
- Atomic PostgreSQL transactions with full rollback on failure
- Read-only inspection (--inspect) and operator-scoped rollback (--rollback-source)

Usage Examples:
    # 1. Dry-run validation
    python scripts/gtfs-ingest/import_gtfs.py --zip feed.zip --city chennai --operator CMRL --source chennai-cmrl-community-gtfs --version cmrl-0.2 --id-prefix CMRL: --dry-run

    # 2. Operator-scoped append (preserves existing MTC data)
    python scripts/gtfs-ingest/import_gtfs.py --zip feed.zip --city chennai --operator CMRL --source chennai-cmrl-community-gtfs --version cmrl-0.2 --id-prefix CMRL: --mode operator-append

    # 3. Operator-scoped replacement
    python scripts/gtfs-ingest/import_gtfs.py --zip feed.zip --city chennai --operator CMRL --source chennai-cmrl-community-gtfs --version cmrl-0.3 --id-prefix CMRL: --mode operator-replace

    # 4. Inspect city operators & imports
    python scripts/gtfs-ingest/import_gtfs.py --city chennai --inspect

    # 5. Rollback a single operator source
    python scripts/gtfs-ingest/import_gtfs.py --city chennai --operator CMRL --source chennai-cmrl-community-gtfs --rollback-source
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import shutil
import sys
import threading
import time
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from validate_gtfs import (
    VALIDATION_BOUNDS_PROFILES,
    classify_suspicious_service_id,
    parse_bounds_arg,
    parse_gtfs_time_secs,
    read_csv_rows,
    sha256_file,
    validate_gtfs_archive,
)


def ns_id(raw_id: str | None, prefix: str) -> str | None:
    """Apply deterministic operator namespace prefix to non-empty GTFS IDs."""
    if raw_id is None:
        return None
    val = raw_id.strip()
    if not val:
        return None
    if prefix and not val.startswith(prefix):
        return f"{prefix}{val}"
    return val


def build_shapes_from_zip(zf: zipfile.ZipFile, prefix: str) -> list[dict[str, Any]]:
    """Parse optional shapes.txt into WKT LineStrings per shape_id."""
    if "shapes.txt" not in zf.namelist():
        return []
    pts_by_shape: dict[str, list[tuple[int, float, float]]] = defaultdict(list)
    with zf.open("shapes.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            sid = ns_id(row.get("shape_id"), prefix)
            if not sid:
                continue
            try:
                seq = int(row["shape_pt_sequence"])
                lat = float(row["shape_pt_lat"])
                lon = float(row["shape_pt_lon"])
            except (KeyError, ValueError):
                continue
            pts_by_shape[sid].append((seq, lon, lat))

    shapes_out: list[dict[str, Any]] = []
    for sid, pts in pts_by_shape.items():
        if len(pts) < 2:
            continue
        pts.sort(key=lambda x: x[0])
        coords_wkt = ", ".join(f"{lon} {lat}" for _, lon, lat in pts)
        shapes_out.append({
            "shape_id": sid,
            "wkt": f"LINESTRING({coords_wkt})",
            "point_count": len(pts),
        })
    return shapes_out


def build_route_patterns(
    zf: zipfile.ZipFile,
    trips: list[dict[str, str]],
    prefix: str = "",
    valid_shape_ids: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Collapse trips into distinct directional route stop patterns."""
    trip_meta = {
        ns_id(t["trip_id"], prefix): {
            "route_id": ns_id(t["route_id"], prefix),
            "direction_id": int(t.get("direction_id") or 0),
            "headsign": t.get("trip_headsign", "").strip() or None,
            "shape_id": ns_id(t.get("shape_id"), prefix),
        }
        for t in trips
        if t.get("trip_id")
    }

    stops_by_trip: dict[str, list[tuple[int, str]]] = defaultdict(list)
    with zf.open("stop_times.txt") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            tid = ns_id(row.get("trip_id"), prefix)
            if not tid or tid not in trip_meta:
                continue
            try:
                seq = int(row["stop_sequence"])
            except (KeyError, ValueError):
                continue
            sid = ns_id(row.get("stop_id"), prefix)
            if sid:
                stops_by_trip[tid].append((seq, sid))

    pattern_counts: Counter[tuple[str, int, tuple[str, ...]]] = Counter()
    rep_trip: dict[tuple[str, int, tuple[str, ...]], str] = {}

    for tid, seq_stops in stops_by_trip.items():
        seq_stops.sort(key=lambda x: x[0])
        ordered = tuple(s for _, s in seq_stops)
        meta = trip_meta[tid]
        rid = meta["route_id"]
        if not rid:
            continue
        key = (rid, meta["direction_id"], ordered)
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
        has_shape = bool(
            meta["shape_id"] and (valid_shape_ids is None or meta["shape_id"] in valid_shape_ids)
        )
        patterns.append({
            "pattern_id": f"{route_id}_d{direction_id}_p{idx}",
            "route_id": route_id,
            "direction_id": direction_id,
            "headsign": meta["headsign"],
            "ordered_stop_ids": list(ordered),
            "representative_trip_id": sample_tid,
            "trip_count": cnt,
            "has_shape_geometry": has_shape,
        })
    return patterns


def _delete_operator_data(
    cur: Any,
    city_id: str,
    agency_id: str,
    source_id: str,
) -> dict[str, int]:
    """Delete ONLY records belonging to (city_id, agency_id, source_id) safely."""
    cur.execute(
        "SELECT route_id FROM routes WHERE city_id = %s AND (agency_id = %s OR source_id = %s)",
        (city_id, agency_id, source_id),
    )
    route_ids = [r[0] for r in cur.fetchall()]

    trip_ids: list[str] = []
    service_ids_set: set[str] = set()
    shape_ids_set: set[str] = set()

    # Collect service_ids & shape_ids recorded in dataset_imports provenance for this exact (city_id, source_id).
    # This ensures unused calendars/calendar_dates/shapes (with 0 trips) are cleaned up safely
    # without relying on broad wildcard prefix matching.
    cur.execute(
        """
        SELECT validation_report_json->'operator_provenance'
        FROM dataset_imports
        WHERE city_id = %s AND source_id = %s AND status = 'loaded'
        """,
        (city_id, source_id),
    )
    for (prov,) in cur.fetchall():
        if isinstance(prov, dict) and prov.get("operator_id") in (None, agency_id):
            raw_sids = prov.get("service_ids")
            if isinstance(raw_sids, list):
                for sid in raw_sids:
                    if isinstance(sid, str) and sid:
                        service_ids_set.add(sid)
            raw_shids = prov.get("shape_ids")
            if isinstance(raw_shids, list):
                for shid in raw_shids:
                    if isinstance(shid, str) and shid:
                        shape_ids_set.add(shid)

    if route_ids:
        cur.execute(
            "SELECT trip_id, service_id, shape_id FROM trips WHERE city_id = %s AND route_id = ANY(%s)",
            (city_id, route_ids),
        )
        rows = cur.fetchall()
        trip_ids = [r[0] for r in rows]
        service_ids_set.update(r[1] for r in rows if r[1])
        shape_ids_set.update(r[2] for r in rows if r[2])

    service_ids = sorted(service_ids_set)
    shape_ids = sorted(shape_ids_set)

    if route_ids:

        cur.execute(
            "DELETE FROM route_patterns WHERE city_id = %s AND route_id = ANY(%s)",
            (city_id, route_ids),
        )
        if trip_ids:
            cur.execute(
                "DELETE FROM frequencies WHERE city_id = %s AND trip_id = ANY(%s)",
                (city_id, trip_ids),
            )
            cur.execute(
                "DELETE FROM stop_times WHERE city_id = %s AND trip_id = ANY(%s)",
                (city_id, trip_ids),
            )
        cur.execute(
            "DELETE FROM trips WHERE city_id = %s AND route_id = ANY(%s)",
            (city_id, route_ids),
        )
        cur.execute(
            "DELETE FROM fare_rules WHERE city_id = %s AND route_id = ANY(%s)",
            (city_id, route_ids),
        )

    cur.execute(
        "DELETE FROM fare_attributes WHERE city_id = %s AND (agency_id = %s OR source_id = %s)",
        (city_id, agency_id, source_id),
    )
    if route_ids:
        cur.execute(
            "DELETE FROM routes WHERE city_id = %s AND route_id = ANY(%s)",
            (city_id, route_ids),
        )

    # Delete shapes & calendars ONLY if no other operator's trips still reference them
    if shape_ids:
        cur.execute(
            """
            DELETE FROM shapes s
            WHERE s.city_id = %s AND s.shape_id = ANY(%s)
              AND NOT EXISTS (
                SELECT 1 FROM trips t WHERE t.city_id = s.city_id AND t.shape_id = s.shape_id
              )
            """,
            (city_id, shape_ids),
        )
    deleted_calendar_dates = 0
    deleted_calendars = 0
    if service_ids:
        cur.execute(
            """
            DELETE FROM calendar_dates cd
            WHERE cd.city_id = %s AND cd.service_id = ANY(%s)
              AND NOT EXISTS (
                SELECT 1 FROM trips t WHERE t.city_id = cd.city_id AND t.service_id = cd.service_id
              )
            """,
            (city_id, service_ids),
        )
        deleted_calendar_dates = cur.rowcount or 0
        cur.execute(
            """
            DELETE FROM calendars c
            WHERE c.city_id = %s AND c.service_id = ANY(%s)
              AND NOT EXISTS (
                SELECT 1 FROM trips t WHERE t.city_id = c.city_id AND t.service_id = c.service_id
              )
            """,
            (city_id, service_ids),
        )
        deleted_calendars = cur.rowcount or 0

    # Delete stops scoped to this operator's source_id (only if not used in remaining stop_times)
    cur.execute(
        """
        DELETE FROM stops s
        WHERE s.city_id = %s AND s.source_id = %s
          AND NOT EXISTS (
            SELECT 1 FROM stop_times st WHERE st.city_id = s.city_id AND st.stop_id = s.stop_id
          )
        """,
        (city_id, source_id),
    )
    cur.execute(
        """
        DELETE FROM agencies a
        WHERE a.city_id = %s AND a.agency_id = %s
          AND NOT EXISTS (
            SELECT 1 FROM routes r WHERE r.city_id = a.city_id AND r.agency_id = a.agency_id
          )
        """,
        (city_id, agency_id),
    )
    return {
        "deleted_routes": len(route_ids),
        "deleted_trips": len(trip_ids),
        "deleted_calendar_dates": deleted_calendar_dates,
        "deleted_calendars": deleted_calendars,
    }


def inspect_city_db(database_url: str, city_id: str) -> dict[str, Any]:
    """Read-only inspection of operators, counts, and dataset_imports for a city."""
    import psycopg  # type: ignore[import-not-found]

    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT a.agency_id, a.agency_name, a.operator_code, a.primary_mode_id, a.source_id,
                       (SELECT COUNT(*)::int FROM routes r WHERE r.city_id = a.city_id AND r.agency_id = a.agency_id) AS route_count,
                       (SELECT COUNT(*)::int FROM trips t JOIN routes r ON r.city_id = t.city_id AND r.route_id = t.route_id
                        WHERE r.city_id = a.city_id AND r.agency_id = a.agency_id) AS trip_count
                FROM agencies a
                WHERE a.city_id = %s
                ORDER BY a.agency_id
                """,
                (city_id,),
            )
            agencies = [
                {
                    "agency_id": r[0],
                    "agency_name": r[1],
                    "operator_code": r[2],
                    "primary_mode_id": r[3],
                    "source_id": r[4],
                    "route_count": r[5],
                    "trip_count": r[6],
                }
                for r in cur.fetchall()
            ]
            cur.execute(
                """
                SELECT import_id, source_id, dataset_version, status, row_counts_json, imported_at
                FROM dataset_imports
                WHERE city_id = %s
                ORDER BY imported_at DESC
                """,
                (city_id,),
            )
            imports = [
                {
                    "import_id": r[0],
                    "source_id": r[1],
                    "dataset_version": r[2],
                    "status": r[3],
                    "row_counts": r[4],
                    "imported_at": r[5].isoformat() if r[5] else None,
                }
                for r in cur.fetchall()
            ]
    return {"city_id": city_id, "agencies": agencies, "dataset_imports": imports}


def _verify_snapshot_archive(snap_path: Path, expected_sha256: str) -> bool:
    """Verify snapshot file exists, matches expected SHA-256, and passes ZIP CRC check."""
    if not snap_path.is_file():
        return False
    try:
        if sha256_file(snap_path) != expected_sha256:
            return False
        with zipfile.ZipFile(snap_path, "r") as zf:
            return zf.testzip() is None
    except Exception:
        return False


def _archive_snapshot_atomic(zip_path: Path, target_dir: Path, expected_sha256: str) -> Path:
    """Atomically write and verify a content-addressed GTFS snapshot archive."""
    target_dir.mkdir(parents=True, exist_ok=True)
    snap_file = target_dir / f"{expected_sha256}.zip"
    if _verify_snapshot_archive(snap_file, expected_sha256):
        return snap_file

    tmp_file = target_dir / f".tmp-{os.getpid()}-{threading.get_ident()}-{expected_sha256}.zip"
    try:
        with zip_path.open("rb") as src, tmp_file.open("wb") as dst:
            shutil.copyfileobj(src, dst, length=65536)
            dst.flush()
            os.fsync(dst.fileno())
        if not _verify_snapshot_archive(tmp_file, expected_sha256):
            raise RuntimeError(f"Snapshot archive failed integrity verification: {tmp_file}")
        os.replace(tmp_file, snap_file)
        return snap_file
    except Exception:
        if tmp_file.exists():
            tmp_file.unlink(missing_ok=True)
        raise


def _acquire_source_lock(cur: Any, city_id: str, scope_key: str) -> None:
    """Acquire transaction-scoped PostgreSQL advisory lock for (city_id, scope_key)."""
    cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s), hashtext(%s))", (city_id, scope_key))


def _get_dataset_imports_cols(cur: Any) -> set[str]:
    cur.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'dataset_imports'
        """
    )
    return {r[0] for r in cur.fetchall()}


def _record_failed_import(
    database_url: str,
    city_id: str,
    operator_id: str,
    source_id: str,
    dataset_version: str,
    file_sha256: str,
    report: dict[str, Any],
    error_summary: str,
    duration_ms: int,
) -> None:
    """Best-effort audit record for failed imports without altering active datasets."""
    try:
        import psycopg  # type: ignore[import-not-found]
        with psycopg.connect(database_url) as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cols = _get_dataset_imports_cols(cur)
                    stored_report = dict(report)
                    stored_report["error_summary"] = error_summary[:500]
                    stored_report["operator_provenance"] = {
                        "operator_id": operator_id,
                        "source_id": source_id,
                    }
                    # Avoid colliding on UNIQUE (city_id, dataset_version, file_sha256) if retried
                    unique_ver = f"{dataset_version}#failed-{int(time.time() * 1000)}"
                    if "error_summary" in cols and "operator_id" in cols and "duration_ms" in cols:
                        cur.execute(
                            """
                            INSERT INTO dataset_imports (
                                city_id, source_id, dataset_version, file_sha256,
                                status, row_counts_json, validation_errors_count,
                                validation_warnings_count, validation_report_json,
                                operator_id, duration_ms, error_summary
                            )
                            VALUES (%s, %s, %s, %s, 'failed', %s::jsonb, %s, %s, %s::jsonb, %s, %s, %s)
                            ON CONFLICT DO NOTHING
                            """,
                            (
                                city_id, source_id, unique_ver, file_sha256,
                                json.dumps(report.get("row_counts", {})),
                                int(report.get("errors_count", 0)),
                                int(report.get("warnings_count", 0)),
                                json.dumps(stored_report),
                                operator_id, duration_ms, error_summary[:500],
                            ),
                        )
                    else:
                        cur.execute(
                            """
                            INSERT INTO dataset_imports (
                                city_id, source_id, dataset_version, file_sha256,
                                status, row_counts_json, validation_errors_count,
                                validation_warnings_count, validation_report_json
                            )
                            VALUES (%s, %s, %s, %s, 'failed', %s::jsonb, %s, %s, %s::jsonb)
                            ON CONFLICT DO NOTHING
                            """,
                            (
                                city_id, source_id, unique_ver, file_sha256,
                                json.dumps(report.get("row_counts", {})),
                                int(report.get("errors_count", 0)),
                                int(report.get("warnings_count", 0)),
                                json.dumps(stored_report),
                            ),
                        )
    except Exception:
        pass


def rollback_operator_source(
    database_url: str,
    city_id: str,
    operator_id: str,
    source_id: str,
    restore_previous: bool = True,
) -> dict[str, Any]:
    """
    Atomically roll back one operator's active source dataset without affecting other operators.
    If restore_previous=True and a prior superseded snapshot exists on disk with matching SHA-256,
    re-inserts and reactivates that previous valid dataset inside the same transaction.
    Idempotent when no active dataset exists.
    """
    import psycopg  # type: ignore[import-not-found]

    prev_to_restore: tuple[int, str, str, str, str] | None = None
    deleted: dict[str, int] = {}
    rolled_back_import_id: int | None = None

    with psycopg.connect(database_url) as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                _acquire_source_lock(cur, city_id, source_id)
                cols = _get_dataset_imports_cols(cur)

                cur.execute(
                    """
                    SELECT import_id, dataset_version
                    FROM dataset_imports
                    WHERE city_id = %s AND source_id = %s AND status = 'loaded'
                    ORDER BY imported_at DESC
                    LIMIT 1
                    """,
                    (city_id, source_id),
                )
                active_row = cur.fetchone()
                if not active_row:
                    return {
                        "status": "no_active_dataset",
                        "city_id": city_id,
                        "operator": operator_id,
                        "source_id": source_id,
                        "restored_previous": False,
                    }

                rolled_back_import_id = int(active_row[0])
                deleted = _delete_operator_data(cur, city_id, operator_id, source_id)

                # Prefer 'rolled_back' when migration 006+ is applied; fallback to 'superseded' otherwise
                target_status = "rolled_back" if "rolled_back_at" in cols or "is_active" in cols else "superseded"
                if "rolled_back_at" in cols and "is_active" in cols:
                    cur.execute(
                        "UPDATE dataset_imports SET status = %s, is_active = FALSE, rolled_back_at = NOW() WHERE import_id = %s",
                        (target_status, rolled_back_import_id),
                    )
                else:
                    cur.execute(
                        "UPDATE dataset_imports SET status = %s WHERE import_id = %s",
                        (target_status, rolled_back_import_id),
                    )

                if restore_previous:
                    cur.execute(
                        """
                        SELECT import_id, dataset_version, file_sha256,
                               validation_report_json->'operator_provenance'->>'snapshot_path' AS snapshot_path,
                               COALESCE(validation_report_json->'operator_provenance'->>'id_prefix', '') AS id_prefix
                        FROM dataset_imports
                        WHERE city_id = %s AND source_id = %s AND status = 'superseded'
                        ORDER BY imported_at DESC
                        LIMIT 1
                        """,
                        (city_id, source_id),
                    )
                    prev_row = cur.fetchone()
                    if prev_row and prev_row[3]:
                        snap_path = Path(prev_row[3])
                        if _verify_snapshot_archive(snap_path, prev_row[2].strip()):
                            prev_to_restore = (
                                int(prev_row[0]),
                                str(prev_row[1]),
                                str(prev_row[2]).strip(),
                                str(snap_path),
                                str(prev_row[4] or ""),
                            )

    if prev_to_restore is not None:
        prev_import_id, prev_version, _prev_sha, prev_snap_path, prev_prefix = prev_to_restore
        snap_zip = Path(prev_snap_path)
        prev_report = validate_gtfs_archive(snap_zip, city_id)
        if prev_report.get("valid"):
            restored = load_into_postgres(
                database_url,
                snap_zip,
                city_id,
                operator_id,
                source_id,
                prev_version,
                prev_report,
                mode="operator-append",
                id_prefix=prev_prefix,
                reactivate_import_id=prev_import_id,
            )
            return {
                "status": "rolled_back_and_restored",
                "city_id": city_id,
                "operator": operator_id,
                "source_id": source_id,
                "rolled_back_import_id": rolled_back_import_id,
                "restored_previous": True,
                "restored_import_id": prev_import_id,
                "restored_version": prev_version,
                "restored_result": restored,
                **deleted,
            }

    return {
        "status": "rolled_back",
        "city_id": city_id,
        "operator": operator_id,
        "source_id": source_id,
        "rolled_back_import_id": rolled_back_import_id,
        "restored_previous": False,
        **deleted,
    }


def load_into_postgres(
    database_url: str,
    zip_path: Path,
    city_id: str,
    operator_id: str,
    source_id: str,
    dataset_version: str,
    report: dict[str, Any],
    mode: str = "operator-append",
    id_prefix: str = "",
    snapshot_dir: Path | None = None,
    allow_empty_trips: bool = False,
    reactivate_import_id: int | None = None,
) -> dict[str, Any]:
    """Atomically ingest GTFS archive in operator-append, operator-replace, or city-replace mode."""
    try:
        import psycopg  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "psycopg (v3) is required for live PostgreSQL loading. "
            "Install with 'pip install psycopg[binary]' or run with --dry-run."
        ) from exc

    t_start = time.perf_counter()
    try:
        return _load_into_postgres_inner(
            psycopg=psycopg,
            database_url=database_url,
            zip_path=zip_path,
            city_id=city_id,
            operator_id=operator_id,
            source_id=source_id,
            dataset_version=dataset_version,
            report=report,
            mode=mode,
            id_prefix=id_prefix,
            snapshot_dir=snapshot_dir,
            allow_empty_trips=allow_empty_trips,
            reactivate_import_id=reactivate_import_id,
            t_start=t_start,
        )
    except Exception as exc:
        if reactivate_import_id is None:
            _record_failed_import(
                database_url=database_url,
                city_id=city_id,
                operator_id=operator_id,
                source_id=source_id,
                dataset_version=dataset_version,
                file_sha256=str(report.get("sha256") or ("0" * 64)),
                report=report,
                error_summary=str(exc),
                duration_ms=int((time.perf_counter() - t_start) * 1000),
            )
        raise


def _load_into_postgres_inner(
    *,
    psycopg: Any,
    database_url: str,
    zip_path: Path,
    city_id: str,
    operator_id: str,
    source_id: str,
    dataset_version: str,
    report: dict[str, Any],
    mode: str,
    id_prefix: str,
    snapshot_dir: Path | None,
    allow_empty_trips: bool,
    reactivate_import_id: int | None,
    t_start: float,
) -> dict[str, Any]:
    with zipfile.ZipFile(zip_path, "r") as zf:
        agencies = read_csv_rows(zf, "agency.txt")
        stops = read_csv_rows(zf, "stops.txt")
        routes = read_csv_rows(zf, "routes.txt")
        calendars = read_csv_rows(zf, "calendar.txt") if "calendar.txt" in zf.namelist() else []
        calendar_dates = read_csv_rows(zf, "calendar_dates.txt") if "calendar_dates.txt" in zf.namelist() else []
        frequencies = read_csv_rows(zf, "frequencies.txt") if "frequencies.txt" in zf.namelist() else []
        fare_attrs = read_csv_rows(zf, "fare_attributes.txt") if "fare_attributes.txt" in zf.namelist() else []
        fare_rules = read_csv_rows(zf, "fare_rules.txt") if "fare_rules.txt" in zf.namelist() else []
        trips = read_csv_rows(zf, "trips.txt")
        if len(routes) == 0 or len(stops) == 0 or (len(trips) == 0 and not allow_empty_trips):
            raise ValueError(
                f"Refusing empty GTFS feed: routes={len(routes)}, stops={len(stops)}, trips={len(trips)}"
            )
        shapes = build_shapes_from_zip(zf, id_prefix)
        valid_shape_ids = {s["shape_id"] for s in shapes}
        patterns = build_route_patterns(zf, trips, prefix=id_prefix, valid_shape_ids=valid_shape_ids)

        # Evaluate service_id safety BEFORE filtering or opening DB mutations
        trip_referenced_raw_sids = {t.get("service_id", "").strip() for t in trips if t.get("service_id", "").strip()}
        cd_referenced_raw_sids = {cd.get("service_id", "").strip() for cd in calendar_dates if cd.get("service_id", "").strip()}
        cal_raw_sids = {c.get("service_id", "").strip() for c in calendars if c.get("service_id", "").strip()}

        blocked_suspicious_sids: list[str] = []
        skipped_unsafe_service_ids: list[str] = []
        filtered_calendars: list[dict[str, str]] = []
        for c in calendars:
            raw_sid = c.get("service_id", "").strip()
            reason = classify_suspicious_service_id(raw_sid)
            if reason is not None:
                if raw_sid in trip_referenced_raw_sids or raw_sid in cd_referenced_raw_sids:
                    blocked_suspicious_sids.append(f"{raw_sid} ({reason})")
                else:
                    skipped_unsafe_service_ids.append(raw_sid)
                continue
            filtered_calendars.append(c)

        filtered_calendar_dates: list[dict[str, str]] = []
        for cd in calendar_dates:
            raw_sid = cd.get("service_id", "").strip()
            reason = classify_suspicious_service_id(raw_sid)
            if reason is not None:
                if raw_sid in trip_referenced_raw_sids or raw_sid in cal_raw_sids:
                    blocked_suspicious_sids.append(f"{raw_sid} ({reason})")
                else:
                    if raw_sid not in skipped_unsafe_service_ids:
                        skipped_unsafe_service_ids.append(raw_sid)
                continue
            filtered_calendar_dates.append(cd)

        if blocked_suspicious_sids:
            raise ValueError(
                "Import halted: suspicious or unsafe service_id(s) are referenced by trips or calendar_dates: "
                + ", ".join(sorted(set(blocked_suspicious_sids)))
            )

        with psycopg.connect(database_url) as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    # 0a. Transaction-scoped advisory lock preventing concurrent import/rollback races
                    lock_scope = "__city__" if mode == "city-replace" else source_id
                    _acquire_source_lock(cur, city_id, lock_scope)
                    cols = _get_dataset_imports_cols(cur)

                    # 0b. Idempotency check
                    if reactivate_import_id is None:
                        cur.execute(
                            """
                            SELECT import_id FROM dataset_imports
                            WHERE city_id = %s AND dataset_version = %s AND file_sha256 = %s AND status = 'loaded'
                            """,
                            (city_id, dataset_version, report["sha256"]),
                        )
                        if cur.fetchone():
                            return {
                                "status": "skipped_idempotent",
                                "city_id": city_id,
                                "operator": operator_id,
                                "dataset_version": dataset_version,
                            }

                    # 1. Scope-safe cleanup
                    if mode == "city-replace":
                        for tbl in (
                            "route_patterns", "frequencies", "stop_times", "trips",
                            "shapes", "calendar_dates", "calendars",
                            "fare_rules", "fare_attributes", "routes", "stops", "agencies",
                        ):
                            cur.execute(f"DELETE FROM {tbl} WHERE city_id = %s", (city_id,))
                    elif mode == "operator-replace":
                        _delete_operator_data(cur, city_id, operator_id, source_id)
                    elif mode == "operator-append":
                        cur.execute(
                            "SELECT COUNT(*)::int FROM routes WHERE city_id = %s AND agency_id = %s",
                            (city_id, operator_id),
                        )
                        existing_routes = cur.fetchone()[0]
                        if existing_routes > 0:
                            raise RuntimeError(
                                f"Operator '{operator_id}' already has {existing_routes} routes in '{city_id}'. "
                                "Use --mode operator-replace to replace it safely."
                            )

                    # 2. Insert agency (using explicit operator_id as canonical agency_id if single-agency feed)
                    primary_mode = int(routes[0].get("route_type") or 3) if routes else 3
                    if primary_mode not in (1, 2, 3, 4):
                        primary_mode = 3

                    inserted_agency_ids: list[str] = []
                    for idx_a, a in enumerate(agencies):
                        aid = (
                            operator_id
                            if (len(agencies) == 1 and idx_a == 0)
                            else (ns_id(a.get("agency_id"), id_prefix) or operator_id)
                        )
                        inserted_agency_ids.append(aid)
                        cur.execute(
                            """
                            INSERT INTO agencies (
                                city_id, agency_id, agency_name, agency_url, agency_timezone,
                                agency_lang, agency_phone, operator_code, primary_mode_id, source_id
                            )
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            ON CONFLICT (city_id, agency_id) DO UPDATE SET
                                agency_name = EXCLUDED.agency_name,
                                source_id = EXCLUDED.source_id,
                                last_updated_at = NOW()
                            """,
                            (
                                city_id,
                                aid,
                                a["agency_name"].strip(),
                                a.get("agency_url"),
                                a.get("agency_timezone") or "Asia/Kolkata",
                                a.get("agency_lang"),
                                a.get("agency_phone"),
                                operator_id,
                                primary_mode,
                                source_id,
                            ),
                        )

                    # 3. Insert stops (namespaced with id_prefix)
                    cur.executemany(
                        """
                        INSERT INTO stops (city_id, stop_id, stop_code, stop_name, stop_desc, stop_lat, stop_lon, location_type, parent_station, source_id)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        [
                            (
                                city_id,
                                ns_id(s["stop_id"], id_prefix),
                                s.get("stop_code") or None,
                                s["stop_name"].strip(),
                                s.get("stop_desc") or None,
                                float(s["stop_lat"]),
                                float(s["stop_lon"]),
                                int(s.get("location_type") or 0),
                                ns_id(s.get("parent_station"), id_prefix),
                                source_id,
                            )
                            for s in stops
                        ],
                    )

                    primary_agency_id = inserted_agency_ids[0] if inserted_agency_ids else operator_id
                    # 4. Insert routes
                    inserted_route_ids: list[str] = []
                    route_rows = []
                    for r in routes:
                        rid = ns_id(r["route_id"], id_prefix)
                        if not rid:
                            continue
                        inserted_route_ids.append(rid)
                        aid = primary_agency_id if len(agencies) == 1 else (ns_id(r.get("agency_id"), id_prefix) or primary_agency_id)
                        rtype = int(r.get("route_type") or 3)
                        if rtype not in (1, 2, 3, 4):
                            rtype = 3
                        route_rows.append((
                            city_id,
                            rid,
                            aid,
                            r.get("route_short_name", "").strip(),
                            r.get("route_long_name", "").strip(),
                            r.get("route_desc") or None,
                            rtype,
                            source_id,
                        ))
                    cur.executemany(
                        """
                        INSERT INTO routes (city_id, route_id, agency_id, route_short_name, route_long_name, route_desc, route_type, source_id)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        route_rows,
                    )

                    # 5. Insert calendars & calendar_dates (using filtered safe rows)
                    if filtered_calendars:
                        cur.executemany(
                            """
                            INSERT INTO calendars (city_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, TO_DATE(%s, 'YYYYMMDD'), TO_DATE(%s, 'YYYYMMDD'))
                            """,
                            [
                                (
                                    city_id,
                                    ns_id(c["service_id"], id_prefix),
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
                                for c in filtered_calendars
                            ],
                        )
                    if filtered_calendar_dates:
                        cur.executemany(
                            """
                            INSERT INTO calendar_dates (city_id, service_id, service_date, exception_type)
                            VALUES (%s, %s, TO_DATE(%s, 'YYYYMMDD'), %s)
                            """,
                            [
                                (city_id, ns_id(cd["service_id"], id_prefix), cd["date"], int(cd["exception_type"]))
                                for cd in filtered_calendar_dates
                            ],
                        )

                    # 6. Insert optional shapes.txt
                    if shapes:
                        cur.executemany(
                            """
                            INSERT INTO shapes (city_id, shape_id, geom, point_count, length_meters)
                            VALUES (%s, %s, ST_GeomFromText(%s, 4326), %s, ST_Length(ST_GeomFromText(%s, 4326)::geography))
                            """,
                            [(city_id, s["shape_id"], s["wkt"], s["point_count"], s["wkt"]) for s in shapes],
                        )

                    # 7. Insert trips
                    cur.executemany(
                        """
                        INSERT INTO trips (city_id, trip_id, route_id, service_id, direction_id, trip_headsign, shape_id, block_id)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        [
                            (
                                city_id,
                                ns_id(t["trip_id"], id_prefix),
                                ns_id(t["route_id"], id_prefix),
                                ns_id(t["service_id"], id_prefix),
                                int(t.get("direction_id") or 0),
                                t.get("trip_headsign") or None,
                                ns_id(t.get("shape_id"), id_prefix),
                                t.get("block_id") or None,
                            )
                            for t in trips
                        ],
                    )

                    # 8. Stream stop_times via PostgreSQL COPY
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
                                    ns_id(row["trip_id"], id_prefix),
                                    int(row["stop_sequence"]),
                                    ns_id(row["stop_id"], id_prefix),
                                    row["arrival_time"].strip(),
                                    row["departure_time"].strip(),
                                    arr_s,
                                    dep_s,
                                ))

                    # 9. Insert optional frequencies.txt
                    if frequencies:
                        freq_rows = []
                        for fr in frequencies:
                            st_s = parse_gtfs_time_secs(fr["start_time"])
                            en_s = parse_gtfs_time_secs(fr["end_time"])
                            if st_s is None or en_s is None:
                                continue
                            freq_rows.append((
                                city_id,
                                ns_id(fr["trip_id"], id_prefix),
                                fr["start_time"].strip(),
                                fr["end_time"].strip(),
                                st_s,
                                en_s,
                                int(fr["headway_secs"]),
                                int(fr.get("exact_times") or 0),
                            ))
                        if freq_rows:
                            cur.executemany(
                                """
                                INSERT INTO frequencies (city_id, trip_id, start_time, end_time, start_secs, end_secs, headway_secs, exact_times)
                                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                                """,
                                freq_rows,
                            )

                    # 10. Insert optional fare_attributes.txt & fare_rules.txt
                    if fare_attrs:
                        cur.executemany(
                            """
                            INSERT INTO fare_attributes (city_id, fare_id, agency_id, price, currency_type, payment_method, transfers, transfer_duration, source_id)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """,
                            [
                                (
                                    city_id,
                                    ns_id(fa["fare_id"], id_prefix),
                                    primary_agency_id,
                                    float(fa["price"]),
                                    (fa.get("currency_type") or "INR").strip()[:3],
                                    int(fa.get("payment_method") or 0),
                                    int(fa["transfers"]) if (fa.get("transfers") or "").strip() != "" else None,
                                    int(fa["transfer_duration"]) if (fa.get("transfer_duration") or "").strip() != "" else None,
                                    source_id,
                                )
                                for fa in fare_attrs
                            ],
                        )
                    if fare_rules:
                        route_set = set(inserted_route_ids)
                        fare_rule_rows = []
                        for fr in fare_rules:
                            rid = ns_id(fr.get("route_id"), id_prefix)
                            if rid and rid not in route_set:
                                continue
                            fare_rule_rows.append((
                                city_id,
                                ns_id(fr["fare_id"], id_prefix),
                                rid,
                                fr.get("origin_id") or None,
                                fr.get("destination_id") or None,
                                fr.get("contains_id") or None,
                            ))
                        if fare_rule_rows:
                            cur.executemany(
                                """
                                INSERT INTO fare_rules (city_id, fare_id, route_id, origin_id, destination_id, contains_id)
                                VALUES (%s, %s, %s, %s, %s, %s)
                                """,
                                fare_rule_rows,
                            )

                    # 11. Insert route_patterns & compute fallback geometry ONLY for newly inserted routes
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
                    if inserted_route_ids:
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
                                WHERE rp2.city_id = %s AND rp2.route_id = ANY(%s) AND rp2.has_shape_geometry = FALSE
                                GROUP BY rp2.city_id, rp2.pattern_id
                                HAVING COUNT(*) >= 2
                            ) sub
                            WHERE rp.city_id = sub.city_id AND rp.pattern_id = sub.pattern_id
                            """,
                            (city_id, inserted_route_ids),
                        )

                    # 12. Record audit trail (supersede only prior imports for this source_id, or city if city-replace)
                    superseded_ids: list[int] = []
                    if mode == "city-replace":
                        if "is_active" in cols:
                            cur.execute(
                                "UPDATE dataset_imports SET status = 'superseded', is_active = FALSE WHERE city_id = %s AND status = 'loaded' RETURNING import_id",
                                (city_id,),
                            )
                        else:
                            cur.execute(
                                "UPDATE dataset_imports SET status = 'superseded' WHERE city_id = %s AND status = 'loaded' RETURNING import_id",
                                (city_id,),
                            )
                        superseded_ids = [int(r[0]) for r in cur.fetchall()]
                    else:
                        if "is_active" in cols:
                            cur.execute(
                                "UPDATE dataset_imports SET status = 'superseded', is_active = FALSE WHERE city_id = %s AND source_id = %s AND status = 'loaded' RETURNING import_id",
                                (city_id, source_id),
                            )
                        else:
                            cur.execute(
                                "UPDATE dataset_imports SET status = 'superseded' WHERE city_id = %s AND source_id = %s AND status = 'loaded' RETURNING import_id",
                                (city_id, source_id),
                            )
                        superseded_ids = [int(r[0]) for r in cur.fetchall()]

                    snapshot_path_str: str | None = None
                    if snapshot_dir is not None and reactivate_import_id is None:
                        target_dir = snapshot_dir / city_id / source_id
                        snap_file = _archive_snapshot_atomic(zip_path, target_dir, report["sha256"])
                        snapshot_path_str = str(snap_file)

                    imported_service_ids: set[str] = set()
                    for c in filtered_calendars:
                        ns_sid = ns_id(c["service_id"], id_prefix)
                        if ns_sid:
                            imported_service_ids.add(ns_sid)
                    for cd in filtered_calendar_dates:
                        ns_sid = ns_id(cd["service_id"], id_prefix)
                        if ns_sid:
                            imported_service_ids.add(ns_sid)
                    imported_shape_ids = sorted({s["shape_id"] for s in shapes if s.get("shape_id")})

                    stored_report = dict(report)
                    stored_report["operator_provenance"] = {
                        "operator_id": operator_id,
                        "source_id": source_id,
                        "id_prefix": id_prefix,
                        "service_ids": sorted(imported_service_ids),
                        "shape_ids": imported_shape_ids,
                        **({"snapshot_path": snapshot_path_str} if snapshot_path_str else {}),
                    }
                    duration_ms = int((time.perf_counter() - t_start) * 1000)

                    if reactivate_import_id is not None:
                        if "is_active" in cols and "activated_at" in cols:
                            cur.execute(
                                "UPDATE dataset_imports SET status = 'loaded', is_active = TRUE, activated_at = NOW() WHERE import_id = %s",
                                (reactivate_import_id,),
                            )
                        else:
                            cur.execute(
                                "UPDATE dataset_imports SET status = 'loaded' WHERE import_id = %s",
                                (reactivate_import_id,),
                            )
                        new_import_id = reactivate_import_id
                    elif "operator_id" in cols and "activated_at" in cols and "is_active" in cols and "duration_ms" in cols:
                        cur.execute(
                            """
                            INSERT INTO dataset_imports (
                                city_id, source_id, dataset_version, file_sha256,
                                status, is_active, operator_id, activated_at, duration_ms,
                                row_counts_json, validation_errors_count,
                                validation_warnings_count, validation_report_json
                            )
                            VALUES (%s, %s, %s, %s, 'loaded', TRUE, %s, NOW(), %s, %s::jsonb, %s, %s, %s::jsonb)
                            RETURNING import_id
                            """,
                            (
                                city_id,
                                source_id,
                                dataset_version,
                                report["sha256"],
                                operator_id,
                                duration_ms,
                                json.dumps(report["row_counts"]),
                                report["errors_count"],
                                report["warnings_count"],
                                json.dumps(stored_report),
                            ),
                        )
                        new_import_id = int(cur.fetchone()[0])
                    else:
                        cur.execute(
                            """
                            INSERT INTO dataset_imports (
                                city_id, source_id, dataset_version, file_sha256,
                                status, row_counts_json, validation_errors_count,
                                validation_warnings_count, validation_report_json
                            )
                            VALUES (%s, %s, %s, %s, 'loaded', %s::jsonb, %s, %s, %s::jsonb)
                            RETURNING import_id
                            """,
                            (
                                city_id,
                                source_id,
                                dataset_version,
                                report["sha256"],
                                json.dumps(report["row_counts"]),
                                report["errors_count"],
                                report["warnings_count"],
                                json.dumps(stored_report),
                            ),
                        )
                        new_import_id = int(cur.fetchone()[0])

                    if superseded_ids and "superseded_by_import_id" in cols:
                        cur.execute(
                            "UPDATE dataset_imports SET superseded_by_import_id = %s WHERE import_id = ANY(%s)",
                            (new_import_id, superseded_ids),
                        )

    return {
        "status": "loaded",
        "import_id": new_import_id,
        "city_id": city_id,
        "operator": operator_id,
        "source_id": source_id,
        "dataset_version": dataset_version,
        "patterns_count": len(patterns),
        "shapes_count": len(shapes),
        "skipped_unsafe_service_ids": skipped_unsafe_service_ids,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="ZTransit multi-operator atomic GTFS ingestion pipeline.")
    parser.add_argument("--zip", help="Path to GTFS .zip archive")
    parser.add_argument("--city", required=True, help="Target city_id (e.g. chennai)")
    parser.add_argument("--operator", help="Explicit operator/agency identifier (e.g. MTC, CMRL, SRR)")
    parser.add_argument("--source", help="source_id registered in data_sources")
    parser.add_argument("--version", help="Unique dataset_version string")
    parser.add_argument(
        "--mode",
        choices=("operator-append", "operator-replace", "city-replace"),
        default="operator-append",
        help="Ingestion scope mode (default: operator-append)",
    )
    parser.add_argument("--id-prefix", default="", help="Deterministic ID namespace prefix (e.g. CMRL:)")
    parser.add_argument("--dry-run", action="store_true", help="Validate & compute plans without DB write")
    parser.add_argument("--inspect", action="store_true", help="Inspect current operators & imports for --city")
    parser.add_argument("--rollback-source", action="store_true", help="Roll back active operator source and restore previous snapshot if available")
    parser.add_argument("--no-restore", action="store_true", help="With --rollback-source, remove active dataset without restoring previous snapshot")
    parser.add_argument("--snapshot-dir", default=os.getenv("ZTRANSIT_SNAPSHOT_DIR", ""), help="Directory for immutable versioned GTFS snapshots")
    parser.add_argument("--allow-empty-trips", action="store_true", help="Allow feeds with 0 trips (discovery-only)")
    parser.add_argument(
        "--bounds-profile",
        choices=sorted(VALIDATION_BOUNDS_PROFILES.keys()),
        help="Optional named validation bounding-box profile (does not modify CITY_BOUNDS)",
    )
    parser.add_argument(
        "--bounds",
        help="Optional explicit validation bounding box 'min_lat,min_lon,max_lat,max_lon'",
    )
    parser.add_argument("--out", help="Optional path to save dry-run plan JSON")
    args = parser.parse_args()

    db_url = os.getenv("DATABASE_URL", "").strip()

    if args.inspect:
        if not db_url:
            print("ERROR: DATABASE_URL is required for --inspect.", file=sys.stderr)
            sys.exit(2)
        print(json.dumps(inspect_city_db(db_url, args.city), indent=2))
        return

    if args.rollback_source:
        if not db_url or not args.operator or not args.source:
            print("ERROR: DATABASE_URL, --operator, and --source are required for --rollback-source.", file=sys.stderr)
            sys.exit(2)
        res = rollback_operator_source(
            db_url,
            args.city,
            args.operator,
            args.source,
            restore_previous=not args.no_restore,
        )
        print(json.dumps(res, indent=2))
        return

    if not args.zip or not args.operator or not args.source or not args.version:
        print("ERROR: --zip, --city, --operator, --source, and --version are required for import.", file=sys.stderr)
        sys.exit(2)

    zip_path = Path(args.zip)
    bounds_override = parse_bounds_arg(args.bounds) if args.bounds else None
    report = validate_gtfs_archive(
        zip_path,
        args.city,
        bounds_override=bounds_override,
        bounds_profile=args.bounds_profile,
    )
    if not report["valid"]:
        if db_url and not args.dry_run:
            _record_failed_import(
                database_url=db_url,
                city_id=args.city,
                operator_id=args.operator,
                source_id=args.source,
                dataset_version=args.version,
                file_sha256=str(report.get("sha256") or ("0" * 64)),
                report=report,
                error_summary="GTFS validation failed",
                duration_ms=0,
            )
        print(json.dumps(report, indent=2), file=sys.stderr)
        print("ABORTING IMPORT: GTFS validation failed.", file=sys.stderr)
        sys.exit(1)

    with zipfile.ZipFile(zip_path, "r") as zf:
        trips = read_csv_rows(zf, "trips.txt")
        shapes = build_shapes_from_zip(zf, args.id_prefix)
        patterns = build_route_patterns(
            zf, trips, prefix=args.id_prefix, valid_shape_ids={s["shape_id"] for s in shapes}
        )

    summary = {
        "mode": "dry_run" if args.dry_run else args.mode,
        "executed_at_utc": datetime.now(timezone.utc).isoformat(),
        "city_id": args.city,
        "operator": args.operator,
        "source_id": args.source,
        "dataset_version": args.version,
        "id_prefix": args.id_prefix,
        "validation": {
            "valid": report["valid"],
            "sha256": report["sha256"],
            "row_counts": report["row_counts"],
            "errors_count": report["errors_count"],
            "warnings_count": report["warnings_count"],
        },
        "derived_shapes_count": len(shapes),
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

    if not db_url:
        print("ERROR: DATABASE_URL environment variable is required for live DB import.", file=sys.stderr)
        sys.exit(2)

    snap_dir = Path(args.snapshot_dir) if args.snapshot_dir.strip() else None
    result = load_into_postgres(
        db_url,
        zip_path,
        args.city,
        args.operator,
        args.source,
        args.version,
        report,
        mode=args.mode,
        id_prefix=args.id_prefix,
        snapshot_dir=snap_dir,
        allow_empty_trips=args.allow_empty_trips,
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
