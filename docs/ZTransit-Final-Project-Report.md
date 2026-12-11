# ZTransit – Public Transport Assistant
## Final Internship Project Report (Z3Connect Product Development Assignment)

**Initial Target City:** Chennai, Tamil Nadu, India *(designed for multi-city expansion across India)*  
**Repository:** `ZTransit - Public Transport Assisstant`  
**Frontend Deployment:** Vercel (`apps/web`)  
**Backend Deployment:** Render (`apps/api`)  
**Database:** PostgreSQL 16 + PostGIS 3.4 (`mtc-gtfs-0.1`)

---

## 1. Executive Summary & Assignment Alignment

**ZTransit** is a full-stack public transport assistant built to help commuters in Chennai search bus routes, discover nearby stops, inspect scheduled timetables, calculate multi-transfer bus journeys, and view interactive route/stop maps — while strictly distinguishing **verified scheduled GTFS data**, **estimated walking segments**, and **live vehicle tracking availability**.

In alignment with the Z3Connect assignment requirements:
- **API-First Engineering:** Third-party APIs were researched, compared on free-tier quotas/licensing, and validated with live HTTP requests in a standalone Proof of Concept (`poc/`) before writing application code.
- **Genuine Functional Integrations:** External APIs (Nominatim, Photon, OpenRouteService, OpenFreeMap) communicate directly with our backend/frontend to power real user features — never mocked or hardcoded as real transport data.
- **Data Honesty:** Because Metropolitan Transport Corporation (MTC) Chennai does not publish an open, verified GTFS-Realtime vehicle feed, live tracking is explicitly capability-gated (`live_available: false`, `provenance: "unavailable"`) rather than simulated with fake GPS coordinates.

---

## 2. Technology Stack & Justification

### 2.1 Frontend: React 18 + TypeScript + Tailwind CSS + MapLibre GL (`apps/web`)
- **Why React 18 + Vite:** Component-driven UI for multi-screen transit workflows (Home, Journey Search, Journey Results, Route Details, Nearby Stops, Map, Schedule Details, Live Tracking) with fast builds and static CDN deployment on Vercel/Cloudflare Pages.
- **Why TypeScript + `@ztransit/shared`:** Frontend and backend share exact TypeScript DTO contracts (`packages/shared`), eliminating API schema drift between Express responses and React components.
- **Why Tailwind CSS:** Rapid, consistent, mobile-first responsive styling with accessible loading, empty, and error states.
- **Why MapLibre GL + OpenFreeMap:** Open-source WebGL vector map rendering with zero proprietary API key lock-in or per-load tile billing.

### 2.2 Backend: Node.js + Express.js + TypeScript (`apps/api`)
- **Why Node.js + Express.js:** Non-blocking I/O is well-suited for concurrent HTTP calls to PostgreSQL and external geocoding/routing APIs, with a mature security/middleware ecosystem (`helmet`, `cors`, `express-rate-limit`, `pino-http`, `zod`, `lru-cache`).
- **Why TypeScript:** Strong compile-time guarantees across external API response adapters, Zod request validation, and the RAPTOR journey routing engine.

### 2.3 Database: PostgreSQL 16 + PostGIS 3.4 + `pg_trgm` (`db/`)
- **Why PostgreSQL:** Enforces strict relational integrity across GTFS entities (`agencies`, `routes`, `stops`, `trips`, `stop_times`, `calendars`, `calendar_dates`) and handles `1.36M+` `stop_times` rows cleanly.
- **Why PostGIS (`GEOGRAPHY(POINT, 4326)` + `GiST` index):** Models Earth's curvature in meters. Queries like `GET /api/stops/nearby` use `ST_DWithin` and `ST_Distance` to find and sort nearby bus stops within `600m` in milliseconds without full-table scans.
- **Why `pg_trgm`:** Enables fast case-insensitive partial text search on bus route numbers and stop names (e.g., `21G`, `Adyar`, `Central`).

### 2.4 Data Engineering, Testing & DevOps
- **Python 3.11 + `psycopg` (`scripts/gtfs-ingest/`):** Validates and bulk-ingests GTFS `.zip` feeds into PostgreSQL and precomputes directional `route_patterns`.
- **Vitest + Supertest (`apps/api/tests/`):** Automated unit and live PostGIS/OSM integration testing (`30/30` passing).
- **Postman (`postman/`):** Importable `ZTransit API Testing` collection with automated status and schema assertions.
- **Docker (`apps/api/Dockerfile`, `docker-compose.yml`):** Reproducible local and cloud container builds.

---

## 3. System Architecture & Justification

### 3.1 Architecture Style: Modular Monolith
We deliberately chose a **Modular Monolith** over microservices:
- **Why:** For a single-team transit application backed by one primary PostGIS database and a single in-memory RAPTOR timetable snapshot, microservices would introduce unnecessary network hops, distributed tracing overhead, and deployment complexity.
- **Modularity Inside the Monolith:** The backend (`apps/api/src/modules/`) is cleanly partitioned into 8 domain modules (`health`, `routes`, `stops`, `journey`, `schedules`, `geocoding`, `routing`, `tracking`), each following a strict **`Router -> Controller -> Service -> Repository`** layering, plus a dedicated `integrations/` layer for third-party APIs.

### 3.2 System Architecture Diagram

```mermaid
flowchart LR
  User["Commuter Browser"] --> Web["React + Vite + MapLibre GL\n(Vercel)"]
  Web -->|"HTTPS REST (/api/*)"| API["Express.js Modular Monolith\n(Render)"]
  Web -->|"Vector Tiles (No Key)"| OFM["OpenFreeMap"]

  subgraph Backend["Backend Modules (apps/api)"]
    MW["Helmet + CORS + RateLimit + Pino + Zod"]
    Svc["Domain Services\n(Routes, Stops, Schedules, Journey/RAPTOR, Tracking)"]
    Ext["Integration Adapters\n(Retry, Timeout, Cache, Fallback)"]
    MW --> Svc --> Ext
  end

  API --> Backend
  Svc -->|"SQL / PostGIS (SSL)"| DB[("PostgreSQL 16 + PostGIS 3.4\n4,611 Routes | 5,580 Stops")]
  Ext -->|"1 req/s + User-Agent"| Nom["OSM Nominatim"]
  Ext -->|"Autocomplete"| Pho["Komoot Photon"]
  Ext -->|"ORS_API_KEY (2,000/day)"| ORS["HeiGIT OpenRouteService"]
```

### 3.3 Request-to-Response Data Flow (Example: Journey Search)
1. User enters Origin (*"Adyar"*) and Destination (*"Central"*) in React; `LocationInput` calls `/api/geocoding/search` (backed by Photon with Nominatim fallback and `lru-cache`).
2. Frontend submits `GET /api/journeys/search?city=chennai&originQuery=Adyar&destQuery=Central`.
3. Express middleware attaches `X-Request-Id`, checks `express-rate-limit`, and validates query parameters via `zod`.
4. `JourneyService` resolves coordinates, identifies nearby candidate boarding/alighting stops via PostGIS/snapshot proximity, and runs the **RAPTOR** engine across active trips for `service_date`.
5. Walking legs use HeiGIT OpenRouteService (when `ORS_API_KEY` is configured and within daily quota) or fall back transparently to Haversine detour estimates (`provenance: "estimated"`).
6. JSON response returns ranked itineraries (**Fastest**, **Fewest Transfers**, **Least Walking**) with explicit `provenance`, `service_date`, and `live_tracking_available: false`.

---

## 4. API Research, Selection & Genuine Third-Party Integrations

Following the assignment rule to research free APIs before selecting paid providers, we evaluated Google Maps Platform, OpenStreetMap, Nominatim, Photon, OpenRouteService, Mobility Database, and MTC Chennai sources in Phase 2, then validated them with live requests in Phase 3 (`poc/`).

| Capability | Selected Provider | Auth & Free Limits | Why Selected | Fallback / Resilience |
|---|---|---|---|---|
| **Geocoding & Reverse Geocoding** | **Nominatim** (OSM) + **Photon** (Komoot) | No API key; requires descriptive `User-Agent`; Nominatim max `1 req/s` | 100% free, ODbL open data, accurate Chennai locality coverage | `lru-cache` + outbound throttling; Photon failure falls back automatically to Nominatim |
| **Walking Directions** | **HeiGIT OpenRouteService** (`foot-walking`) | Free API key (`ORS_API_KEY`); `2,000` req/day | Real pedestrian street-network distances & durations | Server-side key protection; if unset or quota exceeded, falls back cleanly to heuristic walk estimates |
| **Interactive Map Tiles** | **OpenFreeMap** | No API key; free community vector tiles | Zero billing risk, crisp vector rendering in MapLibre GL | Standard tile error handling in MapLibre |
| **Transit Schedules & Stops** | **Static GTFS** (`mtc-gtfs-0.1`) | Open dataset imported into PostGIS | Complete Chennai bus network with stop coordinates & stop times | Multi-city `city_id` schema ready for new city feeds |
| **Live Vehicle Tracking** | **Capability-Gated** (`TrackingService`) | N/A | No verified public MTC Chennai GTFS-RT feed exists | Returns honest `live_available: false` (`provenance: "unavailable"`) — ready for future GTFS-RT URL |

All external calls pass through a shared resilient HTTP wrapper (`fetchWithRetry`) enforcing a `5000 ms` `AbortController` timeout, up to `2` controlled retries on transient `429`/`5xx` errors, and Zod validation of upstream JSON.

---

## 5. Datasets Used & Justification

### 5.1 Selected Dataset: `mtc-gtfs-0.1` (`ungalsoththu/ChennaiGTFS`)
- **Why GTFS:** General Transit Feed Specification (GTFS) is the global industry standard for public transit schedules, allowing ZTransit's ingestion pipeline (`scripts/gtfs-ingest/import_gtfs.py`) and database schema to support Chennai today and onboard other Indian cities (e.g., Bengaluru BMTC, Delhi DTC, Hyderabad TSRTC) without schema changes.
- **Why This Specific Chennai Feed:** Verified public MTC Chennai static GTFS archive containing real route numbers, stop coordinates, trip sequences, and service calendars.
- **Verified Loaded Dataset Metrics (`ztransit` PostgreSQL/PostGIS DB, 444 MB):**
  - **Routes:** `4,611`
  - **Stops:** `5,580`
  - **Trips:** `47,047`
  - **Stop Times:** `1,360,443`
  - **Precomputed Directional Route Patterns (`route_patterns`):** `3,934`

### 5.2 Data Integrity & Attribution
- Every database row records `city_id`, `source_id`, and `ingested_at` for multi-city isolation and data freshness transparency.
- No synthetic bus routes or invented departure times are generated.

---

## 6. Core Algorithms & Engineering Highlights

1. **RAPTOR Journey Calculation Engine (`apps/api/src/modules/journey/`):**
   - Operates in rounds directly on transit route patterns and timetable arrays (`Int32Array` for `arrival_secs`/`departure_secs`): Round 0 = initial walk, Round 1 = direct buses, Round 2+ = transfer journeys using precomputed `<= 250m` PostGIS stop-to-stop transfer edges.
   - Chosen over plain road Dijkstra because transit routing is inherently time-dependent and transfer-count-driven.
   - Respects active `service_id` operating days (`calendars` + `calendar_dates`) and supports both `departTime` and `arriveTime` modes plus 3 ranking criteria (**Fastest**, **Fewest Transfers**, **Least Walking**).
2. **Precomputed `route_patterns`:** Scanning `1.36M` `stop_times` rows on every route-detail click would be slow; precomputing `3,934` canonical directional stop sequences makes `/api/routes/:id` return in milliseconds.
3. **Production Hardening:** `helmet()`, `CORS_ORIGIN` allowlisting, `express-rate-limit`, `zod` input validation, parameterized SQL (`$1, $2`), `pino` structured logging with header/key redaction, automatic SSL (`rejectUnauthorized: false`) for cloud PostgreSQL, and `60s` snapshot query timeouts.

---

## 7. Testing, Verification & Deliverables Checklist

### 7.1 Automated & Manual Verification
- **TypeScript Compilation (`npm run typecheck`):** `0` errors across `@ztransit/shared`, `@ztransit/api`, and `@ztransit/web`.
- **Production Builds (`build:api`, `build:web`):** Both backend TypeScript compilation and Vite production bundle succeed cleanly.
- **Automated Test Suite (`npm run test:api`):** **`30 / 30` tests passing across 5 test files**:
  - `tests/unit/raptor-engine.test.ts` (`6/6`)
  - `tests/unit/adapters-and-validation.test.ts` (`5/5`)
  - `tests/unit/external-apis.test.ts` (`6/6` — including live Nominatim/Photon parsing & fallback)
  - `tests/unit/tracking-and-geo.test.ts` (`3/3`)
  - `tests/integration/endpoints.test.ts` (`10/10` — live PostgreSQL/PostGIS + Express REST endpoints)
- **Postman Collection:** [ZTransit-API.postman_collection.json](file:///d:/ZTransit/postman/ZTransit-API.postman_collection.json) + [ZTransit-Local.postman_environment.json](file:///d:/ZTransit/postman/ZTransit-Local.postman_environment.json) covering health, routes, nearby stops, journeys, schedules, geocoding, tracking, and negative `400`/`404` tests.

### 7.2 Assignment Deliverables Mapping

| Assignment Deliverable | Status | Repository Artifact |
|---|---|---|
| **Working Application** | Complete & Deployed (Vercel + Render + Cloud PostGIS) | `apps/web/`, `apps/api/`, `db/` |
| **GitHub Repository** | Complete on `main` | [README.md](file:///d:/ZTransit/README.md), `.gitignore` |
| **API Integration Documentation** | Complete | [01-api-integrations-documentation.md](file:///d:/ZTransit/docs/phase-11/01-api-integrations-documentation.md) |
| **Postman Testing Collection** | Complete | [ZTransit-API.postman_collection.json](file:///d:/ZTransit/postman/ZTransit-API.postman_collection.json) |
| **Project Demonstration & Prep** | Complete | [02-project-demonstration-script.md](file:///d:/ZTransit/docs/phase-12/02-project-demonstration-script.md), [03-technical-interview-qa.md](file:///d:/ZTransit/docs/phase-12/03-technical-interview-qa.md) |

---

## 8. Known Limitations & Future Enhancements

- **Live Vehicle Tracking (`Chennai`):** Currently returns `live_available: false` because no official public MTC GTFS-Realtime feed exists; `TrackingService` is ready to consume a GTFS-RT Protobuf feed when available.
- **Free-Tier Hosting Constraints:** Render's free web service spins down after 15 minutes of inactivity (~30–60s cold start), and Render's free PostgreSQL (`1 GB`) expires after 30 days.
- **Future Enhancements:** Add official GTFS-RT vehicle feeds, onboard additional Indian cities (Bengaluru, Hyderabad, Delhi) via the existing `city_id` schema, and add Redis caching for multi-instance horizontal scaling.
