# ZTransit Phase 12: Technical Interview Preparation (Q&A)

Beginner-friendly yet technically accurate answers grounded in ZTransit's actual implementation.

---

### 1. API Integration
**Q: How did you integrate third-party APIs safely without breaking the app if an external provider fails?**
- **A:** Every external provider (Nominatim, Photon, OpenRouteService) is wrapped in a dedicated adapter inside `apps/api/src/integrations/` using a shared resilient HTTP helper (`fetchWithRetry`). We enforce a strict `5000 ms` timeout (`AbortController`), up to `2` controlled retries with backoff on transient `429`/`5xx` errors, Zod schema validation on upstream JSON responses, and graceful fallbacks (e.g., Photon -> Nominatim for geocoding; OpenRouteService -> Haversine walking estimate if `ORS_API_KEY` is missing or quota is exceeded).

### 2. Authentication & Secret Management
**Q: How are API keys and credentials protected in ZTransit?**
- **A:** All secrets (like `DATABASE_URL` and `ORS_API_KEY`) live only in server-side `.env` files (excluded via `.gitignore`) and are validated at startup with Zod (`apps/api/src/config/env.ts`). The React frontend never holds any third-party API keys — it calls our Express `/api/*` endpoints, and the backend attaches credentials server-side. Structured logs also redact `authorization`, `x-api-key`, and `apiKey` fields.

### 3. REST Architecture
**Q: Why did you choose a modular monolith over microservices, and how are your REST APIs structured?**
- **A:** For an internship-scale transit app with one core database, microservices add network latency, deployment complexity, and distributed debugging overhead without benefit. Instead, we built a **modular monolith** (`routes`, `stops`, `journey`, `schedules`, `geocoding`, `routing`, `tracking`, `health`) with strict layer separation (`router -> controller -> service -> repository`). Every endpoint returns a consistent JSON envelope containing `meta` (`request_id`, `city`, `provenance`, `live_tracking_available`) and structured error envelopes (`400`, `404`, `429`, `502`).

### 4. GTFS (General Transit Feed Specification)
**Q: What is GTFS, and which files does ZTransit use?**
- **A:** GTFS is the open standard for public transit schedules as a ZIP of relational CSV/TXT files. ZTransit ingests `agency.txt` (operators), `routes.txt` (bus route numbers like `21G`, `29A`), `stops.txt` (stop names & lat/lon), `trips.txt` (individual bus runs), `stop_times.txt` (stop sequence + arrival/departure times), `calendar.txt` / `calendar_dates.txt` (operating days), and optional `shapes.txt`. Importantly, static GTFS only gives **scheduled** data — not real-time bus GPS positions (which require GTFS-Realtime).

### 5. Database Design
**Q: How is the ZTransit database structured for multi-city scale and fast route queries?**
- **A:** Every core table (`routes`, `stops`, `trips`, `stop_times`, `calendar`, `route_patterns`) includes a `city_id` column (currently `'chennai'`) plus `source_id` and `ingested_at` for data provenance. Because GTFS `stop_times` has `1.36M+` rows, we also precompute `route_patterns` (`3,934` directional stop sequences for Chennai) during ingestion so route detail views don't have to scan millions of `stop_times` rows on every request.

### 6. PostgreSQL & PostGIS
**Q: Why use PostGIS instead of plain `lat`/`lon` math in SQL?**
- **A:** PostGIS adds native spatial types and `GiST` spatial indexes. We store stop locations as `GEOGRAPHY(POINT, 4326)`, which models Earth's curvature in meters. Queries like `GET /api/stops/nearby` use `ST_DWithin` (which uses the `GiST` index to filter stops within e.g. `600m` in milliseconds) and `ST_Distance` to sort exact walking distances without scanning the entire `5,580`-stop table.

### 7. Routing Algorithms (RAPTOR vs. Dijkstra)
**Q: Why did you choose RAPTOR instead of standard Dijkstra's algorithm for journey planning?**
- **A:** Standard Dijkstra works well on static road networks, but transit routing is **time-dependent** and **transfer-focused** (waiting for the next scheduled departure matters more than road distance). **RAPTOR (Round-Based Public Transit Router)** operates directly on transit routes and stop timetables in rounds: Round 0 = initial walk, Round 1 = 0-transfer direct buses, Round 2 = 1-transfer journeys, etc. It naturally optimizes both arrival time and fewest transfers without building a huge time-expanded graph, and lets us rank results cleanly by **Fastest**, **Fewest Transfers**, and **Least Walking**.

### 8. API Rate Limits
**Q: How do you respect third-party rate limits and protect your own backend?**
- **A:** Two layers:
  1. **Outbound protection:** Nominatim strictly requires max `1` request/second and a descriptive `User-Agent` — our adapter throttles outbound Nominatim calls accordingly, and our OpenRouteService adapter tracks daily quota (`ORS_DAILY_QUOTA=2000`) with heuristic fallback.
  2. **Inbound protection:** `express-rate-limit` limits client traffic to `/api/*` so a single client cannot exhaust our upstream quotas or DB connections.

### 9. Caching
**Q: Where is caching used in ZTransit and why?**
- **A:** We use `lru-cache` in memory for:
  - Geocoding & reverse-geocoding responses (reduces repeated Nominatim/Photon calls and respects their usage policies).
  - Walking-route responses from OpenRouteService.
  - The Chennai RAPTOR timetable snapshot (`getTimetableSnapshot('chennai')`), which loads `stop_times` once and reuses the indexed in-memory structure across subsequent `/api/journeys/search` requests.

### 10. Error Handling
**Q: How are invalid inputs, missing routes, and upstream failures handled?**
- **A:** All query parameters are validated at the edge using `zod` schemas, returning HTTP `400 VALIDATION_ERROR` with field-level details. Missing entities return `404 NOT_FOUND`. All unexpected errors flow to a centralized Express `errorHandler` middleware (`apps/api/src/middleware/errorHandler.ts`) that logs the stack trace server-side via `pino` with `X-Request-Id` and returns a clean, non-leaky JSON error envelope to the client.

### 11. Real-Time Tracking
**Q: Why does ZTransit show "Live tracking unavailable" for Chennai instead of showing moving buses?**
- **A:** A core requirement of ZTransit is **data honesty**: MTC Chennai does not currently publish an open, verified GTFS-Realtime vehicle-position feed. Rather than faking bus movement with random GPS coordinates or disguising static schedules as live ETAs, our `TrackingService` checks a per-city capability flag (`live_available: false`) and returns `provenance: "unavailable"`, while remaining architecturally ready to plug in a real GTFS-RT Protobuf feed when available.

### 12. Security
**Q: What security hardening is implemented in the Express backend?**
- **A:** We disable `x-powered-by`, apply `helmet()` security headers, restrict CORS to configured origins (`CORS_ORIGIN`) and read-only `GET` methods, cap JSON body size (`100kb`), validate every input with `zod`, use parameterized SQL queries (`$1, $2`) via `pg` to prevent SQL injection, and redact auth headers/keys from logs.

### 13. Deployment
**Q: What are the key considerations when deploying ZTransit to free cloud tiers?**
- **A:**
  1. **Database size:** Our Chennai GTFS database is **444 MB**, which fits inside Render Free PostgreSQL (`1 GB`, but expires after `30 days`), Supabase Free (`500 MB`, pauses after `7 days` inactivity), and is near Neon Free's `512 MB–1 GB` cap.
  2. **Backend RAM:** Render Free Web Services have `512 MB` RAM and spin down after `15 min` of inactivity (~1 min cold start); loading `1.36M` `stop_times` into the RAPTOR cache requires watching memory usage closely.
  3. **Cross-origin setup:** `apps/web` uses `VITE_API_BASE_URL` when deployed to Cloudflare Pages/Vercel separately from the Express API, with `CORS_ORIGIN` on the backend set to the exact frontend URL.
