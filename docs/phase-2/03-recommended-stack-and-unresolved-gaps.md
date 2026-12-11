# 3. Recommended API Stack, Selection Justification & Unresolved Gaps

**Version:** 1.0  
**Design Goal:** Smallest practical, zero-fabrication, open-source-first stack capable of delivering all verifiable MVP features for Chennai while remaining ready for multi-city expansion and optional live telemetry.

---

## 1. Recommended Minimum Viable API & Data Stack (MVP)

Rather than paying for proprietary APIs that still cannot supply route stop directories or complete bus schedules (such as Google Maps Platform) or violating community usage bans (such as OSM Standard Tiles or public Nominatim autocomplete), ZTransit should adopt a **4-component open-source-first stack** plus an **internal PostGIS/GTFS core**:

| Role in Architecture | Selected Provider / Component | Type | Cost |
| --- | --- | --- | --- |
| **1. Transit Data Discovery & Validation** | **Mobility Database API** + **Verified Chennai Static GTFS Bundle** (from CUMTA / audited `ChennaiGTFS` / curated GTFS) | External Catalog + Local GTFS Ingestion | **Free** |
| **2. Geospatial Pedestrian & Stop Baseline** | **OpenStreetMap (Geofabrik India/South-Zone `.osm.pbf`)** | Static Bulk Extract (ODbL) | **Free** |
| **3. Multimodal Routing, Schedules & Transfer Engine** | **OpenTripPlanner 2 (OTP2)** *(paired with ZTransit PostgreSQL/PostGIS index)* | Self-Hosted Open-Source Engine (LGPL) | **Free software** (VM hosting only) |
| **4. Geocoding & Autocomplete** | **Self-Hosted Photon** *(or OpenRouteService Pelias free tier for early prototype)* + **Nominatim (cached reverse-geocode fallback ≤ 1 RPS)** | Self-Hosted / Free API | **Free** |
| **5. Map Tiles & Client Rendering** | **OpenFreeMap + MapLibre GL JS** | Public Vector Tile CDN + OSS Client | **Free** |
| **6. Live Telemetry Adapter *(Conditional / Future)*** | **GTFS-RT Consumer Interface** *(disabled for Chennai MVP until genuine agency feed exists; proven via Delhi OTD in expansion)* | Pluggable Adapter | **Free** (when feed exists) |

> **Why Google Maps Platform & Overpass/Public Tiles Are Excluded from MVP Core:**
> - **Google Maps Platform** cannot return route stop sequences ("all stops on 21G"), full timetable tables, or raw live vehicle coordinates; forbids caching; forbids drawing results on OSM maps; and requires credit-card billing.
> - **OSM Standard Tile Layer & Public Overpass** explicitly prohibit commercial/production app traffic and block heavy users without notice.

---

## 2. Detailed API Selection Justification

### Component 1: Mobility Database API + Audited Static GTFS
- **Why selected:** Provides standardized automated discovery, dataset version URLs, and Canonical GTFS Validator reports across cities without writing custom scrapers per city.
- **Features supported:** Route search (`F-01`), directional stop lists (`F-02`), schedules & first/last bus (`F-05`), and multi-city ingestion (`F-08`, `F-11`).
- **What data it provides:** Feed metadata, direct `.zip` GTFS download links, date validity bounds, and validation error summaries (`stops`, `routes`, `trips`, `stop_times`, `frequencies`, `shapes`).
- **What it cannot provide:** It does **not** run live user queries, compute A-to-B itineraries, or guarantee that an upstream Chennai agency has published a fresh GTFS file or live GPS feed.
- **Is a free account sufficient?** **Yes.** Free API token + Apache 2.0 / CC0 metadata.
- **What happens if unavailable:** Zero runtime impact on end users—ZTransit ingests GTFS bundles offline/scheduled via CI into PostgreSQL/PostGIS and OTP2, retaining the last validated dataset snapshot.

### Component 2: OpenStreetMap (Geofabrik `.osm.pbf`)
- **Why selected:** Legal, production-safe way to consume OSM pedestrian walkways and Chennai street/stop topology without violating public Overpass API limits.
- **Features supported:** Walking access/egress in A-to-B planning (`F-04`), transfer walk times (`F-06`), and nearby stop cross-referencing (`F-03`).
- **What data it provides:** Road, footpath, crossing geometry, and community-mapped `highway=bus_stop` nodes across Tamil Nadu / India.
- **What it cannot provide:** Authoritative bus timetables, headways, service calendars, or live vehicle telemetry.
- **Is a free account sufficient?** **Yes.** No account or API key needed.
- **What happens if unavailable:** Geofabrik is queried only during offline graph builds (weekly/monthly); existing local `.osm.pbf` snapshots keep ZTransit running uninterrupted.

### Component 3: OpenTripPlanner 2 (OTP2) + PostGIS
- **Why selected:** OpenRouteService and Nominatim **cannot route public transit schedules**. OTP2 natively solves time-dependent multi-leg bus routing, walking transfers, minimum transfer buffers, and GraphQL schedule/stop queries out of the box—and accepts GTFS-RT seamlessly when available.
- **Features supported:** A-to-B journey planning (`F-04`), transfer & duration calculation (`F-06`), schedule/upcoming departures (`F-05`), and nearby stop queries (via PostGIS spatial index, `F-03`).
- **What data it provides:** Computed itineraries, walk + transit leg breakdowns, transfer wait times, and stop departure schedules grounded strictly in verified GTFS.
- **What it cannot provide:** Does not invent schedules or live bus locations; output accuracy equals the quality of the ingested GTFS.
- **Is a free account sufficient?** **Yes.** Open-source LGPL; runs on a single modest backend VM for Chennai.
- **What happens if unavailable:** Because OTP2 is self-hosted by ZTransit, there is no third-party API outage risk. If the OTP2 container restarts/fails during routing, PostGIS still serves route search, nearby stops, and static schedule lookups independently.

### Component 4: Self-Hosted Photon (with OpenRouteService Free Tier Option for Prototyping)
- **Why selected:** Public Nominatim strictly bans search-as-you-type autocomplete (`1 RPS` cap). Self-hosted **Photon** (indexed on a compact South India `.osm.pbf` extract) delivers fast, typo-tolerant `lat/lon`-biased Chennai landmark autocomplete with zero rate limits. *(During early internship prototyping before deploying Photon, **OpenRouteService `/geocode/autocomplete`** provides 1,000 free requests/day legally with commercial permission).*
- **Features supported:** Origin/destination place search (`F-04`), area search for manual stop discovery (`F-03`), and reverse geocoding for dropped map pins.
- **What data it provides:** Coordinates (`lat`, `lon`), locality/street labels, and POI matches in Chennai.
- **What it cannot provide:** Bus route numbers or transit timetables (bus stop/route autocomplete is served directly from ZTransit's PostgreSQL trigram/alias index).
- **Is a free account sufficient?** **Yes** (ORS free key for early prototype: 1,000 geocodes/day; self-hosted Photon is completely free of API quotas).
- **What happens if unavailable:** Users can still drop a pin directly on the map and search all verified bus stops and routes directly from ZTransit's local database.

### Component 5: OpenFreeMap + MapLibre GL JS
- **Why selected:** Avoids the OSM Standard Tile Server commercial ban and avoids MapTiler/Google Maps usage-billing ceilings while delivering crisp, customizable vector maps.
- **Features supported:** Interactive route maps (`F-02`), nearby stops map (`F-03`), and journey leg visualization (`F-04`).
- **What data it provides:** Visual street, building, water, rail, and neighborhood vector base maps for Chennai and all Indian cities.
- **What it cannot provide:** Bus routes, stops, schedules, or live buses (rendered as ZTransit GeoJSON overlays from our own backend).
- **Is a free account sufficient?** **Yes.** Requires no account or API key, with unlimited map views on public CDN.
- **What happens if unavailable:** Client gracefully degrades to list-first views (ordered stop lists, walking distances, turn/transfer cards), or swaps tile style URL to MapTiler free tier / self-hosted PMTiles with a 1-line config change.

### Component 6: GTFS-RT Adapter (Strictly Data-Gated / Phase 2+)
- **Why selected:** Decouples live vehicle ingestion from core MVP so ZTransit supports live tracking *only* where genuine feeds exist (e.g., Delhi OTD for expansion, or Chennai MTC if official telemetry opens later).
- **Features supported:** Live bus map markers (`F-15`) and telemetry ETAs (`F-16`).
- **What data it provides:** Real-time vehicle lat/lon, bearing, trip ID, and timestamp (`VehiclePositions.pb` / `TripUpdates.pb`).
- **What it cannot provide:** Cannot fabricate live data where an agency provides none.
- **What happens if unavailable / stale:** Circuit breaker isolates feed; telemetry > 90s marks `Stale`; > 300s hides live pins and falls back cleanly to Tier 1 `Scheduled` / Tier 2 `Estimated` views.

---

## 3. Unresolved Data Availability Questions (Pre-Implementation Audit Checklist)

Before Phase 3 architecture lock-in and Chennai dataset ingestion, the following unresolved questions **must** be answered empirically:

1. **Chennai Static GTFS Currency & Completeness:**
   - What is the exact service-date validity, route count, and timetable quality (`stop_times.txt` vs. placeholder `00:00:15` timestamps) of the Chennai feeds currently listed on **Mobility Database** (e.g., `mdb-3360`) and **CUMTA / `ChennaiGTFS`** mirrors?
2. **Commercial & Redistribution Licensing of MTC / CUMTA Feeds:**
   - Do CUMTA's released GTFS files and community mirrors carry an explicit open license permitting public web/mobile redistribution by a third-party student/internship or commercial product? If not, formal written permission or scoped open-data sourcing is needed.
3. **Official Live Tracking Access for MTC Chennai:**
   - Does MTC or CUMTA offer any documented, authorized developer program or GTFS-RT endpoint for live bus positions, or are endpoints like `mtcbusits.in` strictly private internal app backends? *(Default assumption remains **No public live API** until written/official documentation confirms otherwise.)*
4. **Directional Stop Pair Accuracy in Chennai:**
   - In existing Chennai GTFS/OSM datasets, are opposite-side arterial stops (e.g., along Anna Salai, OMR, GST Road) mapped as distinct directional `stop_id` entries with accurate coordinates, or collapsed into single centroids?
5. **Frequency vs. Exact Timetable Representation:**
   - For MTC buses, how many routes have verified minute-by-minute departure schedules versus approximate headway bands (`frequencies.txt`), and how should gaps be labeled under Tier 1 (`Scheduled`) vs. Tier 2 (`Estimated`)?
6. **Multimodal Scope Decision (Phase 3 Readiness):**
   - Should the Chennai database store only MTC bus routes in MVP while keeping CMRL Metro & Southern Railway Suburban feeds cleanly partitioned by `agency_id` for Phase 3 activation?
