"""
ZTransit Phase 3: Proof-of-Concept Backend Server.

Provides live HTTP endpoints backed strictly by genuine third-party APIs
and real loaded GTFS static data (zero mock responses).

Run:
    python poc/server.py
"""

from __future__ import annotations

import csv
import io
import json
import math
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
DEFAULT_UA = os.getenv(
    "ZTRANSIT_USER_AGENT",
    "ZTransit-PoC/0.1 (internship-validation; contact: dev@ztransit.local)",
)
PORT = int(os.getenv("ZTRANSIT_POC_PORT", "8080"))

_nominatim_lock = threading.Lock()
_last_nominatim_ts = 0.0


def load_dotenv(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        if k and k not in os.environ and v:
            os.environ[k] = v


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def proxy_json(
    method: str,
    url: str,
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    timeout: int = 15,
) -> tuple[int, dict[str, Any]]:
    req_headers = {"User-Agent": DEFAULT_UA}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url=url, data=body, headers=req_headers, method=method)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            ms = round((time.perf_counter() - t0) * 1000, 2)
            return resp.status, {"elapsed_ms": ms, "data": json.loads(raw)}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        ms = round((time.perf_counter() - t0) * 1000, 2)
        try:
            err_body: Any = json.loads(raw)
        except Exception:  # noqa: BLE001
            err_body = raw[:500]
        return exc.code, {"elapsed_ms": ms, "upstream_error": err_body}
    except Exception as exc:  # noqa: BLE001
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return HTTPStatus.BAD_GATEWAY, {
            "elapsed_ms": ms,
            "error": f"{type(exc).__name__}: {exc}",
        }


class GTFSStore:
    """In-memory index over a genuine GTFS .zip archive."""

    def __init__(self, zip_path: Path) -> None:
        self.zip_path = zip_path
        self.loaded = False
        self.error: str | None = None
        self.agencies: list[dict[str, str]] = []
        self.routes: list[dict[str, str]] = []
        self.stops: list[dict[str, Any]] = []
        self.stops_by_id: dict[str, dict[str, Any]] = {}
        self.trips_by_route: dict[str, list[dict[str, str]]] = {}
        self.frequencies_by_trip: dict[str, list[dict[str, str]]] = {}
        self.stop_times_sample_by_trip: dict[str, list[dict[str, str]]] = {}
        self._load()

    def _load(self) -> None:
        if not self.zip_path.exists():
            self.error = f"GTFS archive not found at {self.zip_path}. Run poc/validate_apis.py first."
            return
        try:
            with zipfile.ZipFile(self.zip_path, "r") as zf:
                names = set(zf.namelist())
                if "agency.txt" in names:
                    with zf.open("agency.txt") as f:
                        self.agencies = list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))
                if "routes.txt" in names:
                    with zf.open("routes.txt") as f:
                        self.routes = list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))
                if "stops.txt" in names:
                    with zf.open("stops.txt") as f:
                        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
                            try:
                                row_obj = {
                                    "stop_id": row["stop_id"],
                                    "stop_name": row.get("stop_name", ""),
                                    "stop_lat": float(row["stop_lat"]),
                                    "stop_lon": float(row["stop_lon"]),
                                }
                                self.stops.append(row_obj)
                                self.stops_by_id[row_obj["stop_id"]] = row_obj
                            except (KeyError, ValueError):
                                continue
                if "trips.txt" in names:
                    with zf.open("trips.txt") as f:
                        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
                            self.trips_by_route.setdefault(row.get("route_id", ""), []).append(row)
                if "frequencies.txt" in names:
                    with zf.open("frequencies.txt") as f:
                        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
                            self.frequencies_by_trip.setdefault(row.get("trip_id", ""), []).append(row)
                if "stop_times.txt" in names:
                    # Keep stop_times indexed for up to first 2 trips per route to keep PoC RAM low
                    wanted_trips = {
                        t["trip_id"]
                        for trips in self.trips_by_route.values()
                        for t in trips[:4]
                        if "trip_id" in t
                    }
                    with zf.open("stop_times.txt") as f:
                        for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
                            tid = row.get("trip_id", "")
                            if tid in wanted_trips:
                                self.stop_times_sample_by_trip.setdefault(tid, []).append(row)
                    for st_list in self.stop_times_sample_by_trip.values():
                        st_list.sort(key=lambda r: int(r.get("stop_sequence", 0)))
            self.loaded = True
        except Exception as exc:  # noqa: BLE001
            self.error = f"Failed to parse GTFS: {type(exc).__name__}: {exc}"


GTFS_PATH = Path(os.getenv("CHENNAI_GTFS_PATH", str(DATA_DIR / "mtc-gtfs.zip")))
if not GTFS_PATH.is_absolute():
    GTFS_PATH = ROOT_DIR.parent / GTFS_PATH
STORE = GTFSStore(GTFS_PATH)


class PoCHandler(BaseHTTPRequestHandler):
    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)
        path = parsed.path

        if path == "/api/health":
            self.send_json(
                HTTPStatus.OK,
                {
                    "service": "ztransit-poc",
                    "city": "Chennai, IN",
                    "gtfs_loaded": STORE.loaded,
                    "gtfs_error": STORE.error,
                    "stats": {
                        "agencies": len(STORE.agencies),
                        "routes": len(STORE.routes),
                        "stops": len(STORE.stops),
                    },
                    "capabilities": {
                        "ors_api_key_configured": bool(os.getenv("ORS_API_KEY", "").strip()),
                        "mobility_db_configured": bool(os.getenv("MOBILITY_DB_REFRESH_TOKEN", "").strip()),
                        "live_vehicle_tracking": False,
                    },
                },
            )
            return

        if path == "/api/geocode":
            q = params.get("q", [""])[0].strip()
            if not q:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing query parameter 'q'"})
                return
            global _last_nominatim_ts
            with _nominatim_lock:
                wait = 1.05 - (time.monotonic() - _last_nominatim_ts)
                if wait > 0:
                    time.sleep(wait)
                url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
                    {"q": f"{q}, Chennai, India", "format": "jsonv2", "addressdetails": 1, "limit": 5}
                )
                status, res = proxy_json("GET", url)
                _last_nominatim_ts = time.monotonic()
            self.send_json(status, {"provider": "nominatim", **res})
            return

        if path == "/api/reverse":
            lat = params.get("lat", [""])[0].strip()
            lon = params.get("lon", [""])[0].strip()
            if not lat or not lon:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing 'lat' or 'lon'"})
                return
            with _nominatim_lock:
                wait = 1.05 - (time.monotonic() - _last_nominatim_ts)
                if wait > 0:
                    time.sleep(wait)
                url = "https://nominatim.openstreetmap.org/reverse?" + urllib.parse.urlencode(
                    {"lat": lat, "lon": lon, "format": "jsonv2", "addressdetails": 1}
                )
                status, res = proxy_json("GET", url)
                _last_nominatim_ts = time.monotonic()
            self.send_json(status, {"provider": "nominatim", **res})
            return

        if path == "/api/autocomplete":
            q = params.get("q", [""])[0].strip()
            if not q:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing query parameter 'q'"})
                return
            url = "https://photon.komoot.io/api/?" + urllib.parse.urlencode(
                {"q": q, "lat": 13.0827, "lon": 80.2707, "limit": 5}
            )
            status, res = proxy_json("GET", url)
            self.send_json(
                status,
                {
                    "provider": "photon_demo",
                    "production_note": "Public photon.komoot.io is demo-only; self-host Photon for production.",
                    **res,
                },
            )
            return

        if path == "/api/stops/nearby":
            try:
                lat = float(params.get("lat", [""])[0])
                lon = float(params.get("lon", [""])[0])
            except (ValueError, IndexError):
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Valid numeric 'lat' and 'lon' required"})
                return
            radius_m = min(float(params.get("radius_m", ["600"])[0]), 2500.0)
            source = params.get("source", ["gtfs"])[0]

            if source == "overpass":
                ql = f'[out:json][timeout:15];node["highway"="bus_stop"](around:{int(radius_m)},{lat},{lon});out body 20;'
                status, res = proxy_json(
                    "POST",
                    "https://overpass-api.de/api/interpreter",
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                    body=urllib.parse.urlencode({"data": ql}).encode("utf-8"),
                )
                self.send_json(status, {"provider": "overpass_osm", **res})
                return

            if not STORE.loaded:
                self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": STORE.error})
                return

            nearby = []
            for stop in STORE.stops:
                d = haversine_m(lat, lon, stop["stop_lat"], stop["stop_lon"])
                if d <= radius_m:
                    nearby.append({**stop, "distance_meters": round(d, 1)})
            nearby.sort(key=lambda s: s["distance_meters"])
            self.send_json(
                HTTPStatus.OK,
                {
                    "provider": "gtfs_static",
                    "provenance": "Scheduled/Static",
                    "count": len(nearby),
                    "stops": nearby[:25],
                },
            )
            return

        if path == "/api/routes/search":
            if not STORE.loaded:
                self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": STORE.error})
                return
            q = params.get("q", [""])[0].strip().lower()
            matches = [
                r
                for r in STORE.routes
                if not q
                or q in r.get("route_short_name", "").lower()
                or q in r.get("route_long_name", "").lower()
            ]
            self.send_json(
                HTTPStatus.OK,
                {
                    "provider": "gtfs_static",
                    "count": len(matches),
                    "routes": matches[:25],
                },
            )
            return

        if path == "/api/routes/schedule":
            if not STORE.loaded:
                self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": STORE.error})
                return
            route_id = params.get("route_id", [""])[0].strip()
            if not route_id:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing 'route_id'"})
                return
            trips = STORE.trips_by_route.get(route_id, [])
            if not trips:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": f"No trips found for route_id '{route_id}'"})
                return
            sample_trip = trips[0]
            tid = sample_trip["trip_id"]
            st_rows = STORE.stop_times_sample_by_trip.get(tid, [])
            stops_seq = [
                {
                    "stop_sequence": r.get("stop_sequence"),
                    "stop_id": r.get("stop_id"),
                    "stop_name": STORE.stops_by_id.get(r.get("stop_id", ""), {}).get("stop_name"),
                    "arrival_time": r.get("arrival_time"),
                    "departure_time": r.get("departure_time"),
                }
                for r in st_rows
            ]
            self.send_json(
                HTTPStatus.OK,
                {
                    "provider": "gtfs_static",
                    "provenance": "Scheduled",
                    "route_id": route_id,
                    "total_trips_in_feed": len(trips),
                    "sample_trip": sample_trip,
                    "frequencies": STORE.frequencies_by_trip.get(tid, []),
                    "stop_sequence": stops_seq,
                },
            )
            return

        if path == "/api/route/walk":
            from_pt = params.get("from", [""])[0].strip()  # lon,lat
            to_pt = params.get("to", [""])[0].strip()  # lon,lat
            if "," not in from_pt or "," not in to_pt:
                self.send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Specify 'from=lon,lat' and 'to=lon,lat'"},
                )
                return
            ors_key = os.getenv("ORS_API_KEY", "").strip()
            if ors_key:
                try:
                    fl, flat = [float(x) for x in from_pt.split(",")]
                    tl, tlat = [float(x) for x in to_pt.split(",")]
                except ValueError:
                    self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid coordinate numbers"})
                    return
                body = json.dumps({"coordinates": [[fl, flat], [tl, tlat]]}).encode("utf-8")
                status, res = proxy_json(
                    "POST",
                    "https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson",
                    headers={"Content-Type": "application/json", "Authorization": ors_key},
                    body=body,
                )
                self.send_json(status, {"provider": "openrouteservice", **res})
                return

            # Honest fallback to OSRM demo if ORS_API_KEY is not set
            url = f"https://router.project-osrm.org/route/v1/foot/{from_pt};{to_pt}?overview=simplified&steps=true"
            status, res = proxy_json("GET", url)
            self.send_json(
                status,
                {
                    "provider": "osrm_demo_fallback",
                    "note": "ORS_API_KEY not set; using OSRM demo server for PoC validation only.",
                    **res,
                },
            )
            return

        if path == "/api/transit/live":
            self.send_json(
                HTTPStatus.NOT_IMPLEMENTED,
                {
                    "live_available": False,
                    "city": "Chennai, IN",
                    "provenance": "Unavailable",
                    "reason": (
                        "No verified, authorized public GTFS-RT or live vehicle telemetry API "
                        "is available for Chennai MTC. ZTransit does not fabricate live locations."
                    ),
                },
            )
            return

        self.send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown endpoint: {path}"})


def main() -> None:
    load_dotenv(ROOT_DIR / ".env")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), PoCHandler)
    print(f"ZTransit Phase 3 PoC listening on http://127.0.0.1:{PORT}")
    print(f"GTFS loaded: {STORE.loaded} (routes={len(STORE.routes)}, stops={len(STORE.stops)})")
    server.serve_forever()


if __name__ == "__main__":
    main()
