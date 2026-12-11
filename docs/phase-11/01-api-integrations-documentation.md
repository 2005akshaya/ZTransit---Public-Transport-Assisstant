# Third-Party API & Data Integration Documentation

This document details every external API and dataset integrated into **ZTransit**, including authentication, actual captured requests/responses, Zod validation, rate-limiting, error handling, licensing, and freshness guarantees.

---

## 1. Nominatim (OpenStreetMap Geocoding & Reverse Geocoding)

- **Provider:** OpenStreetMap Foundation (`nominatim.openstreetmap.org`)
- **Official Documentation:** https://nominatim.org/release-docs/latest/api/Overview/ & https://operations.osmfoundation.org/policies/nominatim/
- **Authentication:** No API key. Requires a descriptive HTTP `User-Agent` header (`ZTRANSIT_USER_AGENT` env var).
- **Endpoints:**
  - `GET https://nominatim.openstreetmap.org/search`
  - `GET https://nominatim.openstreetmap.org/reverse`
- **Parameters:** `q`, `lat`, `lon`, `format=jsonv2`, `addressdetails=1`, `limit`
- **Request Example:**
  ```http
  GET /reverse?lat=13.0418&lon=80.2341&format=jsonv2&addressdetails=1 HTTP/1.1
  Host: nominatim.openstreetmap.org
  User-Agent: ZTransit-API/0.1 (contact: dev@ztransit.local)
  Accept: application/json
  ```
- **Actual Captured Response Example (`200 OK`, `251.91 ms`):**
  ```json
  {
    "place_id": 251242503,
    "lat": "13.0418139",
    "lon": "80.2341018",
    "display_name": "Gopathi Narayanaswami Road, Ward 136, Zone 10 Kodambakkam, Chennai, Chennai Metropolitan Area, Guindy, Chennai District, Tamil Nadu, 600017, India",
    "address": {
      "road": "Gopathi Narayanaswami Road",
      "city": "Chennai",
      "state": "Tamil Nadu",
      "postcode": "600017",
      "country_code": "in"
    }
  }
  ```
- **Response Processing (`nominatim.adapter.ts`):** Validated via `NominatimSearchResponseSchema` / `NominatimReverseResponseSchema` (Zod); string `lat`/`lon` coerced to `number`; mapped to `GeocodePlace` DTO and cached in `geocodeCache` (`24h` TTL).
- **Usage Limits:** Strict **1 request/second** cap on public server; search-as-you-type autocomplete is prohibited. Enforced via a process-wide `1,050 ms` async mutex queue (`enqueueRateLimited`).
- **Error Handling:** `AbortController` timeout (`5,000 ms`), up to `2` exponential-backoff retries on `429`/`5xx`, `CircuitBreaker` (`5` failures → `60s` open), and Zod schema validation (`502 UpstreamError` on mismatch).
- **Licensing & Attribution:** Open Database License (**ODbL 1.0**); mandatory *"© OpenStreetMap contributors"* notice.
- **Data Freshness:** Continuously updated from live OSM edits; cached locally up to `24h`.

---

## 2. Photon (OSM Search-as-You-Type Autocomplete)

- **Provider:** Komoot (`photon.komoot.io` demo server; self-host `komoot/photon` for production)
- **Official Documentation:** https://photon.komoot.io/ & https://github.com/komoot/photon
- **Authentication:** None.
- **Endpoint:** `GET https://photon.komoot.io/api/`
- **Parameters:** `q`, `lat`, `lon` (proximity bias to Chennai `13.0827, 80.2707`), `limit`
- **Request Example:**
  ```http
  GET /api/?q=Guindy&lat=13.0827&lon=80.2707&limit=5 HTTP/1.1
  Host: photon.komoot.io
  ```
- **Actual Captured Response Example (`200 OK`, `1555.09 ms`):**
  ```json
  {
    "type": "FeatureCollection",
    "features": [
      {
        "type": "Feature",
        "properties": {
          "name": "Guindy",
          "street": "Anna Salai (Mount Road)",
          "locality": "Guindy",
          "state": "Tamil Nadu",
          "postcode": "600032",
          "countrycode": "IN"
        },
        "geometry": { "type": "Point", "coordinates": [80.2126063, 13.0086685] }
      }
    ]
  }
  ```
- **Response Processing (`photon.adapter.ts`):** Validated via `PhotonResponseSchema`; converts GeoJSON `[lon, lat]` into `{ lat, lon }`, deduplicates address parts into `label`, and caches for `24h`.
- **Usage Limits:** Public `photon.komoot.io` is a fair-use demo server with no SLA; self-hosting removes external limits.
- **Error Handling:** Timeout + `2` retries + `CircuitBreaker`; on upstream failure, `GeocodingService` falls back automatically to `searchNominatim` and/or local PostGIS `local_stop` matches.
- **Licensing & Attribution:** Software Apache 2.0; OSM data under **ODbL 1.0** (`© OpenStreetMap contributors`).
- **Data Freshness:** Periodic OSM index builds on demo server; controlled by rebuild schedule when self-hosted.

---

## 3. HeiGIT OpenRouteService (Pedestrian Walking Directions)

- **Provider:** Heidelberg Institute for Geoinformation Technology (HeiGIT)
- **Official Documentation:** https://giscience.github.io/openrouteservice/ & https://playground.heigit.org/
- **Authentication:** Free API key via `Authorization` header (`ORS_API_KEY` env var, registered at https://account.heigit.org/).
- **Endpoint:** `POST https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson` *(replaces deprecated `api.openrouteservice.org` which returns `410 Gone`)*
- **Parameters (JSON Body):** `coordinates: [[fromLon, fromLat], [toLon, toLat]]`
- **Request Example:**
  ```http
  POST /openrouteservice/v2/directions/foot-walking/geojson HTTP/1.1
  Host: api.heigit.org
  Authorization: <ORS_API_KEY>
  Content-Type: application/json

  {"coordinates": [[80.2707, 13.0827], [80.2824, 13.0500]]}
  ```
- **Actual Response Example:**
  - Without valid key: `403 Forbidden` (`{"error": "Access to this API has been disallowed"}`).
  - With valid key: GeoJSON `FeatureCollection` with `LineString` `geometry.coordinates` and `properties.summary.{ distance, duration }`.
- **Response Processing (`openrouteservice.adapter.ts`):** Validated with `OrsGeoJsonResponseSchema`, cached for `24h` in `walkRouteCache`, tagged `provenance: "estimated"`, `geometry_type: "street_routed"`.
- **Usage Limits:** `2,000` directions/day (`~40 req/min`); tracked by a daily UTC counter (`ORS_DAILY_QUOTA`).
- **Error Handling:** If `ORS_API_KEY` is unset, daily quota is reached, or upstream fails/times out, degrades seamlessly to `buildHeuristicWalk` (`1.35x` Haversine at `1.2 m/s`, `geometry_type: "approximate_line"`).
- **Licensing & Attribution:** OpenStreetMap **ODbL** / **CC-BY-SA 4.0** (*"© openrouteservice by HeiGIT | Data from OpenStreetMap"*).
- **Data Freshness:** Hosted OSM graph updates regularly (typically weekly).

---

## 4. OpenFreeMap (Vector Base Map Tiles)

- **Provider:** OpenFreeMap (`openfreemap.org`)
- **Official Documentation:** https://openfreemap.org/
- **Authentication:** None (no API key, no registration, CORS `*`).
- **Endpoint:** `GET https://tiles.openfreemap.org/styles/liberty`
- **Request Example:** Configured directly as MapLibre GL JS `style` URL in `TransitMap.tsx`.
- **Actual Captured Response Example (`200 OK`, `420.89 ms`):** MapLibre Style JSON containing `111` rendering layers and vector source `https://tiles.openfreemap.org/planet`.
- **Response Processing:** Rendered in browser WebGL via `maplibre-gl`.
- **Usage Limits:** Unlimited map views on public CDN; bulk offline tile downloads capped at `3,000` tiles / `50 MB`.
- **Error Handling:** MapLibre `error` listener keeps UI responsive; WebGL init failure degrades gracefully to text/list transit views.
- **Licensing & Attribution:** Commercial use permitted; displays *"Base map © OpenStreetMap contributors (ODbL) via OpenFreeMap"*.
- **Data Freshness:** Periodic OpenMapTiles vector rebuilds.

---

## 5. Static Transit Datasets & GTFS-RT (Capability-Gated)

- **Static Dataset (`mtc-gtfs.zip`):** `ungalsoththu/ChennaiGTFS` (`https://github.com/ungalsoththu/ChennaiGTFS`, MIT repo wrapping MTC app schedules; `4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` `stop_times`), discovered alongside `MobilityData/mobility-database-catalogs`. Validated via `validate_gtfs.py` and loaded atomically into PostGIS with `dataset_imports.last_verified_at`.
- **Live Telemetry (`gtfsRt.adapter.ts`):** Strictly gated by `cities.supports_live_tracking`. Because **no official public GTFS-RT feed exists for Chennai MTC**, `supports_live_tracking = FALSE` and live endpoints return `live_available: false, provenance: "unavailable"` with zero simulated buses. When enabled for a verified feed, telemetry freshness enforces `<= 90s` (`live`), `91–300s` (`stale`), and suppresses `> 300s`.
