# 5. User Stories & Acceptance Criteria — ZTransit

**Version:** 1.0  
**Format:** Agile User Stories with Testable `Given / When / Then` Acceptance Criteria  

---

## Epic 1: Bus Route Search & Directional Discovery

### US-01: Search Bus Route by Route Code or Stop
**As a** Chennai commuter,  
**I want to** search for a bus by its route number (e.g., `21G`, `570`) or a stop name/alias (e.g., `CMBT`),  
**So that** I can quickly verify whether a route serves my corridor and check its service tier.

**Acceptance Criteria:**
- **Given** the user is on the Route Search screen in Chennai,  
  **When** they type `21g` or `CMBT`,  
  **Then** matching routes and alias-resolved stops appear within 200 ms (p95), showing route code, origin–destination summary, and service tier (`Ordinary` / `Express` / `Deluxe` / `AC`).
- **Given** a route query matches no active route in the dataset,  
  **When** results load,  
  **Then** the UI shows a clear "No matching routes found in verified Chennai dataset" state with suggestions to search by nearby stop or A-to-B planner.

### US-02: View Ordered Stops by Travel Direction
**As a** first-time rider on a route,  
**I want to** toggle between Direction A → B and Direction B → A and see the ordered stop sequence on a list and map,  
**So that** I know which stop comes before mine and do not board in the opposite direction.

**Acceptance Criteria:**
- **Given** a user opens route `570` (`CMBT` ↔ `Kelambakkam`),  
  **When** the route detail screen loads,  
  **Then** the user can toggle explicitly between `Towards Kelambakkam` and `Towards CMBT`, and the stop list and map markers update in exact boarding order.
- **Given** route shape polyline data is missing for a route in the dataset,  
  **When** the map renders,  
  **Then** stops are still plotted accurately with dashed stop-to-stop connectors and a subtle note indicating approximate path geometry.

---

## Epic 2: Nearby Bus Stop Discovery

### US-03: Find Nearby Stops Using GPS
**As a** commuter standing in an unfamiliar neighborhood,  
**I want to** see nearby bus stops sorted by walking distance along with which buses stop at each pole,  
**So that** I walk to the correct side of the road.

**Acceptance Criteria:**
- **Given** the user grants GPS location permission,  
  **When** they open Nearby Stops,  
  **Then** stops within 500 m (expandable to 1 km / 2 km) are displayed with stop name, directional orientation (`Towards Guindy`), walking distance/time, and serving route badges.
- **Given** two opposing stops share the same intersection name (e.g., `Adyar Depot`),  
  **When** listed in Nearby Stops,  
  **Then** each stop displays distinct directional metadata and routes served so the user can tell them apart.

### US-04: Discover Stops Without GPS Permission
**As a** privacy-conscious user or someone planning a trip from home,  
**I want to** drop a pin on the map or search an area name to see nearby bus stops,  
**So that** I can still discover stops if GPS is off or denied.

**Acceptance Criteria:**
- **Given** location permission is denied or unavailable,  
  **When** the user opens Nearby Stops,  
  **Then** the app prompts without blocking, centers on Chennai (or last area), and updates nearby stops whenever the user pans the map or enters an area name.

---

## Epic 3: Journey Planning (A-to-B), Duration & Transfers

### US-05: Plan a Multi-Leg Journey with Transfer Guidance
**As a** student traveling between two suburbs without a direct bus,  
**I want to** search from Origin to Destination and see direct and transfer options with total duration,  
**So that** I can pick the fastest or simplest itinerary.

**Acceptance Criteria:**
- **Given** a user enters Origin (`Anna Nagar`) and Destination (`Tidel Park`) and selects "Leave Now" or a specific departure time,  
  **When** the journey planner computes results,  
  **Then** up to 5 ranked itineraries (0 to 2 transfers) are returned showing total duration, number of transfers, initial/transfer/final walk times, and individual bus legs.
- **Given** an itinerary includes a transfer from Stop X to Stop Y,  
  **When** the user expands the itinerary,  
  **Then** the app displays the transfer stop name, walking distance/time between stops, and ensures at least a 5-minute transfer buffer above walking time.
- **Given** Origin and Destination are less than 600 m apart,  
  **When** the user runs a journey search,  
  **Then** the system recommends walking directly with estimated walk duration rather than forcing an inefficient bus trip.

### US-06: Distinguish Scheduled vs. Estimated Journey Durations
**As a** daily commuter relying on ZTransit to reach work on time,  
**I want to** know whether a trip duration and wait time are based on a static timetable or an empirical estimate,  
**So that** I can judge how much buffer time to leave.

**Acceptance Criteria:**
- **Given** an itinerary is calculated using static timetables and/or historical headway/speed profiles without live GPS telemetry,  
  **When** displayed in the UI,  
  **Then** every departure and duration shows a `Scheduled` or `Estimated` provenance badge (e.g., `42–55 min · Estimated`) and tapping the badge explains what data backs it.

---

## Epic 4: Bus Schedules & Headway Viewing

### US-07: View Bus Schedules, First/Last Bus & Frequencies
**As an** evening commuter,  
**I want to** see first bus, last bus, and departure frequency for a route on weekdays vs. Sundays,  
**So that** I do not get stranded after the last bus leaves.

**Acceptance Criteria:**
- **Given** a route uses exact timetable departures (`stop_times`),  
  **When** the user views its Schedule tab for a selected day type (Weekday / Saturday / Sunday),  
  **Then** exact departure times from the origin/selected stop are shown with a `Scheduled` badge, along with explicit first and last bus times.
- **Given** a route only has verified headway/frequency data (`frequencies`),  
  **When** the user views its Schedule tab,  
  **Then** time-of-day frequency bands (e.g., `06:00–10:00: every 12 mins`) and first/last bus times are displayed without fabricating fake exact minute-by-minute times.

---

## Epic 5: Live Bus Tracking & Honest Degradation (Data-Gated)

### US-08: View Live Bus Locations Only When Genuine Telemetry Exists
**As a** commuter waiting at a bus stop,  
**I want to** see live bus locations and real-time arrival countdowns when genuine GPS data is available, and clear fallback messaging when it is not,  
**So that** I am never misled by simulated bus icons.

**Acceptance Criteria:**
- **Given** the active agency/route has `supports_live_tracking = true` and fresh telemetry (age ≤ 90 seconds),  
  **When** the user opens the route map or stop departures,  
  **Then** genuine vehicle markers appear on the map with a `Live` badge and telemetry age (`Updated 22s ago`).
- **Given** live telemetry for a vehicle becomes older than 90 seconds (91–300s),  
  **When** the view refreshes,  
  **Then** the vehicle indicator changes to `Stale signal (last seen 3m ago)`, and after > 300s the live pin is hidden and the view falls back to `Scheduled`/`Estimated`.
- **Given** the active agency/route (e.g., Chennai MTC without a verified live feed) has `supports_live_tracking = false`,  
  **When** the user opens the route map or stop departures,  
  **Then** zero live vehicle icons are rendered and a clear notice states: *"Live tracking is not available for this route yet. Showing scheduled/estimated timings."*

---

## Epic 6: Multi-City Readiness & Dataset Operations

### US-09: Onboard a New Indian City via Configuration Pack
**As a** ZTransit Product Manager / Transit Data Engineer,  
**I want to** validate and publish a new city's GTFS bundle and City Configuration Pack without changing application code,  
**So that** ZTransit can expand from Chennai to other Indian cities cleanly.

**Acceptance Criteria:**
- **Given** a valid GTFS archive and `city_config.json` (defining city bounds, timezone, attribution, and `supports_live_tracking` flags) for a second city (e.g., Coimbatore or Bengaluru),  
  **When** the ingestion pipeline runs,  
  **Then** automated checks validate stop coordinates, monotonic stop times, and attribution metadata, and reject invalid packs before overwriting production data.
- **Given** the city pack passes validation and is published,  
  **When** a user selects that city (or opens the app inside its GPS bounding box),  
  **Then** search, nearby stops, schedules, and journey planning operate on that city's dataset seamlessly.
