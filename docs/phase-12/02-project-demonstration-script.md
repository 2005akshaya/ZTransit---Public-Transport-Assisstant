# ZTransit Phase 12: Final Project Demonstration Script (5–7 Minutes)

**Target Duration:** 6 minutes (with time cues for a crisp 5–7 minute evaluation walkthrough)
**Setup Before Starting:**
- PostgreSQL/PostGIS (`ztransit-postgis`) running with `mtc-gtfs-0.1` loaded (`4,611` routes, `5,580` stops, `47,047` trips).
- Backend running (`npm run dev:api` or `node apps/api/dist/server.js` on port `3000`).
- Frontend running (`npm run dev:web` or `vite preview` on port `5173`).
- Postman open with `ZTransit-API.postman_collection.json` and `ZTransit-Local.postman_environment.json`.

---

## 0:00 – 0:45 | 1. Introduction & 2. Problem Statement
**Talking Points:**
- *"Hello everyone, I'm presenting **ZTransit**, a public transport assistant built for Chennai as part of the Z3Connect internship assignment, and designed to scale to other Indian cities via multi-city GTFS partitioning."*
- **Problem:** Commuters in Indian cities like Chennai face fragmented bus information — route numbers, stop locations, transfer points, and realistic schedules are scattered or missing, while many apps either hallucinate bus timings or label static schedules as "live tracking."
- **Goal:** Build an honest, data-verified assistant for route search, nearby stop discovery, multi-modal journey planning, schedule inspection, and capability-gated live tracking.

## 0:45 – 1:30 | 3. Why We Selected the Technology Stack
**Talking Points:**
- **Frontend (`React 18 + TypeScript + Tailwind CSS + MapLibre GL`):** Type-safe UI shared with backend DTOs (`@ztransit/shared`), mobile-first responsive layout, and vector-tile mapping via OpenFreeMap without proprietary map-key lock-in.
- **Backend (`Node.js + Express + TypeScript`):** Modular monolith (`routes`, `stops`, `journey`, `schedules`, `geocoding`, `routing`, `tracking`, `health`) — easy to reason about, fast JSON I/O, and zero microservice overhead.
- **Database (`PostgreSQL 16 + PostGIS 3.4`):** Relational integrity for GTFS schedules plus `GEOGRAPHY(POINT, 4326)` and `GiST` spatial indexes (`ST_DWithin`, `ST_Distance`) for accurate meter-level nearby stop discovery.

## 1:30 – 2:15 | 4. API Research & 5. Genuine Third-Party Integrations
**Screen:** Show `docs/phase-11/01-api-integrations-documentation.md` or live `/api/geocoding/search`.
**Talking Points:**
- We evaluated official and open providers (Phase 2) and validated them with real HTTP calls in Phase 3 before writing app code.
- **Geocoding:** Primary **Photon** (autocomplete) + **Nominatim** (authoritative search/reverse geocoding with mandatory `ZTRANSIT_USER_AGENT` and 1 req/sec rate limiting), bounded to Chennai's bounding box.
- **Map Tiles:** **OpenFreeMap** Liberty vector style (zero API key, zero tile quota).
- **Walking Directions:** **HeiGIT OpenRouteService** (`foot-walking`, 2,000 req/day free tier) with automatic transparent fallback (`provenance: "estimated"`) when `ORS_API_KEY` is absent or quota is reached.
- **Transit Data:** Verified `mtc-gtfs-0.1` dataset (`ungalsoththu/ChennaiGTFS`) — no official public MTC GTFS-Realtime vehicle feed exists, so live tracking is explicitly gated off rather than faked.

## 2:15 – 3:00 | 6. Backend API Communication & 7. Journey Search Demo
**Screen:** Open ZTransit Home / Journey Search page (`http://localhost:5173`).
**Action & Talking Points:**
- Type *"Adyar"* in Origin (showing live Photon/Nominatim autocomplete) and *"Chennai Central"* in Destination, then click **Search Journeys**.
- Show the results:
  - Direct and transfer bus options (with route numbers, boarding/alighting stops, intermediate stop count, scheduled departure/arrival times, walking distance, and total duration).
  - Switch sorting between **Fastest**, **Fewest Transfers**, and **Least Walking** — powered by our **RAPTOR** (Round-Based Public Transit Router) engine.
  - Point out the explicit data provenance badge (**"Scheduled GTFS"** vs. **"Estimated"**) and `service_date` awareness.

## 3:00 – 3:45 | 8. Map & Route Demonstration
**Screen:** Click a journey or open **Map** / **Nearby Stops** / **Route Details**.
**Action & Talking Points:**
- Show the **OpenFreeMap** interactive map with origin/destination markers, nearby stops (`ST_DWithin` PostGIS query), and directional route patterns (`route_patterns` ordered stop sequences).
- Open **Live Tracking** page: point out the honest **"Live Tracking Unavailable for Chennai"** banner (`live_available: false`, `provenance: "unavailable"`) — zero simulated GPS dots.

## 3:45 – 4:30 | 9. Database & GTFS Data Processing
**Screen:** Show `db/migrations/001_initial_schema.sql` and `scripts/gtfs-ingest/output/mtc_validation_report.json`.
**Talking Points:**
- Every table is partitioned logically by `city_id` (`chennai`) and tracks `source_id` + `ingested_at` for multi-city expansion and data attribution.
- Our Python GTFS pipeline validates feed integrity before loading **`4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` stop_times**, and precomputes `3,934` directional `route_patterns` for fast route views and RAPTOR indexing.

## 4:30 – 5:15 | 10. Testing Through Postman & Automated Suite
**Screen:** Switch to **Postman** (`ZTransit API Testing` collection).
**Action & Talking Points:**
- Run `GET /api/health` (shows live PostGIS version, `4,611` routes, `5,580` stops, `live_vehicle_tracking_chennai: false`).
- Run `GET /api/journeys/search` and show automated Postman test assertions passing (status `200`, `X-Request-Id` header, valid `meta` and `itineraries` schema).
- Run a negative test (`GET /api/routes/invalid-id` -> `404 NOT_FOUND`) to show standardized error envelopes.
- Mention our Vitest suite: **`30/30` automated unit & integration tests passing**.

## 5:15 – 6:00 | 11. Limitations & Future Improvements
**Talking Points:**
- **Current Limitations:** No official MTC Chennai GTFS-Realtime feed; static `mtc-gtfs-0.1` snapshot requires periodic re-ingestion; `calendar.txt` service-day coverage depends on upstream feed dates; Render/free-tier 512 MB RAM is tight for in-memory `stop_times`.
- **Future Enhancements:** Plug in an official GTFS-RT adapter once MTC publishes vehicle positions (our `TrackingService` capability gate is ready), onboard Bengaluru/Hyderabad/Delhi GTFS feeds using the existing `city_id` schema, add Redis caching for horizontal scaling, and optimize RAPTOR memory footprint with compact typed arrays.
- *"Thank you — I'm happy to answer any questions!"*
