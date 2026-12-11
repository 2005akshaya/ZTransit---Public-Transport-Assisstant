"""End-to-end probe of poc/server.py against live APIs and loaded GTFS."""

from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def wait_for_server(opener: urllib.request.OpenerDirector, url: str, timeout_s: float = 20.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with opener.open(url, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:  # noqa: BLE001
            time.sleep(0.5)
    raise TimeoutError(f"Server did not become ready at {url} within {timeout_s}s")


def main() -> None:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    proc = subprocess.Popen([sys.executable, str(ROOT / "server.py")])
    try:
        wait_for_server(opener, "http://127.0.0.1:8080/api/health", timeout_s=25.0)
        endpoints = [
            "/api/health",
            "/api/routes/search?q=21G",
            "/api/stops/nearby?lat=13.0827&lon=80.2707&radius_m=500",
            "/api/routes/schedule?route_id=18751",
            "/api/geocode?q=Adyar",
            "/api/autocomplete?q=Tambaram",
            "/api/route/walk?from=80.2707,13.0827&to=80.2824,13.0500",
            "/api/transit/live",
        ]
        captured: dict[str, object] = {}
        for ep in endpoints:
            url = f"http://127.0.0.1:8080{ep}"
            t0 = time.perf_counter()
            try:
                with opener.open(url, timeout=20) as r:
                    body = json.loads(r.read().decode("utf-8"))
                    ms = round((time.perf_counter() - t0) * 1000, 2)
                    captured[ep] = {"status": r.status, "elapsed_ms": ms, "body": body}
            except urllib.error.HTTPError as e:
                body = json.loads(e.read().decode("utf-8"))
                ms = round((time.perf_counter() - t0) * 1000, 2)
                captured[ep] = {"status": e.code, "elapsed_ms": ms, "body": body}
        out_path = ROOT / "output" / "poc_endpoint_samples.json"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(captured, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Saved PoC endpoint samples to {out_path}")
        for ep, info in captured.items():
            print(f"{ep} -> HTTP {info['status']} ({info['elapsed_ms']} ms)")
    finally:
        proc.terminate()
        proc.wait(timeout=5)


if __name__ == "__main__":
    main()
