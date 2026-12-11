# 3. Data Availability Report & Final API Selection Decision

**Date:** 2026-12-11  
**Scope:** Chennai, Tamil Nadu, India (MVP Validation)

---

## 1. Empirical Chennai Data Availability Report

| Data Need | Verified Source(s) Tested | Availability Status | Empirical Findings & Quality Audit |
| --- | --- | --- | --- |
| **Chennai Bus Routes, Stops & Static Schedules** | `ungalsoththu/ChennaiGTFS` (`mtc-gtfs.zip`) + `MobilityData/mobility-database-catalogs` (`mdb-3360`) | **AVAILABLE (Community-Compiled)** | `mtc-gtfs.zip` (`9.09 MB`) parsed cleanly: **`1` agency (`MTC`, `agency_id: 69`), `4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` stop_times, `6` calendars** (`20240501`–`20300501`). All `5,580` stops lie cleanly within `12.6148–13.4904° N, 79.8019–80.3358° E` (`0` outlier coordinates). **Caveat:** `is_official: "False"` per Mobility Database (`mdb-3360` marked `status: "inactive"` with a stale/corrupt `0.0..28.8` bounding box in older catalog metadata), and MIT repo wraps scraped MTC app timetables whose upstream commercial license requires legal clarification before commercial launch. |
| **Official MTC Public Developer API** | `https://mtcbus.tn.gov.in/` | **UNAVAILABLE** | Returns `200 OK` `text/html; charset=UTF-8`. No public JSON/REST API, no official GTFS feed link on homepage, and no public developer key portal. |
| **Chennai Live Vehicle Tracking / GTFS-RT** | Mobility Database India RT Catalog + MTC / CUMTA check | **UNAVAILABLE** | Across **all of India** in Mobility Database's official RT catalog, only **`1`** feed is listed (`in-delhi-delhi-buses-rt-vp-3669.json` for Delhi). **Zero** verified official public GTFS-RT feeds exist for Chennai MTC. |
| **Chennai Geocoding & Reverse Geocoding** | Nominatim (`nominatim.openstreetmap.org`) & Photon (`photon.komoot.io`) | **AVAILABLE** | Both resolved Chennai localities (`T. Nagar`, `Adyar`, `Guindy`, `Tambaram`) with street names, pin codes (`600017`, `600032`, `600045`), and accurate coordinates in `250–1555 ms`. |
| **Chennai Base Map Tiles** | OpenFreeMap (`tiles.openfreemap.org`) | **AVAILABLE** | Served valid 111-layer MapLibre vector style (`200 OK`, `420.89 ms`, CORS `*`). |
| **Chennai Pedestrian Walking Routes** | OpenRouteService (`api.heigit.org/openrouteservice`) & OSRM (`router.project-osrm.org`) | **PARTIAL / CAVEAT** | Old `api.openrouteservice.org` is dead (`410 Gone`); new `api.heigit.org/openrouteservice` requires free `ORS_API_KEY` (`403` without key). Public OSRM demo `/foot/` returned **`mode: "driving"`** (`53 km/h`), making it **invalid** for walking times! |

---

## 2. Critical Blockers & Mitigations Discovered During PoC

1. **Blocker: `api.openrouteservice.org` Sunset (`410 Gone`)**
   - *Fix:* Updated all endpoints to **`https://api.heigit.org/openrouteservice/v2/...`**.
   - *Strategic mitigation:* In Phase 4 production, **OpenTripPlanner 2 (OTP2)** computes walking access, egress, and transfer legs directly from Geofabrik `.osm.pbf` locally—eliminating external walking-API key dependencies and rate limits entirely.
2. **Blocker: `overpass-api.de` Capacity Overload (`502 Gateway Timeout`)**
   - *Fix:* Verified mirror `overpass.private.coffee`, **and** confirmed that runtime user queries must **never** call public Overpass. Geofabrik South-India `.osm.pbf` + PostgreSQL/PostGIS + OTP2 provides `< 15 ms` local stop lookup (`11.77 ms` measured in PoC vs. `2,151 ms` / `502` on Overpass).
3. **Blocker: `api.mobilitydatabase.org/v1/gtfs_feeds` Header Overflow**
   - *Fix:* Both Python `urllib` and Node.js Undici failed with `> 65 KB` HTTP response headers on `api.mobilitydatabase.org/v1/gtfs_feeds`. Using `MobilityData/mobility-database-catalogs` on GitHub (`raw.githubusercontent.com` / GitHub API) avoids the gateway issue completely with zero auth overhead.
4. **Blocker: OSRM Public Demo Ignores Walking Profile**
   - *Fix:* Never use `router.project-osrm.org/route/v1/foot/` for pedestrian durations (returns driving speeds). Use `ORS_API_KEY` on `api.heigit.org/openrouteservice` for isolated walking checks or OTP2's local OSM pedestrian graph in production.
5. **Blocker: No Public Chennai Live Bus Telemetry**
   - *Decision:* ZTransit keeps `live_vehicle_tracking = false` for Chennai in Phase 4 MVP, returning honest `Scheduled` / `Estimated` badges and `501 / Unavailable` on live-position endpoints (`FR-025`, `NFR-008`).

---

## 3. Final API Selection Decision (Locked for Phase 4 Development)

Based on empirical Phase 3 validation, ZTransit proceeds to Phase 4 architecture & implementation with the following **validated, minimal, zero-cost-core stack**:

| System Capability | Final Selected Technology | Validation Verdict |
| --- | --- | --- |
| **Chennai Static Transit Data** | **Audited `mtc-gtfs.zip` (`ungalsoththu/ChennaiGTFS`)** + **Mobility Database GitHub Catalog** (plus CI bounds/calendar validator) | **Approved for Internship MVP** *(with dataset attribution & license verification prior to any commercial release)* |
| **Route Search, Nearby Stops & Schedules** | **ZTransit Backend + PostgreSQL/PostGIS** (proven at `2.6–11.8 ms` even in pure Python PoC) | **Approved** |
| **A-to-B Multi-Leg Transit + Walk Routing** | **Self-Hosted OpenTripPlanner 2 (OTP2)** using validated GTFS + **Geofabrik `.osm.pbf`** *(with HeiGIT ORS `api.heigit.org/openrouteservice` optional for standalone walk checks)* | **Approved** |
| **Map Rendering** | **OpenFreeMap (`tiles.openfreemap.org/styles/liberty`) + MapLibre GL JS** | **Approved** (`200 OK`, `421 ms`, CORS `*`, zero API key) |
| **Place Search & Autocomplete** | **Self-Hosted Photon** (validated schema/Chennai precision against `photon.komoot.io` demo) + **Nominatim** (`1 RPS` rate-limited cached reverse-geocode fallback) | **Approved** |
| **Live Bus Locations (GTFS-RT)** | **Disabled (`live_available = false`)** behind pluggable `LiveFeedAdapter` interface | **Approved (Data-Gated)** — activates *only* when a verified official agency feed (e.g., Delhi OTD for expansion or future MTC/CUMTA open feed) is connected |
