# 1. API Validation Report, Request/Response & Error-Handling Examples

**Validation Run Timestamp:** `2026-12-11T10:50:05Z` (and PoC server probe `2026-12-11T16:25:01 IST`)  
**Evidence Files:** [`poc/output/validation_results.json`](../../poc/output/validation_results.json) & [`poc/output/poc_endpoint_samples.json`](../../poc/output/poc_endpoint_samples.json)

---

## Summary of Live Validation Results

| API / Data Source | Base URL Verified | Auth / Key | Live Test Status | Measured Latency | Chennai Data Verified? |
| --- | --- | --- | --- | --- | --- |
| **Nominatim (OSM)** | `https://nominatim.openstreetmap.org` | Custom `User-Agent` (No key) | **PASS** (`200` / `400` err) | `251.91–383.12 ms` (`1627.11 ms` err) | Yes (suburbs, roads, pin codes) |
| **Photon (Komoot Demo)** | `https://photon.komoot.io` | None | **PASS** (`200` / `400` err) | `1527.67–1555.09 ms` | Yes (Chennai localities & stations) |
| **OpenFreeMap** | `https://tiles.openfreemap.org` | None | **PASS** (`200` / `404` err) | `406.95–420.89 ms` | Yes (111-layer vector style) |
| **OSM Overpass API** | `https://overpass-api.de/api/interpreter` (Primary) / `https://overpass.private.coffee/api/interpreter` (Mirror) | Custom `User-Agent` | **PARTIAL** (Primary `502` capacity full; Mirror `200` / `400` err) | `703.55–2151.23 ms` (Mirror) | Primary unstable at runtime; confirms PBF ingestion strategy |
| **OpenRouteService (HeiGIT)** | `https://api.heigit.org/openrouteservice` *(replaces deprecated `api.openrouteservice.org`)* | `Authorization` key (`ORS_API_KEY`) | **BLOCKED ON KEY / VERIFIED** (Deprecated host `410`; current host `403` without valid key) | `954.90 ms` (`403`) | Key required for `200`; old host confirmed dead (`410`) |
| **OSRM Public Demo (Ref)** | `https://router.project-osrm.org` | None | **PASS WITH CAVEAT** (`200`) | `1036.63 ms` | Route geometry works, **but `/foot/` uses `mode: "driving"`**! |
| **Mobility Database API** | `https://api.mobilitydatabase.org/v1` | Bearer JWT (`MOBILITY_DB_REFRESH_TOKEN`) | **BLOCKED** (Header overflow `> 65536 bytes` in Python & Node Undici) | `21685.78 ms` | Fallback to official `MobilityData/mobility-database-catalogs` repo succeeded (`mdb-3360`) |
| **MTC Chennai Official Portal** | `https://mtcbus.tn.gov.in/` | None | **HTML ONLY** (`200 text/html`) | `5314.16 ms` | Human web portal only; no developer JSON/GTFS API |
| **Chennai GTFS (`ChennaiGTFS`)** | `https://raw.githubusercontent.com/ungalsoththu/ChennaiGTFS/main/data/mtc-gtfs.zip` | None | **PASS** (`200`, `9.09 MB`) | `4216.40 ms` (`2.6–11.8 ms` local query) | **Yes** (`4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` stop_times) |

---

## Detailed API Verification & Captured Examples

### 1. Nominatim (OpenStreetMap Geocoding & Reverse Geocoding)
- **Official Docs:** https://nominatim.org/release-docs/latest/api/Overview/
- **Base URL:** `https://nominatim.openstreetmap.org`
- **Auth & Headers:** No API key; mandatory descriptive `User-Agent` header (`ZTransit-PoC/0.1`).
- **Rate Limits:** Hard limit of **1 request/second** across the app; autocomplete/type-ahead prohibited.

**Actual Request (Forward Geocode):**
```http
GET /search?q=T.+Nagar%2C+Chennai%2C+Tamil+Nadu%2C+India&format=jsonv2&addressdetails=1&limit=3 HTTP/1.1
Host: nominatim.openstreetmap.org
User-Agent: ZTransit-PoC/0.1 (internship-validation; contact: dev@ztransit.local)
```

**Captured Response (`200 OK`, `383.12 ms`):**
```json
[
  {
    "place_id": 249890516,
    "licence": "Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright",
    "osm_type": "node",
    "osm_id": 12255801857,
    "lat": "13.0385946",
    "lon": "80.2335793",
    "category": "place",
    "type": "suburb",
    "name": "Thiyagaraya Nagar",
    "display_name": "Thiyagaraya Nagar, Zone 10 Kodambakkam, Chennai, Chennai Metropolitan Area, Guindy, Chennai District, Tamil Nadu, 600017, India",
    "address": {
      "suburb": "Thiyagaraya Nagar",
      "city": "Chennai",
      "county": "Guindy",
      "state": "Tamil Nadu",
      "postcode": "600017",
      "country_code": "in"
    }
  }
]
```
- **Relevant Fields:** `lat`, `lon` (note: returned as **strings**, must parse to `float`), `display_name`, `address.suburb`, `address.postcode`, `licence`.
- **Reverse Geocode (`lat=13.0418&lon=80.2341`, `200 OK`, `251.91 ms`):** Resolved to `"Gopathi Narayanaswami Road, Ward 136, Zone 10 Kodambakkam, Chennai... 600017, India"`.
- **Error Response Validation (`GET /reverse?format=jsonv2`, `400 Bad Request`, `1627.11 ms`):**
```json
{
  "error": {
    "code": 400,
    "message": "Parameter 'lon' missing."
  }
}
```

---

### 2. Photon (OSM Search-as-You-Type Autocomplete)
- **Official Docs:** https://photon.komoot.io/ & https://github.com/komoot/photon
- **Base URL:** `https://photon.komoot.io` *(demo server only; self-host for production)*
- **Auth & Headers:** None required.
- **Query Params:** `q`, `lat`, `lon` (proximity bias to Chennai `13.0827, 80.2707`), `limit`.

**Actual Request:**
```http
GET /api/?q=Guindy&lat=13.0827&lon=80.2707&limit=5 HTTP/1.1
Host: photon.komoot.io
```

**Captured Response (`200 OK`, `1555.09 ms`, `cache-control: max-age=3600`):**
```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {
        "osm_type": "N",
        "osm_id": 3264712327,
        "osm_key": "railway",
        "osm_value": "station",
        "name": "Guindy",
        "street": "Anna Salai (Mount Road)",
        "locality": "Guindy",
        "state": "Tamil Nadu",
        "postcode": "600032",
        "countrycode": "IN"
      },
      "geometry": {
        "type": "Point",
        "coordinates": [80.2126063, 13.0086685]
      }
    }
  ]
}
```
- **Relevant Fields:** GeoJSON `[lon, lat]` order in `geometry.coordinates` (note `[lon, lat]` vs Nominatim's `lat, lon`!), `properties.name`, `properties.street`, `properties.osm_key`/`osm_value`.
- **Error Response Validation (`GET /api/?q=Guindy&lat=invalid`, `400 Bad Request`, `1527.67 ms`):**
```json
{
  "lat": [
    {
      "message": "TYPE_CONVERSION_FAILED",
      "args": {},
      "value": "invalid"
    }
  ]
}
```

---

### 3. OpenFreeMap (Vector Base Map Tiles)
- **Official Docs:** https://openfreemap.org/
- **Base URL:** `https://tiles.openfreemap.org`
- **Auth & Headers:** None required (`access-control-allow-origin: *` verified).

**Actual Request:**
```http
GET /styles/liberty HTTP/1.1
Host: tiles.openfreemap.org
```

**Captured Response (`200 OK`, `420.89 ms`):**
- Returns MapLibre GL Style Spec JSON with keys `["version", "sources", "sprite", "glyphs", "layers"]`, `111` rendering layers, and vector tile source `"openmaptiles": {"type": "vector", "url": "https://tiles.openfreemap.org/planet"}`.
- **Error Response Validation (`GET /styles/nonexistent-style-check`, `404 Not Found`, `406.95 ms`):** Returns standard `404 Not Found` HTML error page from nginx.

---

### 4. OpenStreetMap Overpass API
- **Official Docs:** https://overpass-api.de/
- **Base URL:** `https://overpass-api.de/api/interpreter` (Mirror tested: `https://overpass.private.coffee/api/interpreter`)
- **Validation Findings:**
  - Primary public `overpass-api.de` returned **HTTP `502 Gateway Timeout`** (`"This Overpass API server is currently at capacity. All query workers are busy and the request queue is full."`) on initial attempts and timed out after `25 s` on route relation queries.
  - Fallback mirror `overpass.private.coffee` returned `200 OK` (`2151.23 ms`) and `400 Bad Request` (`703.55 ms`) on malformed Overpass QL (`[out:json];invalid_syntax_here;`).
  - **Architectural Takeaway:** Confirms Phase 2 decision—public Overpass API is **unsuitable for runtime user queries**. ZTransit must ingest Geofabrik `.osm.pbf` snapshots offline into PostGIS/OTP2.

---

### 5. OpenRouteService (HeiGIT) & OSRM Public Reference
- **Critical Breaking Change Caught in Validation:**
  - `https://api.openrouteservice.org/v2/directions/foot-walking/geojson` returned **HTTP `410 Gone`** (`<title>Deprecated HeiGIT API URL</title>`).
  - Current valid base URL is **`https://api.heigit.org/openrouteservice`**.
- **Auth & Error Validation on Current Endpoint (`POST https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson` with invalid `Authorization` header):**
  - Returned **HTTP `403 Forbidden`** (`954.90 ms`):
```json
{
  "error": "Access to this API has been disallowed"
}
```
- **OSRM Public Demo Caveat Caught in Validation:**
  - Requesting `GET https://router.project-osrm.org/route/v1/foot/80.2707,13.0827;80.2824,13.05?overview=simplified&steps=true` returned `200 OK` (`1036.63 ms`, `distance: 5404.1 m`, `duration: 365.5 s`), **but** inspecting `legs[0].steps[*].mode` revealed **`"mode": "driving"`** (`~53 km/h`). Therefore, `router.project-osrm.org` **must not** be used to calculate pedestrian walking times in ZTransit.

---

### 6. Mobility Database API & Official Catalog
- **Official Docs:** https://mobilitydatabase.org/
- **API Blocker Discovered:** Requesting `GET https://api.mobilitydatabase.org/v1/gtfs_feeds?country_code=IN&limit=5` failed in both Python `urllib` (`LineTooLong: got more than 65536 bytes when reading header line`) and Node.js 24 `fetch` (`HeadersOverflowError: UND_ERR_HEADERS_OVERFLOW`).
- **Verified Alternative:** Querying MobilityData's official GitHub catalog repository (`MobilityData/mobility-database-catalogs`) succeeded cleanly and returned `in-chennai-transport-gtfs-3360.json` plus `25` other Indian schedule catalogs and `1` India GTFS-RT catalog (`in-delhi-delhi-buses-rt-vp-3669.json`).

---

### 7. Chennai MTC Portal & Genuine GTFS Static Dataset (`mtc-gtfs.zip`)
- **MTC Portal Probe (`GET https://mtcbus.tn.gov.in/`):** `200 OK` (`5314.16 ms`), `content-type: text/html; charset=UTF-8` — confirms it is a web portal, not a REST API.
- **Chennai GTFS Download (`GET https://raw.githubusercontent.com/ungalsoththu/ChennaiGTFS/main/data/mtc-gtfs.zip`):** `200 OK` (`4216.40 ms`, `9,088,141 bytes`), MIT-licensed repository (`feed_publisher_name: IthuUngalSoththu`, `version: 0.1`).
- **Verified PoC Backend Queries Against Loaded `mtc-gtfs.zip`:**
  - `GET /api/routes/search?q=21G` -> `200 OK` (`3.4 ms`), `35` matching routes (e.g., `21G` `Kilambakkam Bus Terminus TO Mgr Central Station`, `route_id: 8458`).
  - `GET /api/stops/nearby?lat=13.0827&lon=80.2707&radius_m=500` -> `200 OK` (`11.77 ms`), `10` stops (`Periyamedu 111.2m`, `M.G.R.CENTRAL METRO R.S 218.5m`, `Park Station 301.1m`).
  - `GET /api/routes/schedule?route_id=18751` -> `200 OK` (`2.6 ms`), route `29A` (`106` trips, `Regular` service calendar, `29` ordered stops from `Anna Square Bus Terminus one` at `12:08:00` to `Perambur Bus Terminus` at `12:47:00`).
  - `GET /api/transit/live` -> `501 Not Implemented` (`2.64 ms`), `{"live_available": false, "provenance": "Unavailable", ...}` — proving honest non-fabrication when no live feed exists.
