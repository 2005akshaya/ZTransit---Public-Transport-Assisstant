# 3. Security, Deployment, Scalability & Architecture Decision Records

**Version:** 1.0  
**Scope:** Chennai MVP Deployment + Pan-India Multi-City Scaling

---

## 1. Security Architecture

### 1.1 API Key & Credential Isolation (Backend-for-Frontend Pattern)
- **Zero Client Secrets:** The React frontend **never** holds `ORS_API_KEY`, `MOBILITY_DB_REFRESH_TOKEN`, database credentials, or agency GTFS-RT keys. All authenticated third-party calls are proxied strictly through `modules/integrations/` on the Node.js backend.
- **Startup Environment Validation (`Zod`):** `src/config/env.ts` validates required env vars (`DATABASE_URL`, `NODE_ENV`, `PORT`, `ZTRANSIT_USER_AGENT`) at boot and fails fast on misconfiguration, while treating optional keys (`ORS_API_KEY`) as capability toggles.
- **Secret Storage:** `.env` files are `.gitignore`d locally; production secrets live in platform secret stores (GitHub Actions Secrets / Render / Railway / Cloud Run Secret Manager).

### 1.2 Application & Transport Security
| Control | Implementation | Purpose |
| --- | --- | --- |
| **Transport Encryption** | HTTPS/TLS termination at reverse proxy (Caddy/Nginx/Cloud LB) | Protects commuter queries & location coordinates in transit. |
| **Security Headers** | `helmet()` middleware (CSP, `X-Content-Type-Options`, HSTS) | Prevents XSS, clickjacking, and MIME sniffing. |
| **Strict CORS** | Allowlist restricted to ZTransit frontend origin(s) | Blocks unauthorized cross-site API scraping. |
| **Input Validation** | `Zod` schema validation on all `params`, `query`, and `body` inputs | Rejects malformed coordinates, SQLi payloads, and oversized search strings (`400 Bad Request`). |
| **SQL Injection Prevention** | Parameterized `$1, $2` queries via `pg` repository layer | Eliminates dynamic SQL string interpolation. |
| **Location Privacy (`NFR-017`)** | Truncate `lat/lon` in Pino logs; zero server-side trip history persistence | Protects commuter movement privacy. |
| **License & Attribution Guard** | `cities.attribution_text` served in API metadata + React footer | Ensures OSM ODbL (`© OpenStreetMap contributors`) & GTFS source compliance. |

### 1.3 Admin / Data Ingestion Access Control
- Public API routes are strictly **read-only** (`GET` / read-only `POST /journeys/plan`).
- Dataset ingestion (`scripts/gtfs-ingest`) runs out-of-band via authenticated CLI / CI job with its own DB migration role—never exposed as an unauthenticated public HTTP upload endpoint.

---

## 2. Deployment Architecture

### 2.1 Environment Topology
1. **Local Development (`docker-compose.yml`):**
   - `postgres` (`postgis/postgis:16-3.4` container)
   - `api` (Node.js 24 + `tsx watch`)
   - `web` (Vite React dev server proxying `/api` → `api:3000`)
2. **Production / Internship Demo Topology:**

```mermaid
flowchart TB
    Users["Commuters (Mobile & Desktop Browsers)"] --> CDN["Static CDN / Reverse Proxy (Nginx / Cloudflare)"]
    CDN -->|"Static React + Tailwind Bundle"| Users
    CDN -->|"/api/v1/* HTTPS"| API1["ZTransit Node.js Modular Monolith (Instance 1)"]
    CDN -->|"/api/v1/* HTTPS"| API2["ZTransit Node.js Modular Monolith (Instance N - Optional Scale)"]

    API1 --> PG[("Managed PostgreSQL + PostGIS (Primary + Daily Backups)")]
    API2 --> PG
    API1 -.->|"Optional Multi-Instance Cache"| Redis[("Redis Cache (Phase 2+)")]
    API2 -.-> Redis

    API1 --> Ext["External APIs (HeiGIT ORS, Nominatim, Photon)"]
    Users -->|"Vector Map Tiles"| OFM["OpenFreeMap CDN"]

    GH["GitHub Actions CI/CD"] -->|"1. Lint, Vitest, Supertest, Postman/Newman"| API1
    GH -->|"2. Scheduled GTFS Validation & Atomic Load"| PG
```

### 2.2 CI/CD Pipeline (`GitHub Actions`)
- **On Pull Request:** TypeScript `tsc --noEmit`, ESLint, unit + integration tests (`Vitest` + `Supertest` against ephemeral PostGIS service container), and Postman/Newman contract tests.
- **On Release / Data Refresh:** Automated GTFS validator checks coordinate bounds (`12.4–13.7° N, 79.6–80.5° E` for Chennai), monotonic `stop_times`, valid calendars, and performs an atomic table/partition swap inside a PostgreSQL transaction (`BEGIN ... COMMIT`).

---

## 3. Scalability & Multi-City Expansion Strategy

### 3.1 How ZTransit Expands Beyond Chennai With Zero Core Code Changes
Every city operates as an isolated **City Configuration Pack** (`config/cities/<city_id>.json` + `city_id` column in PostgreSQL):
- **Chennai (`chennai`)**: `timezone: "Asia/Kolkata"`, `bbox: [79.80, 12.61, 80.34, 13.49]`, `supports_live_tracking: false`.
- **Future City Example — Delhi (`delhi`)**: `bbox: [...]`, `supports_live_tracking: true`, `gtfs_rt_provider: "delhi_otd"` (using verified `otd.delhi.gov.in` feeds!).
- **Future City Example — Bengaluru (`bengaluru`) / Kochi (`kochi`) / Pune (`pune`)**: Ingested directly from validated Mobility Database / agency GTFS packages (`in-karnataka-bmtc-gtfs-2595`, `in-kerala-kochi-metro-gtfs-1209`, `in-maharashtra-pmpml-gtfs-3137`).

### 3.2 Scaling Bottlenecks & Growth Path
| Bottleneck | MVP Capacity (Chennai) | Scale Trigger | Clean Upgrade Path (No Rewrite Needed) |
| --- | --- | --- | --- |
| **Concurrent API Traffic** | Single Node.js instance (`~200–400 RPS` static/RAPTOR) | Peak-hour > 70% CPU | Horizontal auto-scaling behind Nginx/Cloud LB + shared **Redis** replacing per-process LRU cache. |
| **Multi-City RAM (RAPTOR)** | Chennai (~200 MB RAM) | > 5 large metros loaded simultaneously | Partition RAPTOR worker pools per `city_id` or delegate multi-modal rail+bus cities to an **OpenTripPlanner 2** adapter behind `JourneyService`. |
| **Geospatial Read Load** | Single PostGIS Primary | High `/stops/nearby` QPS | Add PostgreSQL Read Replica for all read-only `GET` queries. |
| **Autocomplete Throughput** | Demo Photon (`photon.komoot.io`) / local stops | Production traffic | Deploy self-hosted **Photon** container loaded with India `.osm.pbf` (`~2–4 GB RAM`). |

---

## 4. Architecture Decision Records (ADRs)

### ADR-001: Modular Monolith (Node.js + Express) Over Microservices
- **Status:** Accepted
- **Context:** ZTransit has 8 domain modules (`routes`, `stops`, `journey`, `schedules`, `geocoding`, `routing`, `tracking`, `integrations`) and is built by a small engineering/internship team.
- **Decision:** Implement all 8 modules inside a single TypeScript Modular Monolith with strict module boundaries (`src/modules/*`) rather than separate microservices.
- **Consequences:** Eliminates distributed tracing/RPC failure modes, reduces hosting cost to 1 backend service + 1 DB, shares DTO types with React, and preserves clean extraction seams if `Journey Service` or `Tracking Service` ever scales independently.

### ADR-002: PostgreSQL + PostGIS + In-Process RAPTOR Over External Transit APIs or Immediate OTP2 Cluster
- **Status:** Accepted
- **Context:** Phase 3 proved Google Maps Platform cannot expose full route stop sequences or timetables and forbids caching/OSM maps, while HeiGIT ORS does not route public transit. Meanwhile, `mtc-gtfs.zip` (`4,611` routes, `5,580` stops) fits comfortably in memory.
- **Decision:** Store and query stops/routes/schedules in PostgreSQL + PostGIS and execute A-to-B bus routing via an in-process TypeScript **RAPTOR** engine, keeping an adapter interface so **OpenTripPlanner 2** can be plugged in later for multi-modal rail+metro+bus networks.
- **Consequences:** `< 15 ms` stop/route queries and `< 100 ms` A-to-B journey computation without running a separate JVM cluster in MVP.

### ADR-003: OpenFreeMap + MapLibre GL JS Over OSM Standard Tiles & Google Maps SDK
- **Status:** Accepted
- **Context:** OSM Standard Tiles (`tile.openstreetmap.org`) explicitly ban production/commercial app usage, and Google Maps SDK requires credit-card billing and forbids non-Google overlays.
- **Decision:** Use **MapLibre GL JS** rendered against **OpenFreeMap** vector styles (`tiles.openfreemap.org/styles/liberty`), verified in Phase 3 (`200 OK`, `420.89 ms`, `CORS *`, zero API key).
- **Consequences:** Zero tile cost, clean vector rendering on mobile, and trivial fallback to MapTiler or self-hosted PMTiles via a single style URL config change.

### ADR-004: Three-Tier Provenance Contract & Capability-Gated Live Tracking
- **Status:** Accepted
- **Context:** Phase 3 confirmed **zero** verified official public GTFS-RT feeds exist for Chennai MTC.
- **Decision:** Enforce a strict `provenance` enum (`"scheduled" | "estimated" | "live" | "unavailable"`) across all backend DTOs and frontend badges. `Tracking Service` defaults `supports_live_tracking = false` for Chennai and never interpolates simulated bus pins.
- **Consequences:** Preserves commuter trust, satisfies `NFR-008`, and enables instant live tracking activation when onboarding cities with verified feeds (e.g., Delhi OTD).

### ADR-005: Offline GTFS + Geofabrik PBF Ingestion Over Runtime Overpass & Unthrottled Nominatim
- **Status:** Accepted
- **Context:** Phase 3 live validation saw `overpass-api.de` return `502` capacity errors, `api.mobilitydatabase.org/v1/gtfs_feeds` fail with header overflow (`> 65 KB`), and public `router.project-osrm.org/foot/` return `mode: "driving"` (`53 km/h`).
- **Decision:** Ingest validated GTFS archives (and Mobility Database GitHub catalog metadata) offline into PostgreSQL/PostGIS; never query Overpass or OSRM demo at runtime; throttle Nominatim strictly (`1.05s` mutex) as a cached reverse-geocode fallback; and isolate HeiGIT ORS (`api.heigit.org/openrouteservice`) behind quota-aware caching + heuristic walk fallback.
- **Consequences:** Predictable sub-200 ms core API performance immune to third-party public demo outages.
