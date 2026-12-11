# 1. Third-Party API & Dataset Research Report — ZTransit

**Version:** 1.0  
**Scope:** Chennai, Tamil Nadu, India (MVP) + Pan-India Multi-City Extensibility  
**Research Policy:** Every claim is grounded in current official provider documentation or verified public repositories. Unverified limits or undocumented endpoints are explicitly marked as unverified/unknown rather than assumed.

---

## Coverage Across the 9 Required Categories

| # | Capability Category | Evaluated Genuine Providers / Sources |
| --- | --- | --- |
| 1 | Public Transport APIs | Delhi OTD (reference), Google Maps Platform (Routes API), ONDC Mobility (network), MTC Chennai (`mtcbus.tn.gov.in` — web portal only, no public developer API) |
| 2 | GTFS Static Datasets | Mobility Database (`api.mobilitydatabase.org`), CUMTA (portal/test archives), Community Mirrors (`ChennaiGTFS` on GitHub), `data.gov.in`, Delhi OTD |
| 3 | GTFS Realtime Feeds | Delhi OTD (`VehiclePositions.pb`), Mobility Database (GTFS-RT catalog registry); **No verified official public GTFS-RT feed confirmed for Chennai MTC** |
| 4 | Geocoding APIs | Nominatim (OSM), OpenRouteService (Pelias `/geocode`), Photon (Komoot/self-hosted), Google Maps Platform (Geocoding API) |
| 5 | Reverse Geocoding APIs | Nominatim (`/reverse`), OpenRouteService (`/geocode/reverse`), Photon (`/reverse`), Google Maps Platform (Geocoding API) |
| 6 | Mapping Services | OpenFreeMap (OSM vector tiles), MapTiler Cloud, OpenStreetMap Standard Tile Layer (non-commercial/dev only), Google Maps SDK/JS |
| 7 | Directions & Routing APIs | OpenTripPlanner 2 (self-hosted GTFS + OSM multimodal routing), OpenRouteService (walking/driving/matrix), Google Maps Platform (Routes API `TRANSIT`) |
| 8 | Public Transport Schedule APIs | OpenTripPlanner 2 GraphQL/REST (over local GTFS), Google Maps Platform (Routes API `TRANSIT` trip steps only — not full timetable browsing), MTC web portal (HTML only) |
| 9 | Live Vehicle Tracking APIs | Delhi OTD GTFS-RT (Delhi only); MTC internal/partner app feeds (e.g., `mtcbusits.in` / Chalo — **undocumented, not an official public developer API**) |

---

## Detailed Provider Evaluations (16-Point Assessment)

---

### A. Official Indian & Chennai Transport Data Sources

#### A1. MTC Chennai (Metropolitan Transport Corporation) Official Sources
1. **Official Provider:** Metropolitan Transport Corporation (Chennai) Ltd., Government of Tamil Nadu.
2. **Official Documentation URL:** Web portal: https://mtcbus.tn.gov.in/ (No official public REST/GTFS developer API documentation portal exists).
3. **Main Purpose:** Official public bus operator website providing human-readable route searches, stage lists, AC/night service info, and depot listings.
4. **Available Endpoints:** No official public developer API endpoints are documented. (Note: Community reverse-engineering projects reference backend endpoints such as `mtcbusits.in` used by official/partner mobile apps, but these lack public developer documentation, API keys, or stability guarantees.)
5. **Authentication Requirements:** Not applicable for public web pages; internal app backends are undocumented/private.
6. **API Key Requirements:** None issued publicly.
7. **Request Parameters:** Web form queries on the HTML portal; no documented API schema.
8. **Response Format:** HTML pages on `mtcbus.tn.gov.in`.
9. **Free Plan & Usage Limits:** Public website viewing is free; automated scraping has no official SLA and risks IP blocking or legal/ToS friction.
10. **Paid Plan Requirements:** No public commercial API tier advertised.
11. **Rate Limits:** Not publicly documented.
12. **Commercial-Use Restrictions:** No public API license or open data redistribution license is published on `mtcbus.tn.gov.in`. Scraping internal app backends (`mtcbusits.in`) without written authorization violates standard data-governance ethics and risks breakage.
13. **Geographic Coverage:** Chennai Metropolitan Area and surrounding suburban corridors served by MTC.
14. **Chennai Data Availability:** Authoritative source for MTC route numbers and stage names in human-readable form, **not** as a ready-to-use official public developer API or official live telemetry feed.
15. **Data Freshness:** Portal reflects agency updates periodically, though exact update cadence is undocumented.
16. **Known Limitations:** No official GTFS static download link on homepage, no documented GTFS-RT feed, no machine-readable open developer API, and no formal uptime SLA.

---

#### A2. CUMTA (Chennai Unified Metropolitan Transport Authority) & Community GTFS Mirrors
1. **Official Provider:** Chennai Unified Metropolitan Transport Authority (CUMTA, statutory authority) for primary agency releases; civic-tech community maintainers (e.g., `ungalsoththu/ChennaiGTFS`) for cleaned open-source mirrors.
2. **Official Documentation URL:** Official site: https://cumta.tn.gov.in/ (and https://cumta.org/); Community mirror: https://github.com/ungalsoththu/ChennaiGTFS (referenced in FOSS United / civic-tech documentation).
3. **Main Purpose:** Unifying Chennai multi-modal transit data (MTC buses, CMRL Metro, Southern Railway Suburban Rail) into standardized GTFS static packages (`mtc-gtfs.zip`, `cmrl-gtfs.zip`, `srr-gtfs.zip`, `chennai-unified-gtfs.zip`).
4. **Available Endpoints:** Static `.zip` GTFS archive downloads (when hosted on CUMTA sub-portals or mirrored on GitHub); CUMTA web portals have previously used custom/encrypted GeoJSON endpoints for their own web maps rather than an open public REST API.
5. **Authentication Requirements:** CUMTA official portal/subdomains have historically been restricted or behind internal auth/encryption; GitHub community mirrors are publicly accessible via HTTPS.
6. **API Key Requirements:** None for public GitHub GTFS archives.
7. **Request Parameters:** Static file download (`GET` `.zip` archive); no live query API.
8. **Response Format:** GTFS Static `.zip` containing standard `.txt` CSV files (`stops.txt`, `routes.txt`, `trips.txt`, `stop_times.txt`, `shapes.txt`, etc.).
9. **Free Plan & Usage Limits:** Free download for open-source mirrors (subject to GitHub bandwidth/fair use).
10. **Paid Plan Requirements:** None.
11. **Rate Limits:** Standard GitHub raw/release download limits.
12. **Commercial-Use Restrictions:** **Unresolved / High Caution.** While community repositories share cleaned GTFS data, the underlying MTC/CMRL schedule copyrights and CUMTA redistribution terms are not uniformly accompanied by a clear open-data license (unlike ODbL or CC-BY 4.0). Must be verified with CUMTA before commercial launch.
13. **Geographic Coverage:** Chennai Metropolitan Area (MTC Bus + CMRL Metro + Suburban Rail).
14. **Chennai Data Availability:** Static schedules, stops, and shapes are present in archived/community GTFS bundles; **no verified live GTFS-RT feed**.
15. **Data Freshness:** Variable. Civic-tech analyses note that official government drops sometimes contain stale calendars or placeholder timings (e.g., `00:00:15`), requiring community validation/cleaning; mirrors depend on volunteer scrape/update cadence.
16. **Known Limitations:** Not an official developer-supported REST API; risk of stale schedules if upstream portal changes; unclear commercial redistribution license; no real-time vehicle positions.

---

#### A3. Open Government Data (OGD) Platform India (`data.gov.in`) & OpenCity
1. **Official Provider:** National Informatics Centre (NIC), Government of India (`data.gov.in`); OpenCity.in (Oorvani Foundation / DataMeet civic repository).
2. **Official Documentation URL:** https://data.gov.in/ (API docs accessible after registered API account); https://opencity.in/.
3. **Main Purpose:** Publishing government civic datasets (including periodic municipal transit stop lists, route summaries, and urban spatial files).
4. **Available Endpoints:** On `data.gov.in`, dataset-specific REST API endpoints (`/resource/{resource_id}`) and bulk CSV/JSON/XML file downloads.
5. **Authentication Requirements:** Dataset file downloads are generally open (registration sometimes prompted); `data.gov.in` Resource API requires an API key.
6. **API Key Requirements:** Required for `data.gov.in` programmatic resource API; free developer registration.
7. **Request Parameters:** `api-key`, `format` (`json`/`xml`/`csv`), `offset`, `limit`, `filters[...]`.
8. **Response Format:** CSV, JSON, XML, or GeoJSON/Shapefile downloads depending on dataset.
9. **Free Plan & Usage Limits:** Free access for Indian open government datasets (exact per-key request limits vary by portal configuration).
10. **Paid Plan Requirements:** None.
11. **Rate Limits:** Standard portal throttling applies (exact current QPS limits not prominently published without key login).
12. **Commercial-Use Restrictions:** Governed by **Government Open Data License – India** (allows commercial and non-commercial reuse with attribution for datasets explicitly published under it; verify per-dataset license tag).
13. **Geographic Coverage:** Pan-India (highly uneven across cities).
14. **Chennai Data Availability:** Sporadic/fragmented—mostly static infrastructure or historical route tables rather than continuously maintained, complete, routable GTFS + real-time feeds.
15. **Data Freshness:** Often **stale** (uploaded once or annually without automated GTFS pipeline updates).
16. **Known Limitations:** Not a unified transit API; datasets frequently lack `stop_times.txt`, directional sequences, or current calendars needed for A-to-B journey planning.

---

#### A4. Delhi Open Transit Data (OTD) Platform *(Reference Multi-City Benchmark)*
1. **Official Provider:** Department of Transport, Govt. of NCT of Delhi & IIIT-Delhi.
2. **Official Documentation URL:** https://otd.delhi.gov.in/
3. **Main Purpose:** Official open GTFS Static + GTFS-Realtime hub for Delhi buses (DTC, DIMTS) and DMRC Metro.
4. **Available Endpoints:** Static GTFS download + real-time GTFS-RT endpoint (`/api/realtime/VehiclePositions.pb`).
5. **Authentication Requirements:** Developer API key passed as query/header parameter after portal registration.
6. **API Key Requirements:** Free registration required.
7. **Request Parameters:** `key={API_KEY}` on real-time `.pb` endpoint.
8. **Response Format:** GTFS Static `.zip` and GTFS-RT Protocol Buffers (`.pb`).
9. **Free Plan & Usage Limits:** Free for developers; usage guidelines governed by OTD portal terms.
10. **Paid Plan Requirements:** None.
11. **Rate Limits:** Documented upon portal registration; live bus feed refreshes approximately every 10 seconds.
12. **Commercial-Use Restrictions:** Subject to Delhi OTD registration terms and attribution.
13. **Geographic Coverage:** **Delhi NCR only** (zero Chennai coverage).
14. **Chennai Data Availability:** **None** (included to validate multi-city adapter architecture when expanding beyond Chennai).
15. **Data Freshness:** Real-time ~10s GPS refresh; static feeds updated by Delhi Transport/IIIT-D.
16. **Known Limitations:** Covers Delhi only; demonstrates why ZTransit's multi-city adapter must support GTFS-RT for cities like Delhi while keeping live tracking disabled in cities without official feeds.

---

#### A5. ONDC Mobility (Open Network for Digital Commerce — MTT)
1. **Official Provider:** ONDC (DPIIT, Government of India initiative), built on the Beckn open protocol.
2. **Official Documentation URL:** https://ondc.org/ (developer specs & GitHub Beckn/ONDC mobility specs).
3. **Main Purpose:** Federated transactional marketplace protocol connecting Buyer Apps to transit Seller Apps (metro ticketing, buses, autos, cabs) for trip search and **ticket booking**.
4. **Available Endpoints:** Asynchronous Beckn callback endpoints (`/search`, `/on_search`, `/select`, `/on_select`, `/init`, `/confirm`, `/status`).
5. **Authentication Requirements:** Cryptographic request signing (Ed25519 / X25519 keys) + formal ONDC Network Participant onboarding & registry whitelisting.
6. **API Key Requirements:** Requires registered Subscriber ID & cryptographic keys via ONDC certification.
7. **Request Parameters:** Standardized Beckn JSON context + intent payloads (GPS coordinates, fulfillment type, payment metadata).
8. **Response Format:** Asynchronous JSON callbacks.
9. **Free Plan & Usage Limits:** Open protocol specification is free, but requires operating a compliant Network Participant node and passing ONDC pre-prod certification.
10. **Paid Plan Requirements:** Transaction/network fees or commercial agreements apply depending on participant role and settlement terms.
11. **Rate Limits:** Governed by seller network SLAs.
12. **Commercial-Use Restrictions:** Requires compliance with ONDC Network Policy, grievance redressal, and commercial participant onboarding.
13. **Geographic Coverage:** Expanding across major Indian cities (including CMRL Metro ticketing integrations in Chennai, Kochi, Bengaluru, etc.).
14. **Chennai Data Availability:** Growing for **ticketing/booking** (especially Metro/ride-hailing), **not** a free open static stop/schedule/bus-route exploration API for a student/internship transit assistant MVP.
15. **Data Freshness:** Live at query time from connected Seller NPPs.
16. **Known Limitations:** Heavy compliance/onboarding barrier; designed for commercial transactional booking rather than bulk stop discovery, schedule tables, or offline route browsing.

---

### B. Global Transit Catalogs

#### B1. Mobility Database (`mobilitydatabase.org`)
1. **Official Provider:** MobilityData (non-profit organization).
2. **Official Documentation URL:** https://mobilitydatabase.org/ (API Docs accessible from portal navigation; token login at https://mobilitydatabase.org/api-login).
3. **Main Purpose:** Global open catalog indexing GTFS Schedule, GTFS Realtime, and GBFS feeds with automated validation reports and download URLs.
4. **Available Endpoints (v1 REST):**
   - `POST /v1/tokens` (authentication)
   - `GET /v1/feeds`, `GET /v1/gtfs_feeds`, `GET /v1/gtfs_rt_feeds`, `GET /v1/gbfs_feeds`
   - `GET /v1/gtfs_feeds/{id}/datasets` (hosted dataset URLs, service date bounds)
   - `GET /v1/gtfs_feeds/{id}/validation_reports` (Canonical GTFS Schedule Validator reports)
   - `GET /v1/search`
5. **Authentication Requirements:** Bearer JWT access token obtained via `POST /v1/tokens` (refresh token flow). Web catalog browsing is public.
6. **API Key Requirements:** Free user account required to obtain API tokens (`https://mobilitydatabase.org/api-login`).
7. **Request Parameters:** Query filters including country code, bounding box, provider name, feed status (`active`, `deprecated`, `inactive`), limit/offset.
8. **Response Format:** JSON metadata containing direct download links to `.zip` GTFS packages and validation reports.
9. **Free Plan & Usage Limits:** **100% free** to use.
10. **Paid Plan Requirements:** None (non-profit open catalog).
11. **Rate Limits:** Automated fair-usage throttling applies (hard numerical caps are not published as commercial tiers); MobilityData recommends caching metadata locally and syncing once daily (catalog checks upstream feeds daily at 00:00 UTC).
12. **Commercial-Use Restrictions:**
    - API codebase: **Apache 2.0**.
    - Catalog metadata: **CC0 1.0 (Public Domain)**.
    - **Underlying GTFS feed contents:** **Owned and licensed independently by each transit agency.** Users must verify each individual feed's license before commercial redistribution.
13. **Geographic Coverage:** Global (thousands of feeds worldwide, partial India coverage).
14. **Chennai Data Availability:** Catalog references Chennai feed entries (such as historical/community-linked entries like `mdb-3360` noted in Chennai GTFS documentation), **but** feed completeness, currency, and whether live GTFS-RT feeds exist must be verified directly via the API/catalog before relying on them.
15. **Data Freshness:** MobilityData polls registered upstream feed URLs **daily (00:00 UTC)**, though actual schedule freshness depends entirely on the upstream publisher.
16. **Known Limitations:** It is a **feed catalog/directory**, **not** a routing, stop-search, or live arrival API. You still must download the GTFS `.zip`, validate it, and run your own routing/database layer (e.g., PostgreSQL/PostGIS + OpenTripPlanner).

---

### C. OpenStreetMap Ecosystem (Data, Geocoding, Routing & Map Rendering)

#### C1. OpenStreetMap (OSM) — Overpass API & Geofabrik Extracts
1. **Official Provider:** OpenStreetMap Foundation (OSMF) / Overpass maintainers (`overpass-api.de`, FOSSGIS); regional PBF mirrors via Geofabrik (`download.geofabrik.de`).
2. **Official Documentation URL:** Overpass: https://overpass-api.de/ & https://wiki.openstreetmap.org/wiki/Overpass_API | Geofabrik: https://download.geofabrik.de/
3. **Main Purpose:** Querying raw OSM geospatial data (bus stops `highway=bus_stop`, bus route relations `route=bus`, pedestrian road/footpath networks).
4. **Available Endpoints:** `POST / GET https://overpass-api.de/api/interpreter` (public Overpass); direct `.osm.pbf` downloads for India / Southern Zone from Geofabrik.
5. **Authentication Requirements:** None.
6. **API Key Requirements:** None.
7. **Request Parameters:** Overpass QL or XML query (`data=[out:json];node["highway"="bus_stop"](bbox);out;`).
8. **Response Format:** JSON, XML, CSV, or GeoJSON (via conversion); `.osm.pbf` for bulk extracts.
9. **Free Plan & Usage Limits:** Public Overpass server guidelines suggest **≤ ~10,000 queries/day and ≤ ~1 GB/day** for ad-hoc queries, dropping to **~100 queries and ~10 MB/day** for automated scripts.
10. **Paid Plan Requirements:** None for OSM data itself; commercial high-volume API access requires **self-hosting Overpass** or paying managed providers (e.g., Geofabrik).
11. **Rate Limits:** Strict dynamic load-shedding (`rate_limited` errors on burst/parallel queries).
12. **Commercial-Use Restrictions:**
    - **Public Overpass Server (`overpass-api.de`):** **Strongly discourages/prohibits relying on public instances for commercial production apps.** Must use batch ingestion (Geofabrik `.osm.pbf`) or self-host.
    - **Data License (ODbL):** Commercial use of OSM data is **fully permitted** under the **Open Database License (ODbL)** with mandatory *"© OpenStreetMap contributors"* attribution.
13. **Geographic Coverage:** Global.
14. **Chennai Data Availability:** Good coverage of Chennai road/pedestrian networks and thousands of community-mapped `highway=bus_stop` nodes and some `route=bus` relations. **However, OSM rarely contains accurate bus timetables (`stop_times` / `headways`)**, and bus route relations can be incomplete or outdated.
15. **Data Freshness:** Minute-level updates in OSM; Geofabrik regional PBF extracts update **daily**.
16. **Known Limitations:** Cannot serve as a real-time user-facing app backend via public Overpass; lacks reliable schedules/headways; bus stop names on OSM may differ from official MTC signage.

---

#### C2. OpenStreetMap Tile Services: OSM Standard Tile Layer vs. OpenFreeMap / MapTiler
1. **Official Providers:**
   - **OSM Standard Tile Layer:** OpenStreetMap Foundation (`tile.openstreetmap.org`)
   - **OpenFreeMap:** Open-source project (`openfreemap.org`)
   - **MapTiler Cloud:** MapTiler AG (`cloud.maptiler.com`)
2. **Official Documentation URLs:**
   - OSM Tile Usage Policy: https://operations.osmfoundation.org/policies/tiles/
   - OpenFreeMap: https://openfreemap.org/
   - MapTiler: https://docs.maptiler.com/
3. **Main Purpose:** Serving raster or vector map tiles for rendering interactive base maps in web/mobile clients (e.g., via MapLibre GL JS or Leaflet).
4. **Available Endpoints:**
   - OSM Standard: `https://tile.openstreetmap.org/{z}/{x}/{y}.png`
   - OpenFreeMap: `https://tiles.openfreemap.org/styles/{style_name}` (Liberty, Bright, Positron)
   - MapTiler: `https://api.maptiler.com/maps/{style}/style.json?key={KEY}`
5. **Authentication / API Key Requirements:**
   - OSM Standard: No key, but requires custom `User-Agent`/`Referer`.
   - OpenFreeMap: **No API key, no registration**.
   - MapTiler: API key required (free tier available).
6. **Request Parameters:** Standard XYZ tile coordinates (`z`, `x`, `y`) or MapLibre `style.json` URLs.
7. **Response Format:** PNG raster tiles (OSM Standard) or PBF Vector Tiles + JSON styles (OpenFreeMap / MapTiler).
8. **Free Plan & Usage Limits:**
   - **OSM Standard:** Free for light dev/community use only; no SLA; instant blocking on heavy/commercial traffic.
   - **OpenFreeMap:** Unlimited map views/requests on public instance; offline tile scraping capped at 3,000 tiles / 50 MB per download, max 4 parallel connections.
   - **MapTiler:** Freemium with monthly free request limits (paid plans required for higher commercial scaling).
9. **Paid Plan Requirements:** Required on MapTiler if exceeding free tier; self-hosting or commercial tile CDN recommended at high scale for OpenFreeMap.
10. **Rate Limits:** Dynamic blocking on OSM Standard; no strict view cap on OpenFreeMap public CDN (subject to fair-use anti-scraping rules).
11. **Commercial-Use Restrictions:**
    - **OSM Standard (`tile.openstreetmap.org`):** **Unsuitable for production/commercial apps** per official OSMF Tile Usage Policy ("Our data is free; our tile servers are not").
    - **OpenFreeMap:** Commercial use **explicitly permitted** with ODbL attribution (`© OpenStreetMap contributors`).
12. **Geographic Coverage:** Global (including full Chennai street & transit-station basemap).
13. **Chennai Data Availability:** Full street, landmark, neighborhood, and rail/metro basemap geometry for Chennai.
14. **Data Freshness:** Weekly/periodic vector tile rebuilds on OpenFreeMap; continuous updates on OSM Standard / MapTiler.
15. **Known Limitations:** Base maps provide **visual geography only**—they do not supply bus schedules, route stop lists, or live vehicles.

---

#### C3. Nominatim (OSM Forward & Reverse Geocoding)
1. **Official Provider:** OpenStreetMap Foundation (public instance `nominatim.openstreetmap.org`); Open-source Nominatim software (`nominatim.org`) for self-hosting.
2. **Official Documentation URL:** https://nominatim.org/release-docs/latest/api/Overview/ & Usage Policy: https://operations.osmfoundation.org/policies/nominatim/
3. **Main Purpose:** Forward geocoding (place/address → coordinates) and reverse geocoding (coordinates → readable neighborhood/road address).
4. **Available Endpoints:** `GET /search`, `GET /reverse`, `GET /lookup`, `GET /status`.
5. **Authentication & API Key Requirements:** No API key on public server; **must** supply a unique `User-Agent` or `Referer` (plus recommended `email` param). Default library User-Agents are blocked.
6. **Request Parameters:**
   - `/search`: `q`, `street`, `city`, `state`, `country`, `format=jsonv2`, `addressdetails=1`
   - `/reverse`: `lat`, `lon`, `zoom`, `format=jsonv2`, `addressdetails=1`
7. **Response Format:** JSON, JSONv2, GeoJSON, GeocodeJSON, XML.
8. **Free Plan & Usage Limits (Public Server):** Hard limit of **1 request per second maximum** across the entire application; aggressive caching required.
9. **Paid Plan Requirements:** None for self-hosting on your own VPS/Docker; commercial hosted wrappers (e.g., LocationIQ, Geoapify) offer paid SLAs.
10. **Rate Limits:** **1 req/sec global cap** on `nominatim.openstreetmap.org`.
11. **Commercial-Use Restrictions:**
    - **Autocomplete / Type-ahead is STRICTLY PROHIBITED** on the public Nominatim server.
    - Heavy/production commercial traffic cannot rely on `nominatim.openstreetmap.org` (must self-host or use a commercial provider).
    - Mandatory ODbL attribution (`© OpenStreetMap contributors`).
12. **Geographic Coverage:** Global.
13. **Chennai Data Availability:** Good street, locality, and landmark coverage in Chennai (e.g., Anna Nagar, T. Nagar, Velachery, Guindy), though informal local landmarks or colloquial Tamil transliterations may vary.
14. **Data Freshness:** Continuously updated with OSM edits (public instance).
15. **Known Limitations:** Cannot be used for search-as-you-type autocomplete on public server; 1 RPS limit makes public instance a bottleneck for multi-user A-to-B destination typing unless self-hosted or paired with a dedicated autocomplete index.

---

#### C4. Photon (OSM-Backed Typo-Tolerant Autocomplete & Geocoding)
1. **Official Provider:** Komoot (demo server `photon.komoot.io`; open-source software on GitHub `komoot/photon`).
2. **Official Documentation URL:** https://photon.komoot.io/ & https://github.com/komoot/photon
3. **Main Purpose:** Fast, typo-tolerant search-as-you-type geocoding autocomplete and reverse geocoding built on OSM + Nominatim data via OpenSearch/Elasticsearch.
4. **Available Endpoints:** `GET /api/` (forward search/autocomplete), `GET /reverse`.
5. **Authentication & API Key Requirements:** None on demo server; none when self-hosted.
6. **Request Parameters:** `q`, `lat`, `lon` (location bias — crucial for biasing toward Chennai!), `limit`, `lang`, `osm_tag`.
7. **Response Format:** GeoJSON (`FeatureCollection`).
8. **Free Plan & Usage Limits:** Public `photon.komoot.io` is a **demo server** under an undocumented "reasonable use" policy with **no SLA**; self-hosting removes all third-party limits.
9. **Paid Plan Requirements:** None (open-source Apache 2.0; requires your own RAM/disk if self-hosted).
10. **Rate Limits:** Throttled/blocked automatically if demo server is abused.
11. **Commercial-Use Restrictions:** Public demo server is **not** intended for commercial production traffic; **self-hosting Photon** (especially a compact India/Tamil Nadu extract) is fully permitted commercially with OSM ODbL attribution.
12. **Geographic Coverage:** Global (or custom regional extract when self-hosted).
13. **Chennai Data Availability:** Matches OSM POI, neighborhood, and street data for Chennai, with strong `lat/lon` proximity biasing.
14. **Data Freshness:** Periodic index builds on public demo; controlled by your rebuild cadence when self-hosted.
15. **Known Limitations:** Public endpoint has no SLA; self-hosting requires ~2–4+ GB RAM depending on index scope (much smaller if indexing only India/South India).

---

#### C5. OpenRouteService (ORS)
1. **Official Provider:** HeiGIT (Heidelberg Institute for Geoinformation Technology).
2. **Official Documentation URL:** https://giscience.github.io/openrouteservice/ & Interactive Docs: https://playground.heigit.org/ (Account Portal: https://account.heigit.org/).
3. **Main Purpose:** Turn-by-turn directions, distance/time matrices, isochrones, and Pelias-backed geocoding/autocomplete over OpenStreetMap road/footpath networks.
4. **Available Endpoints (v2):**
   - `POST /v2/directions/{profile}` (`foot-walking`, `wheelchair`, `driving-car`, `cycling-regular`)
   - `POST /v2/matrix/{profile}`
   - `POST /v2/isochrones/{profile}`
   - `GET /geocode/search`, `GET /geocode/autocomplete`, `GET /geocode/reverse` (Pelias)
   - `POST /v2/snap/{profile}`
5. **Authentication Requirements:** API key passed in `Authorization` header (or `api_key` query param).
6. **API Key Requirements:** Free HeiGIT developer account required (`https://account.heigit.org/`).
7. **Request Parameters:** JSON body with `coordinates` `[[lon, lat], ...]`, `profile`, `instructions`, `preference`, `units`.
8. **Response Format:** GeoJSON or JSON (`routes`, `summary` distance/duration, `geometry`, `segments`).
9. **Free Plan & Usage Limits (Hosted Public Standard Plan):**
   - **Directions:** **2,000 requests/day** (~40 requests/minute).
   - **Geocoding (`/geocode/*`):** **1,000 requests/day**.
   - **Matrix:** Up to **3,500 elements** per request (e.g., 50×50; 25 elements for dynamic constraints).
10. **Paid Plan Requirements:** **HeiGIT does not sell paid commercial tiers.** Above free limits, users either qualify for a Collaborative Plan (academic/NGO/gov) or **self-host** ORS via open-source Docker images.
11. **Rate Limits:** Minute-level burst caps (~40 req/min for directions) + daily quotas above.
12. **Commercial-Use Restrictions:** **Commercial use is permitted** on the Standard Free Plan and self-hosted deployments, provided OSM/ORS attribution is displayed (*"© openrouteservice by HeiGIT | Data from OpenStreetMap"*, outputs subject to OSM ODbL / CC-BY-SA 4.0 terms).
13. **Geographic Coverage:** Global.
14. **Chennai Data Availability:** Covers Chennai pedestrian walkways and road network from OSM. **Critically: ORS has NO public transport / bus / metro routing profile (`transit` is not supported).**
15. **Data Freshness:** Hosted OSM graph updates regularly (typically weekly); self-hosted controlled by admin.
16. **Known Limitations:** **Does NOT route buses or read GTFS schedules.** Useful in ZTransit *only* for pedestrian walking legs/matrices or geocoding, not for bus itinerary routing. Free daily quota (2,000 directions / 1,000 geocodes/day) is sufficient for MVP prototyping/early pilot, not high-scale consumer traffic without self-hosting.

---

#### C6. OpenTripPlanner 2 (OTP2) *(Self-Hosted Open-Source Multimodal Transit Engine)*
1. **Official Provider:** OpenTripPlanner open-source project (`opentripplanner.org`, community-maintained).
2. **Official Documentation URL:** https://docs.opentripplanner.org/
3. **Main Purpose:** Self-hosted multimodal transit routing engine combining **GTFS Static** + **OSM PBF** (+ optional **GTFS-RT**) for A-to-B bus/rail/walk trip planning, stop schedules, and transfers.
4. **Available Endpoints:** GTFS GraphQL API (`/otp/routers/default/index/graphql`), Transmodel GraphQL, and REST routing endpoints (plus GraphiQL IDE).
5. **Authentication Requirements:** Managed by your deployment (none internally; placed behind ZTransit's backend API gateway).
6. **API Key Requirements:** None (self-hosted open-source software).
7. **Request Parameters:** Origin/destination `lat/lon`, `date`, `time`, `modes` (`WALK`, `BUS`, `RAIL`, `SUBWAY`), `maxWalkDistance`, `numItineraries`, `transferSlack`.
8. **Response Format:** JSON / GraphQL JSON (itineraries, legs, intermediate stops, walking polylines, scheduled/real-time departure timestamps).
9. **Free Plan & Usage Limits:** **Free & unlimited** (LGPL open-source); constrained only by your server CPU/RAM (a single-city Chennai graph runs comfortably on a modest cloud VM, e.g., 2–4 GB RAM).
10. **Paid Plan Requirements:** Infrastructure hosting cost only.
11. **Rate Limits:** Determined by your own infrastructure.
12. **Commercial-Use Restrictions:** Licensed under **GNU LGPL** (allows commercial backend deployment; modifications to OTP core itself must remain LGPL). Requires OSM ODbL attribution and compliance with underlying GTFS feed licenses.
13. **Geographic Coverage:** Any city/region for which you supply an `.osm.pbf` extract + valid `gtfs.zip`.
14. **Chennai Data Availability:** **Depends on input GTFS.** Once supplied with validated Chennai GTFS + Tamil Nadu/Chennai OSM PBF, OTP2 natively computes multi-leg bus journeys, walk access/egress, and transfer buffers.
15. **Data Freshness:** Static graph updates whenever you rebuild/reload GTFS; supports live **GTFS-RT** polling when genuine feeds exist.
16. **Known Limitations:** Requires self-hosting and a valid static GTFS input; Java runtime footprint; does not supply transit data on its own.

---

### D. Proprietary Commercial Platform

#### D1. Google Maps Platform (Routes API, Geocoding API, Maps JavaScript / Mobile SDK)
1. **Official Provider:** Google LLC (Google Cloud / Google Maps Platform).
2. **Official Documentation URL:** https://developers.google.com/maps/documentation (Routes API: https://developers.google.com/maps/documentation/routes | Pricing: https://mapsplatform.google.com/pricing/)
3. **Main Purpose:** Enterprise mapping, geocoding/reverse geocoding, and multimodal directions—including `TRANSIT` routing in major Indian cities.
4. **Available Endpoints:**
   - Routes API: `POST https://routes.googleapis.com/directions/v2:computeRoutes` (`travelMode: "TRANSIT"`) & `POST https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix`
   - Geocoding API: `GET https://maps.googleapis.com/maps/api/geocode/json`
   - Maps JS API / Android & iOS Maps SDKs
5. **Authentication Requirements:** API key (`X-Goog-Api-Key` header or `key` query param) + Google Cloud project with **active Billing Account (credit card required)**.
6. **API Key Requirements:** Mandatory (Maps Demo Key exists only for strict low-limit prototyping without full billing).
7. **Request Parameters:**
   - `computeRoutes`: JSON body (`origin`, `destination`, `travelMode: "TRANSIT"`, `transitPreferences` [`BUS`, `SUBWAY`, `RAIL`, `FEWER_TRANSFERS`, `LESS_WALKING`], `departureTime`) + mandatory `X-Goog-FieldMask` header.
   - Geocoding: `address` or `latlng`, `components`, `region=in`, `language`.
8. **Response Format:** JSON (Transit `steps` include boarding stop, arrival stop, line short name/agency, departure/arrival timestamps, and optional fare where supported).
9. **Free Plan & Usage Limits (Post-2025 Per-SKU Free Cap Model):**
   - Global accounts: **10,000 free calls/month per Essentials SKU** (`Compute Routes Essentials` including `TRANSIT`, `Compute Route Matrix Essentials`, `Geocoding`).
   - India-eligible billing accounts (Indian billing address & local India usage): Higher free caps reported up to **70,000 free events/month** for Essentials SKUs and India-discounted pay-as-you-go rates.
10. **Paid Plan Requirements:** Pay-as-you-go billing required for any production key. Global list prices for Essentials SKUs (`10,001–100,000` tier) start at **$5.00 per 1,000 requests/elements** (tiered volume discounts apply above 100k; India local billing applies discounted INR/regional rates).
11. **Rate Limits:** High QPS quotas managed in Google Cloud Console (typically hundreds to thousands of requests per minute depending on SKU).
12. **Commercial-Use Restrictions (Critical Constraints):**
    - **Strict Non-Google Map Prohibition:** Google Maps Platform Terms of Service **prohibit displaying Google Geocoding or Routes API data on a non-Google map** (such as Leaflet/OpenStreetMap/OpenFreeMap).
    - **Strict Anti-Caching / Anti-Scraping Policy:** Storing, indexing, or pre-fetching route geometries, stop lists, or timetables is **prohibited** (only limited temporary caching of raw `lat/lng` up to **30 consecutive calendar days** is permitted).
13. **Geographic Coverage:** Global, with **established Chennai coverage** (MTC buses, CMRL Metro, Southern Railway suburban rail).
14. **Chennai Data Availability:** Good A-to-B `TRANSIT` routing in Chennai, **but**:
    - Does **not** expose a route-directory API ("list all stops of bus 21G in both directions").
    - Does **not** expose a full bus timetable/headway table API ("all departures of route 570 on Sunday").
    - Does **not** expose raw bus GPS coordinates (`VehiclePositions`) via the Routes API.
15. **Data Freshness:** Maintained directly by Google via partner/agency feeds and user telemetry.
16. **Known Limitations:** Cannot support 4 of ZTransit's 6 core objectives (full route stop-list search, nearby stop pole-by-pole directory with serving routes, full schedule/first-last bus tables, and raw live vehicle map markers); locks UI into Google Maps rendering (ToS forbids mixing with OSM); requires credit card billing and exposes project to usage-spike billing risk.
