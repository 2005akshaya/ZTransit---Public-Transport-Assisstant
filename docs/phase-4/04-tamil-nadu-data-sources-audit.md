# 4. ZTransit Tamil Nadu — Transport Data Sources Audit & Integration Feasibility

**Phase:** Phase 4 — Tamil Nadu Transport Data Integration  
**Scope:** Strictly Tamil Nadu, India (`state_code = 'TN'`).  
**Verification Policy:** Every source below was verified via web research against official portals, open data catalogs, and open-source civic repositories. No unverified APIs or fabricated schedules are assumed.

---

## Summary Matrix

| City / Scope | Operator(s) | Verified Source | GTFS Static | GTFS-RT / Live API | Status in ZTransit |
| --- | --- | --- | --- | --- | --- |
| **Chennai** | MTC (Bus) | `ungalsoththu/ChennaiGTFS` (`mtc-gtfs.zip`) | Yes (4,611 routes, 5,580 stops) | No public API (`mtcbus.tn.gov.in` / Chalo proprietary) | `schedule_data_available` (**Active**) |
| **Chennai** | CMRL (Metro) | `ungalsoththu/ChennaiGTFS` (`cmrl-gtfs.zip`) | Yes (Static GTFS available) | No public GTFS-RT API | Registered in `data_sources` (Pending ingestion) |
| **Chennai** | SRR (Suburban Rail) | `ungalsoththu/ChennaiGTFS` (`srr-gtfs.zip`) | Yes (Static GTFS available) | No public GTFS-RT API | Registered in `data_sources` (Pending ingestion) |
| **Coimbatore** | TNSTC Coimbatore | `tnstc.in` / `tnstccbetrf@gmail.com` | Not publicly available | None | `integration_pending` |
| **Madurai** | TNSTC Madurai | `tnstc.in` / `mducomml20@gmail.com` | Not publicly available | None | `integration_pending` |
| **Tiruchirappalli** | TNSTC Kumbakonam (Trichy) | `tnstc.in` | Not publicly available | None | `not_yet_supported` |
| **Salem** | TNSTC Salem | `tnstc.in` / `tnstcsalemcomml@gmail.com` | Not publicly available | None | `not_yet_supported` |
| **Statewide Intercity** | TNSTC / SETC | `tnstc.in` | Not publicly available (booking portal only) | None | `not_yet_supported` |

---

## Detailed 10-Point Source Documentation

### Source 1: Chennai MTC Static GTFS (`ungalsoththu/ChennaiGTFS`)
1. **Provider Name**: IthuUngalSoththu / ChennaiGTFS (compiled from CUMTA / MTC public timetable archives)
2. **Official Documentation / Source URL**: `https://github.com/ungalsoththu/ChennaiGTFS` (archive: `mtc-gtfs.zip`)
3. **Available Transport Data**: Static bus routes (`4,611`), stops (`5,580`), trips (`47,047`), stop_times (`1,360,443`), and service calendars. No `shapes.txt` or live GPS.
4. **Authentication Requirements**: None (public GitHub repository / static ZIP download).
5. **API Parameters**: N/A (batch GTFS `.zip` archive containing `agency.txt`, `stops.txt`, `routes.txt`, `trips.txt`, `stop_times.txt`, `calendar.txt`).
6. **Response Structure**: Standard GTFS Static CSV files inside `.zip`.
7. **Rate Limits**: GitHub raw/release CDN limits only; ingested offline into PostgreSQL/PostGIS.
8. **Data Freshness**: Community-maintained static snapshot (versioned via `dataset_imports.dataset_version`).
9. **Licensing & Usage Restrictions**: Repository code is MIT; underlying MTC schedule redistribution rights remain unverified for commercial use — attribution required.
10. **Integration Feasibility**: **High (Already Integrated)** via `scripts/gtfs-ingest/import_gtfs.py` and `StaticGtfsOperatorAdapter`.

### Source 2: Chennai Metro Rail (CMRL) & Suburban Rail (SRR) Static GTFS (`ungalsoththu/ChennaiGTFS`)
1. **Provider Name**: Chennai Metro Rail Limited (CMRL) / Southern Railway Suburban (SRR), mirrored via `ungalsoththu/ChennaiGTFS`
2. **Official Documentation / Source URL**: `https://github.com/ungalsoththu/ChennaiGTFS` (`cmrl-gtfs.zip`, `srr-gtfs.zip`) and `https://chennaimetrorail.org/`
3. **Available Transport Data**: Static metro & suburban rail stations, lines, trips, stop_times, and calendars.
4. **Authentication Requirements**: None for the static GTFS mirror.
5. **API Parameters**: N/A (GTFS `.zip` files with `CMRL-` and `SRR-` ID prefixes).
6. **Response Structure**: Standard GTFS Static CSV files (`route_type = 1` for Metro, `route_type = 2` for Rail).
7. **Rate Limits**: Offline batch ingestion.
8. **Data Freshness**: Static snapshot derived from CUMTA / published timetables.
9. **Licensing & Usage Restrictions**: Community mirror (MIT repo); requires explicit attribution and verification before production deployment.
10. **Integration Feasibility**: **High** — `transport_modes`, `raptorEngine.ts` (`METRO` / `RAIL`), and `data_sources` are already prepared.

### Source 3: Official Chennai MTC Portal (`mtcbus.tn.gov.in`) & Consumer Apps
1. **Provider Name**: Metropolitan Transport Corporation (Chennai) Ltd.
2. **Official Documentation / Source URL**: `https://mtcbus.tn.gov.in/`
3. **Available Transport Data**: Web-based route/fare lookup for commuters; live ETAs are only surfaced inside proprietary consumer apps (e.g., Chennai One / Chalo).
4. **Authentication Requirements**: Proprietary / undocumented internal endpoints (not an open developer API).
5. **API Parameters**: None documented publicly.
6. **Response Structure**: HTML web pages / proprietary app payloads.
7. **Rate Limits**: Undocumented; scraping or bypassing auth is prohibited.
8. **Data Freshness**: Live in consumer apps, unavailable as an open feed.
9. **Licensing & Usage Restrictions**: No open developer license.
10. **Integration Feasibility**: **Infeasible for Live API** — `supports_live_tracking` remains `FALSE` for MTC Chennai (`StaticGtfsOperatorAdapter`).

### Source 4: Coimbatore City Bus Services (TNSTC Coimbatore)
1. **Provider Name**: Tamil Nadu State Transport Corporation — Coimbatore Division
2. **Official Documentation / Source URL**: `https://www.tnstc.in/` (Division contact: `tnstccbetrf@gmail.com`)
3. **Available Transport Data**: No public GTFS static feed, no public REST API, and no GTFS-RT feed verified.
4. **Authentication Requirements**: N/A (no public API).
5. **API Parameters**: N/A.
6. **Response Structure**: N/A.
7. **Rate Limits**: N/A.
8. **Data Freshness**: N/A.
9. **Licensing & Usage Restrictions**: Institutional data-sharing request required.
10. **Integration Feasibility**: **Blocked (Pending Official/Verified Dataset)** — City remains in `integration_pending` state with zero fabricated routes.

### Source 5: Madurai City Bus Services (TNSTC Madurai)
1. **Provider Name**: Tamil Nadu State Transport Corporation — Madurai Division
2. **Official Documentation / Source URL**: `https://www.tnstc.in/` (Division contacts: `mducomml20@gmail.com`, `tnstcmduotrs@gmail.com`)
3. **Available Transport Data**: No public GTFS static feed or public API verified.
4. **Authentication Requirements**: N/A.
5. **API Parameters**: N/A.
6. **Response Structure**: N/A.
7. **Rate Limits**: N/A.
8. **Data Freshness**: N/A.
9. **Licensing & Usage Restrictions**: Institutional data-sharing request required.
10. **Integration Feasibility**: **Blocked (Pending Official/Verified Dataset)** — City remains in `integration_pending` state.

### Source 6: Tiruchirappalli & Salem City Bus Services (TNSTC Kumbakonam / Salem)
1. **Provider Name**: TNSTC Kumbakonam (Trichy region) & TNSTC Salem (`tnstcsalemcomml@gmail.com`)
2. **Official Documentation / Source URL**: `https://www.tnstc.in/`
3. **Available Transport Data**: No public GTFS static feed, REST API, or GTFS-RT feed verified.
4. **Authentication Requirements**: N/A.
5. **API Parameters**: N/A.
6. **Response Structure**: N/A.
7. **Rate Limits**: N/A.
8. **Data Freshness**: N/A.
9. **Licensing & Usage Restrictions**: No open feed published.
10. **Integration Feasibility**: **Blocked** — Cities remain in `not_yet_supported` state.

### Source 7: TNSTC / SETC Intercity Portal (`tnstc.in`)
1. **Provider Name**: Tamil Nadu State Transport Corporation / State Express Transport Corporation
2. **Official Documentation / Source URL**: `https://www.tnstc.in/` (`commercial@tnstc.org`)
3. **Available Transport Data**: Consumer web portal for intercity ticket booking, PNR lookup, and cancellation. No open GTFS or developer API.
4. **Authentication Requirements**: Session/CAPTCHA-protected consumer web portal.
5. **API Parameters**: None documented for developers.
6. **Response Structure**: HTML web portal.
7. **Rate Limits**: Protected against automated scraping.
8. **Data Freshness**: Live seat inventory inside booking portal only.
9. **Licensing & Usage Restrictions**: Terms prohibit unauthorized scraping.
10. **Integration Feasibility**: **Infeasible without official MoU / API access**.

### Source 8: OpenStreetMap Overpass API (Supplementary Stop Geometry Only)
1. **Provider Name**: OpenStreetMap Contributors via Overpass API
2. **Official Documentation / Source URL**: `https://wiki.openstreetmap.org/wiki/Overpass_API` (`https://overpass-api.de/api/interpreter`)
3. **Available Transport Data**: Crowdsourced `highway=bus_stop` / `public_transport=platform` nodes and partial route relations across Tamil Nadu cities. **Does NOT contain official departure timetables.**
4. **Authentication Requirements**: None (public read-only endpoint).
5. **API Parameters**: Overpass QL query (`[out:json][bbox:...]; node["highway"="bus_stop"]; out;`).
6. **Response Structure**: JSON / XML OSM elements (`id`, `lat`, `lon`, `tags`).
7. **Rate Limits**: Fair-use slot limits (typically max 2 concurrent requests per IP).
8. **Data Freshness**: Real-time community edits, varies widely by city.
9. **Licensing & Usage Restrictions**: Open Database License (**ODbL 1.0**) — mandatory attribution (`© OpenStreetMap contributors`).
10. **Integration Feasibility**: **Supplementary Only** — Suitable for stop-location reference/geocoding, **never** for generating artificial bus schedules or routing.

### Source 9: Open Government Data (OGD) Platform India (`data.gov.in`)
1. **Provider Name**: National Informatics Centre (NIC) / Government of India
2. **Official Documentation / Source URL**: `https://data.gov.in/`
3. **Available Transport Data**: Verified search returned **no** machine-readable GTFS datasets for Tamil Nadu MTC, TNSTC, or CMRL.
4. **Authentication Requirements**: API key required for catalogued REST resources.
5. **API Parameters / Response Structure / Rate Limits**: N/A (no Tamil Nadu GTFS resources published).
6. **Data Freshness**: N/A.
7. **Licensing & Usage Restrictions**: Government Open Data License – India (GODL) when datasets are published.
8. **Integration Feasibility**: **Unavailable** for Tamil Nadu bus GTFS at this time.
