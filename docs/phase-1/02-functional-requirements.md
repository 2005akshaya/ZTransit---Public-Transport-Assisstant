# 2. Functional Requirements Document (FRD) — ZTransit

**Version:** 1.0  
**Scope:** Chennai MVP + Multi-City Extensible Platform  

All functional requirements are tagged with a unique ID, priority (`Must`, `Should`, `Could`, or `Data-Gated`), and applicability.

---

## 1. Bus Route Search & Inspection

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-001** | **Search by Route Number / Code** | Users shall search routes by exact or partial route code (e.g., `21G`, `570`, `M70`, `29C`) with case-insensitive matching and service-tier tags (`Ordinary`, `Express`, `Deluxe`, `AC`). | Must |
| **FR-002** | **Search by Origin, Destination, or Intermediate Stop** | Users shall discover all routes passing through a stop or connecting a named corridor (e.g., typing `Guindy` lists routes serving Guindy). | Must |
| **FR-003** | **Directional Route View** | Selecting a route shall display both directions independently (Direction A → B and Direction B → A) with an explicit direction toggle and ordered stop list. | Must |
| **FR-004** | **Route Map Visualization** | Route details shall display all ordered stops on an interactive map, plus route polyline geometry when shape data is available (or clearly styled stop-to-stop connectors when geometry is unavailable). | Must |
| **FR-005** | **Alias & Fuzzy Search** | Search shall resolve colloquial stop/area aliases (e.g., `CMBT` ↔ `Koyambedu`, `Parrys` ↔ `Broadway`) and tolerate minor spelling errors. | Should |

---

## 2. Nearby Bus Stop Discovery

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-006** | **GPS-Based Nearby Stops** | Given user location permission, the system shall return nearby bus stops within a configurable radius (default 500 m, expandable to 1 km / 2 km), sorted by walking or straight-line distance. | Must |
| **FR-007** | **Manual Map-Center / Pin Stop Discovery** | If location permission is denied or the user wants to inspect another neighborhood, the user shall pan/drop a pin on the map or search an area name to discover stops there. | Must |
| **FR-008** | **Directional Stop Disambiguation** | Nearby stop cards and map markers shall indicate the direction of travel (`Towards Adyar`, `Opposite Side`, or primary heading) and list routes departing from that specific stop pole. | Must |
| **FR-009** | **Walking Distance & Time to Stop** | Each nearby stop shall display estimated walking distance (meters/km) and walking duration (minutes at standard walking speed, e.g., 1.2 m/s), using pedestrian network routing where available. | Should |

---

## 3. Journey Planning (A-to-B Search)

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-010** | **Origin–Destination Input** | Users shall select an Origin and Destination using current GPS location, stop names, landmarks/POIs, or map pin drop. | Must |
| **FR-011** | **Direct & Transfer Route Computation** | The journey planner shall compute feasible itineraries including: (a) walking access to origin stop, (b) 0-transfer (direct), 1-transfer, or up to 2-transfer bus legs, and (c) walking egress to final destination. | Must |
| **FR-012** | **Itinerary Ranking & Filtering** | Itineraries shall be ranked by total journey duration and number of transfers, allowing users to view options (e.g., "Fastest", "Fewest Transfers", "Minimal Walking"). | Must |
| **FR-013** | **Departure Time Selection** | Users shall plan journeys for "Leave Now" (using current day/time) or a future selected date and time ("Depart At") to evaluate weekday/weekend schedule applicability. | Must |
| **FR-014** | **No-Route & Walk-Only Edge Handling** | If origin and destination are within walkable distance (e.g., < 600 m) or no valid transit path exists within configured transfer/time limits, the system shall inform the user clearly instead of returning invalid routes. | Must |

---

## 4. Bus Schedules & Frequency Viewing

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-015** | **Schedule vs. Headway Display** | For each route/stop, the system shall display either exact scheduled departure times (`stop_times`) or published service frequency bands (`every ~10–15 mins`), matching the underlying dataset faithfully. | Must |
| **FR-016** | **First & Last Bus Timings** | Route and stop views shall highlight first bus departure, last bus departure, and active operating days (Weekday / Saturday / Sunday / Holiday). | Must |
| **FR-017** | **Upcoming Departures View** | Selecting a stop shall display upcoming departures per route serving that stop, labeled strictly as `Scheduled` or `Estimated` (or `Live` only when telemetry exists). | Must |
| **FR-018** | **Service Calendar Awareness** | Schedule queries shall automatically respect service calendars (e.g., reduced Sunday services or special holiday timetables) when defined in the dataset. | Should |

---

## 5. Journey Duration & Transfer Calculation

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-019** | **Leg-by-Leg Duration Breakdown** | Every itinerary shall break down: initial walk time, wait time at boarding stop, in-vehicle ride time per leg, transfer walk + transfer buffer time, and final walk time. | Must |
| **FR-020** | **Transfer Feasibility Buffer** | The routing engine shall enforce a configurable minimum transfer time (`transfer_walk_time + minimum_buffer`, default buffer ≥ 5 min) and display transfer stop names and walking instructions between stops. | Must |
| **FR-021** | **Duration Range Display for Non-Live Data** | When journey duration relies on static timetables or historical speed bands without live telemetry, the UI shall present realistic duration estimates/ranges and explicitly tag them as `Scheduled` or `Estimated`. | Must |

---

## 6. Live Bus Tracking & Provenance Enforcement (Strictly Data-Gated)

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-022** | **Capability-Gated Live Map Layer** | The system shall display moving/live vehicle markers on route and stop views **only** when the active city/agency has an enabled, verified real-time feed adapter (`supports_live_tracking = true`). | Data-Gated |
| **FR-023** | **Explicit Provenance Badges** | Every arrival time and vehicle indicator shall render one of three mutually exclusive provenance badges: `Scheduled` (Tier 1), `Estimated` (Tier 2), or `Live` (Tier 3), with hover/tap explanation. | Must |
| **FR-024** | **Telemetry Freshness & Graceful Degradation** | When live tracking is enabled for an agency, each vehicle position shall display telemetry age (`Updated Xs ago`). Data older than 90s shall transition to `Stale`, and data older than 300s shall be suppressed and fall back to Tier 1/2. | Data-Gated |
| **FR-025** | **Clear Unavailable-Live Messaging** | When live tracking is unavailable for a route, agency, or city (including Chennai if no genuine feed is active), the UI shall clearly state *"Live tracking unavailable for this route — showing scheduled/estimated timings"* and never simulate live vehicle motion. | Must |

---

## 7. Multi-City Platform, Curation & Offline Support

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| **FR-026** | **City Selector & Auto-Detection** | Users shall switch between supported Indian cities manually or auto-select based on GPS bounding box; each city loads its own routes, stops, schedules, and capability flags. | Should |
| **FR-027** | **Saved Stops, Routes & Recent Searches** | Users shall bookmark frequent stops and routes locally (and optionally sync if accounts are introduced later) for one-tap access even under weak connectivity. | Should |
| **FR-028** | **Data Discrepancy Reporting** | Users shall submit structured reports (e.g., "Stop location wrong", "Route discontinued", "Incorrect schedule") tied to a specific stop/route ID and dataset version for curator review. | Could |
| **FR-029** | **Dataset Validation & Ingestion Pipeline** | Internal tooling shall validate GTFS/curated CSV packs before publishing (checking orphan stops, coordinate bounds, monotonic stop times, disconnected loops, and provenance metadata). | Must |
