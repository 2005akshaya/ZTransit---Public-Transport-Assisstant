# 2. Data Flow, API Communication, REST Contracts, Caching & Error Handling

**Version:** 1.0  
**Base API Prefix:** `/api/v1`

---

## 1. Data Flow Diagram & End-to-End Search Walkthrough

### 1.1 System Data Flow Diagram

```mermaid
flowchart LR
    User["Commuter Input (Place / Route / Coords)"] --> ReactUI["React Search UI"]
    ReactUI -->|"1. Debounced Autocomplete (300 ms)"| ExpressGW["Express API Gateway"]
    ExpressGW -->|"Zod Validate + Rate Limit"| GeoSvc["Geocoding Service"]
    GeoSvc -->|"Match Local Stops & Aliases"| PG[("PostgreSQL + PostGIS")]
    GeoSvc -->|"Merge OSM Places"| ExtInt["External Integration Layer"]
    ExtInt -->|"Cached / Biased Request"| Photon["Photon / Nominatim"]

    ReactUI -->|"2. Submit A-to-B Journey"| ExpressGW
    ExpressGW --> JourneySvc["Journey Service"]
    JourneySvc -->|"Origin/Dest Access Stops (ST_DWithin)"| StopSvc["Stop Service"]
    StopSvc --> PG
    JourneySvc -->|"Active Service IDs + Timetable Graph"| SchedSvc["Schedule Service"]
    SchedSvc --> PG
    JourneySvc -->|"Run In-Memory RAPTOR (0-2 Transfers)"| RAPTOR["RAPTOR Engine"]
    JourneySvc -->|"Refine Walk Legs"| RoutingSvc["Routing Service"]
    RoutingSvc -->|"Quota-Checked Walk Path or Fallback"| ExtInt
    ExtInt -->|"Optional Foot Geometry"| ORS["HeiGIT ORS API"]

    JourneySvc -->|"Ranked Itineraries + Provenance Badges"| ReactUI
    ReactUI -->|"Render Legs, Walk Steps & Vector Map"| MapLibre["MapLibre GL + OpenFreeMap"]
```

### 1.2 Step-by-Step: How Data Travels From User Search Input to Final UI Result

Tracing a real Chennai commuter query—for example, planning a bus trip from **`"T. Nagar"`** to **`"Tidel Park"`**:

1. **Client Input & Debounce (React):**
   - As the commuter types `"T. Nag"` into the Origin box, React debounces keystrokes for `300 ms` and checks `localStorage` recent stops first.
   - The typed query `GET /api/v1/geocode/autocomplete?city=chennai&q=T.%20Nag` is sent over HTTPS via TanStack Query.
2. **Gateway & Input Validation (Express):**
   - Express assigns a unique `X-Request-Id`, applies IP rate limiting, and validates query params against a Zod schema (`q` length `2..100`, `city` in active City Packs).
3. **Hybrid Place + Stop Resolution (Geocoding Service + Stop Service):**
   - `Geocoding Service` queries two sources in parallel:
     - **PostgreSQL/PostGIS (`Stop Service`)**: trigram/alias lookup against `5,580+` verified Chennai stops (resolving `T. Nagar Bus Terminus`, `Panagal Park`, etc. in `< 10 ms`).
     - **LRU Cache → Photon Adapter** (for non-stop landmarks/roads like `"Tidel Park"` or `"Gopathi Narayanaswami Road"`), biased toward Chennai's centroid (`13.0827, 80.2707`).
   - Merged results return to React with `source_type` (`"transit_stop"` vs. `"osm_place"`).
4. **Journey Request Submission:**
   - The user selects Origin `(13.0386, 80.2336)` and Destination `(12.9896, 80.2485)` and taps **"Find Buses"** (`POST /api/v1/journeys/plan` or `GET /api/v1/journeys/plan`).
5. **Candidate Access & Egress Stops (PostGIS):**
   - `Stop Service` executes `ST_DWithin(geom, origin_point, 800)` and `ST_DWithin(geom, dest_point, 800)` in PostGIS, returning nearby boarding/alighting stop candidates sorted by distance (`< 15 ms`).
6. **Service Calendar & RAPTOR Execution (`Schedule Service` + `Journey Service`):**
   - `Schedule Service` resolves active `service_id` values for the requested IST date/time (`Regular`, `Weekend`, etc.).
   - The in-memory **RAPTOR** engine scans direct (`0`-transfer) and `1–2`-transfer trips across preloaded Chennai `routes` and `stop_times`, enforcing a `≥ 5 min` transfer buffer + walk time.
7. **Pedestrian Leg Refinement (`Routing Service` + `External Integration Layer`):**
   - For the top 3–5 ranked itineraries, `Routing Service` requests walk polylines/durations for access, transfer, and egress legs—checking the LRU walk-leg cache first, calling **HeiGIT OpenRouteService** (`api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson`) if configured and within daily budget, or falling back cleanly to the `1.35x` Haversine walk estimator (`provenance: "estimated"`).
8. **Provenance Tagging & Response Serialization:**
   - Every bus leg is tagged `provenance: "scheduled"` (backed by `mtc-gtfs.zip` with `dataset_version` & `last_verified_at`). Every duration range and fallback walk leg is tagged `"scheduled"` or `"estimated"`. `live_tracking_available` is explicitly `false`.
9. **Frontend Rendering (React + Tailwind + MapLibre GL JS):**
   - React renders ranked itinerary cards with `Scheduled` / `Estimated` provenance badges, transfer stop instructions, leg-by-leg durations, and an explicit notice that live bus GPS is unavailable—while **MapLibre GL JS** plots the bus route stops, transfer markers, and walk legs over **OpenFreeMap** vector tiles.

---

## 2. API Communication Diagrams

### 2.1 Journey Planning & Walk-Leg Fallback Sequence

```mermaid
sequenceDiagram
    actor User
    participant Web as React Web App
    participant API as Express Gateway
    participant Journey as Journey Service
    participant DB as PostgreSQL + PostGIS
    participant Cache as LRU Cache
    participant ORS as HeiGIT ORS API

    User->>Web: Select Origin & Destination, click Find Buses
    Web->>API: GET /api/v1/journeys/plan?city=chennai&origin=...&dest=...
    API->>Journey: Validated JourneyQueryDTO
    Journey->>DB: ST_DWithin for origin & destination stops (<800m)
    DB-->>Journey: Candidate stop_ids + distances
    Journey->>Journey: Run in-memory RAPTOR (0-2 transfers, >=5m buffer)
    loop For top ranked itinerary walk legs
        Journey->>Cache: Check walk_leg(from, to)
        alt Cache Miss & ORS Budget Available
            Cache-->>Journey: Miss
            Journey->>ORS: POST /v2/directions/foot-walking/geojson
            alt ORS 200 OK
                ORS-->>Journey: GeoJSON walk geometry + duration
                Journey->>Cache: Store walk leg (TTL 24h)
            else ORS Timeout / 403 / Quota Exhausted
                ORS-->>Journey: Error / Circuit Open
                Journey->>Journey: Compute Heuristic Walk (1.35x Haversine, Estimated)
            end
        else Cache Hit
            Cache-->>Journey: Cached walk geometry
        end
    end
    Journey-->>API: Ranked Itineraries + Provenance Metadata
    API-->>Web: 200 OK (application/json)
    Web-->>User: Render Itinerary Cards & MapLibre Overlays
```

### 2.2 Capability-Gated Live Vehicle Tracking Sequence

```mermaid
sequenceDiagram
    actor User
    participant Web as React Web App
    participant API as Express Gateway
    participant Track as Tracking Service
    participant Config as City Capabilities
    participant GTFS_RT as Agency GTFS-RT Feed

    User->>Web: Open Route 21G Live View
    Web->>API: GET /api/v1/tracking/vehicles?city=chennai&routeId=8458
    API->>Track: getLiveVehicles("chennai", "8458")
    Track->>Config: Check supports_live_tracking("chennai", "MTC")
    alt Chennai MVP (supports_live_tracking == false)
        Config-->>Track: false
        Track-->>API: LiveUnavailableResult
        API-->>Web: 200 OK { live_available: false, provenance: "unavailable" }
        Web-->>User: Show "Live tracking unavailable — showing scheduled timings"
    else Future City / Verified Feed (supports_live_tracking == true)
        Config-->>Track: true + feedUrl
        Track->>GTFS_RT: Fetch VehiclePositions.pb (timeout 3s)
        alt Age <= 90s
            GTFS_RT-->>Track: Positions + timestamp
            Track-->>API: 200 OK { live_available: true, provenance: "live", age_seconds }
        else Age > 300s or Feed Error
            Track-->>API: 200 OK { live_available: false, provenance: "unavailable", fallback: "scheduled" }
        end
    end
```

---

## 3. REST API Conventions & Endpoint Catalog

### 3.1 Conventions
- **Versioning:** Path prefix `/api/v1/`.
- **Naming:** Plural nouns (`/routes`, `/stops`, `/journeys`, `/schedules`, `/tracking`).
- **Coordinates:** Query params `lat` and `lon` in WGS84 decimal degrees (`EPS:4326`).
- **Multi-City Scope:** Optional `city` parameter (defaults to `chennai`), validated against active City Packs.
- **Standard Envelope:** Every response includes `meta` (`request_id`, `city`, `dataset_version`, `last_verified_at`) and explicit `provenance` fields (`"scheduled" | "estimated" | "live" | "unavailable"`).

### 3.2 Core Endpoints

| Method | Path | Service | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Platform | DB readiness, loaded city stats, capability flags |
| `GET` | `/api/v1/cities` | Config | List active Indian cities, bounding boxes, attributions |
| `GET` | `/api/v1/routes` | Route Service | Search routes (`?city=chennai&q=21G&limit=20`) |
| `GET` | `/api/v1/routes/:routeId` | Route Service | Route details, directions (`0`/`1`), ordered stops, shape |
| `GET` | `/api/v1/stops/nearby` | Stop Service | Nearby stops (`?lat=13.0827&lon=80.2707&radius=600`) |
| `GET` | `/api/v1/stops/:stopId/departures` | Schedule Service | Upcoming departures & routes serving the stop |
| `GET` | `/api/v1/schedules/routes/:routeId` | Schedule Service | Full timetable or headway bands + first/last bus |
| `GET` | `/api/v1/journeys/plan` | Journey Service | Multi-leg A-to-B routing (`?originLat=...&originLon=...&destLat=...&destLon=...&departAt=...&maxTransfers=2`) |
| `GET` | `/api/v1/geocode/autocomplete` | Geocoding Service | Merged transit stop + OSM place search (`?q=Tambaram`) |
| `GET` | `/api/v1/geocode/reverse` | Geocoding Service | Reverse geocode map pin (`?lat=...&lon=...`) |
| `GET` | `/api/v1/tracking/vehicles` | Tracking Service | Capability-gated live bus positions (`?routeId=...`) |

---

## 4. Standard Request & Response Structures

### 4.1 Journey Plan Response Example (`200 OK`)

```json
{
  "meta": {
    "request_id": "req_9f2a4c1d",
    "city": "chennai",
    "dataset_version": "mtc-gtfs-2026-12",
    "last_verified_at": "2026-12-11T10:50:00Z",
    "live_tracking_available": false
  },
  "data": {
    "origin": { "lat": 13.0386, "lon": 80.2336, "label": "T. Nagar" },
    "destination": { "lat": 12.9896, "lon": 80.2485, "label": "Tidel Park" },
    "itineraries": [
      {
        "id": "itin_1",
        "total_duration_seconds": 2580,
        "duration_range_seconds": [2340, 3120],
        "transfers": 1,
        "provenance": "scheduled",
        "legs": [
          {
            "mode": "WALK",
            "duration_seconds": 300,
            "distance_meters": 360,
            "provenance": "estimated",
            "geometry_type": "street_routed"
          },
          {
            "mode": "BUS",
            "route_id": "18751",
            "route_short_name": "29A",
            "from_stop": { "stop_id": "495", "stop_name": "Anna Square Bus Terminus one" },
            "to_stop": { "stop_id": "2601", "stop_name": "Marina Beach" },
            "scheduled_departure": "12:08:00",
            "scheduled_arrival": "12:24:00",
            "provenance": "scheduled"
          }
        ]
      }
    ]
  }
}
```

### 4.2 Standardized Error Response (`4xx` / `5xx`)

```json
{
  "meta": {
    "request_id": "req_4b81e02f",
    "timestamp": "2026-12-11T11:05:12Z"
  },
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Query parameter 'lat' must be between -90 and 90.",
    "details": [
      { "field": "lat", "issue": "Expected number, received string" }
    ]
  }
}
```

---

## 5. Caching & Rate-Limiting Strategy

| Layer | Target | Strategy | TTL / Quota Rule |
| --- | --- | --- | --- |
| **Inbound API Rate Limit** | Express Gateway (`express-rate-limit`) | Per-IP sliding window | `120 req/min` standard endpoints; `30 req/min` on `/geocode/*` and `/journeys/plan` |
| **HTTP Cache Headers** | Routes, Stops, Static Schedules | `Cache-Control: public, max-age=300` + `ETag` based on `dataset_version` | Instant CDN/browser revalidation on GTFS update |
| **In-Memory LRU Cache** | Geocode & Walk Leg Results | `lru-cache` (keyed by normalized query / rounded 4-decimal coords) | Geocode: `24h` (max 10k keys); Walk legs: `24h` (max 10k keys) |
| **Outbound Nominatim Limiter** | `NominatimAdapter` | Single-process async mutex queue | Strictly **≥ 1,050 ms** spacing (`< 1 RPS`), prevents IP bans |
| **Outbound ORS Budgeter** | `OpenRouteServiceAdapter` | Daily UTC counter (`2,000` dirs/day) | At 90% daily budget (`1,800`), switches non-critical walk legs to heuristic fallback automatically |

---

## 6. Logging & Error Handling

### 6.1 Structured Logging (`Pino`)
- JSON logs emitted to `stdout` with: `timestamp`, `level`, `request_id`, `method`, `path`, `city`, `status_code`, `duration_ms`, `upstream_provider`, and `cache_hit`.
- **Privacy Rule (`NFR-017`):** Exact user `lat/lon` coordinates are **truncated to 2 decimal places (`~1.1 km`)** or omitted from persistent request logs. Never log API keys or Authorization headers.

### 6.2 Centralized Error Handling & Resilience
- **Domain Error Hierarchy:** `ValidationError (400)`, `NotFoundError (404)`, `RateLimitError (429)`, `UpstreamTimeoutError (504)`, `FeatureUnavailableError (501)`.
- **Central Express Error Middleware:** Catches synchronous and async errors (`express-async-errors` or Express 5 native), logs stack traces internally on `5xx`, and returns sanitized JSON error envelopes externally.
- **Circuit Breakers (`3 s` timeout):** Every `External API Integration Service` adapter tracks consecutive upstream failures (`5` failures in `60 s` → `OPEN` for `60 s`). While `OPEN`, `Routing Service` degrades to heuristic walk estimation and `Tracking Service` degrades to `live_available: false`—keeping route search, nearby stops, and schedules **100% operational**.
