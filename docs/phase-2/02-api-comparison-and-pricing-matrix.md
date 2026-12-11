# 2. API Comparison Matrix, Pricing Comparison & Documentation Links

**Version:** 1.0  
**Prioritisation Principle:** Open-source and free-tier-capable solutions are prioritised over proprietary paid platforms wherever functional and legal requirements are satisfied.

---

## 1. Master API & Data Source Comparison Matrix

| Provider / Engine | Category | Cost Model | Chennai Availability | Commercial Use Allowed? | Classification | Rationale |
| --- | --- | --- | --- | --- | --- | --- |
| **OpenStreetMap (Geofabrik `.osm.pbf`)** | Mapping / Walk Network / Stop Nodes | Free (ODbL) | Full road/footpath network + many bus stops; **no schedules** | Yes (with OSM attribution) | **Suitable for MVP** | Best open-source pedestrian network & spatial baseline for Chennai and any future Indian city. |
| **OpenFreeMap + MapLibre GL JS** | Mapping Service (Vector Tiles) | Free (no key required) | Full Chennai street & transit basemap | Yes (with OSM attribution) | **Suitable for MVP** | Production-safe, zero-key, zero-cost OSM vector map rendering; avoids OSM Standard Tile Server ban. |
| **Mobility Database (`api.mobilitydatabase.org`)** | GTFS Static & RT Catalog | Free (Apache 2.0 / CC0 metadata) | Indexes Chennai references (e.g., `mdb-3360`); feed currency must be audited | Catalog is CC0; **per-feed agency license varies** | **Suitable for MVP** *(Discovery & Ingestion)* | Ideal automated catalog/validator for discovering & monitoring GTFS archives across Indian cities. |
| **OpenTripPlanner 2 (OTP2)** | Transit Routing & Schedule Query Engine | Free Open-Source (LGPL) | Works for Chennai **once fed validated GTFS + OSM PBF** | Yes (self-hosted; LGPL terms) | **Suitable for MVP** | Solves A-to-B multi-leg bus routing, transfers, walk access, & schedule queries natively using GTFS. |
| **CUMTA / Community GTFS (`ChennaiGTFS`)** | GTFS Static Dataset | Free | Covers MTC + CMRL + Suburban Rail static schedules | **Unresolved** (requires license verification for commercial use) | **Suitable for MVP** *(Data Source Candidate — Verify License & Freshness)* | Crucial static schedule candidate for Chennai; must pass validation & freshness checks before production. |
| **OpenRouteService (Hosted API / Self-Hosted)** | Walking/Road Directions & Pelias Geocoding | Free Standard Plan / Open-Source | Chennai roads & walkways; **no bus/transit routing** | Yes (with ORS + OSM attribution) | **Suitable for MVP** *(Optional Walking/Geocoding Helper)* | Helpful fallback for pedestrian routing/geocoding if not running local OTP/Photon, though OTP already handles walk+transit. |
| **Photon (Self-Hosted)** | Geocoding & Autocomplete | Free Open-Source (Apache 2.0) | Good Chennai OSM places/streets | Yes (when self-hosted; demo server `photon.komoot.io` is **not** for prod) | **Suitable for MVP** *(Self-Hosted)* / **Unsuitable** *(Public Demo)* | Solves Nominatim's strict ban on search-as-you-type autocomplete when self-hosted with South India extract. |
| **Nominatim (Public `nominatim.openstreetmap.org` vs. Self-Hosted)** | Geocoding & Reverse Geocoding | Free (ODbL) | Good Chennai locality & reverse-geocode coverage | Public server: **1 RPS max, NO autocomplete**; Self-hosted: Yes | **Suitable for MVP** *(Reverse Geocode only if low volume / Self-Hosted)* / **Unsuitable** *(Public Autocomplete)* | Public server works strictly for low-rate cached reverse geocoding (1 RPS max); cannot power typing autocomplete. |
| **Delhi OTD (`otd.delhi.gov.in`)** | Official GTFS + GTFS-RT Provider | Free (Registration) | **None** (Delhi NCR only) | Per Delhi OTD terms | **Suitable for future expansion** | Proves live GTFS-RT (`VehiclePositions.pb`) architecture when ZTransit expands to Delhi. |
| **Google Maps Platform (Routes + Geocoding)** | Proprietary Transit Routing, Geocoding & Maps | Freemium (10k global / up to 70k India free/mo, then paid) | Strong Chennai transit routing | Yes, **but forbids caching & forbids non-Google maps** | **Suitable for future expansion** *(or Fallback Only)* / **Unsuitable for MVP Core** | Cannot list route stop directories, full bus timetables, or raw live bus pins; locks UI to Google Maps & adds billing risk. |
| **ONDC Mobility (Beckn Protocol)** | Federated Transit Booking Network | Protocol open; participant/tx costs apply | Emerging (ticketing, esp. Metro/rides) | Requires formal ONDC Network Participant onboarding | **Suitable for future expansion** | Useful in Phase 3+ if adding live ticket booking (e.g., CMRL/bus tickets), not for MVP route/schedule discovery. |
| **data.gov.in / OpenCity** | Civic Dataset Portal | Free (Gov Open Data License - India) | Fragmented / mostly outdated CSVs | Yes (check per-dataset license) | **Unsuitable for our current requirements** *(Standalone)* | Datasets are often stale or lack complete `stop_times`/directional GTFS structure needed for routing. |
| **OSM Standard Tile Layer (`tile.openstreetmap.org`)** | Raster Map Tiles | Free (Dev/Community only) | Full Chennai | **No** (explicitly prohibits heavy/commercial app usage) | **Unsuitable for our current requirements** | Official OSMF policy blocks commercial/production app traffic without warning. |
| **Overpass API (Public `overpass-api.de`)** | Live OSM Query API | Free (Shared donated infra) | Full Chennai OSM objects | **No** (prohibits commercial production backend traffic) | **Unsuitable for our current requirements** *(Runtime)* | Useful only for one-off developer inspection; runtime backend must use Geofabrik PBF + PostGIS instead. |
| **MTC Chennai Web Portal (`mtcbus.tn.gov.in`) & Undocumented App Endpoints** | Official Bus Web Portal | Free web viewing | Authoritative Chennai bus routes | **No public API or redistribution license** | **Unsuitable for our current requirements** *(Direct API Integration)* | No official developer REST API; scraping undocumented backends (`mtcbusits.in`) violates API-honesty and stability requirements. |

---

## 2. Free-Tier and Pricing Comparison

| Provider / Service | Free Tier / Quota | Rate Limit | Credit Card / Billing Required? | Paid Pricing (When Free Cap Exceeded) | Cost Risk for Internship / MVP |
| --- | --- | --- | --- | --- | --- |
| **Mobility Database API** | Unlimited catalog queries (fair use) | Automated fair-use throttling; daily feed sync recommended | **No** | N/A (Free non-profit service) | **Zero** |
| **OpenFreeMap** | Unlimited vector tile map views | No strict view cap; offline downloads capped (3,000 tiles / 50 MB) | **No** | N/A (Free & open-source; self-host at huge scale) | **Zero** |
| **OpenTripPlanner 2 (Self-Hosted)** | Unlimited queries (software is LGPL free) | Hardware-bound only | **No** (unless cloud VM costs apply) | Hosting VM cost only (e.g., single-city 2–4 GB RAM server) | **Low / Fixed** |
| **Photon (Self-Hosted)** | Unlimited queries (Apache 2.0) | Hardware-bound only | **No** | Shared on same backend VPS | **Low / Fixed** |
| **Nominatim (Public Server)** | Free low-volume queries | **Strict 1 req/sec global cap**; no autocomplete | **No** | N/A (must self-host or switch to paid host) | **Zero** (if strictly cached/low-volume reverse geocode) |
| **OpenRouteService (Public Hosted)** | **2,000 directions/day**; **1,000 geocodes/day**; 3,500 matrix elements/req | ~40 req/min burst (directions) | **No** | No paid plans sold (must self-host or apply for Collaborative Plan) | **Zero** for MVP/pilot |
| **MapTiler Cloud** | Freemium monthly map request limit (check current console tier) | Tier-dependent | For paid plans | Paid monthly tiers above free quota | **Low–Medium** (if unmonitored) |
| **Google Maps Platform (Routes + Geocoding)** | **10,000 calls/mo** per Essentials SKU globally; up to **70,000 calls/mo** for eligible India billing accounts | High QPS via Cloud Console | **Yes** (Cloud Billing + credit card required for prod keys) | Global list: **$5.00 / 1,000** (10k–100k Essentials tier), discounted regional INR rates for India-eligible accounts | **High** (unbounded pay-as-you-go exposure if traffic spikes) |

---

## 3. Consolidated Official Documentation Links

| Service / Resource | Official Documentation / Portal URL |
| --- | --- |
| **GTFS & GTFS-Realtime Specifications** | https://gtfs.org/ |
| **Mobility Database Catalog & API** | https://mobilitydatabase.org/ (API Login: https://mobilitydatabase.org/api-login) |
| **MTC Chennai Official Portal** | https://mtcbus.tn.gov.in/ |
| **CUMTA Official Portal** | https://cumta.tn.gov.in/ |
| **ChennaiGTFS Community Mirror** | https://github.com/ungalsoththu/ChennaiGTFS |
| **Open Government Data (India)** | https://data.gov.in/ |
| **Delhi Open Transit Data (OTD)** | https://otd.delhi.gov.in/ |
| **ONDC Mobility Network** | https://ondc.org/ |
| **OpenStreetMap Geofabrik Extracts** | https://download.geofabrik.de/ |
| **OpenStreetMap Overpass API** | https://overpass-api.de/ |
| **OpenStreetMap Tile Usage Policy** | https://operations.osmfoundation.org/policies/tiles/ |
| **OpenFreeMap** | https://openfreemap.org/ |
| **MapTiler Cloud Docs** | https://docs.maptiler.com/ |
| **Nominatim API & Usage Policy** | https://nominatim.org/release-docs/latest/api/Overview/ & https://operations.osmfoundation.org/policies/nominatim/ |
| **Photon Geocoder** | https://photon.komoot.io/ & https://github.com/komoot/photon |
| **OpenRouteService Docs & Playground** | https://giscience.github.io/openrouteservice/ & https://playground.heigit.org/ |
| **OpenTripPlanner 2 Docs** | https://docs.opentripplanner.org/ |
| **Google Maps Platform Routes API** | https://developers.google.com/maps/documentation/routes |
| **Google Maps Platform Pricing** | https://mapsplatform.google.com/pricing/ |
