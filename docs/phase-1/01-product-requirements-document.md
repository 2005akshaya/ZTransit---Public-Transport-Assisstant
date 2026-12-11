# 1. Product Requirements Document (PRD) — ZTransit

**Version:** 1.0  
**Phase:** Phase 1 — Product Discovery & Requirement Analysis  
**Project:** ZTransit (Z3Connect Internship Product Development Assignment)  
**Initial Geography:** Chennai, Tamil Nadu, India (Multi-city India expansion ready)  

---

## 1. Executive Summary

**ZTransit** is a public transport assistant built to help daily commuters, students, tourists, and occasional riders navigate urban bus networks reliably—starting in **Chennai, Tamil Nadu, India** and engineered for expansion across other Indian cities.

Public bus travel in Indian metropolitan cities suffers from fragmented route information, inconsistent stop naming, opaque transfer options, and unreliable expectations around arrival times. Many transit apps either over-promise live tracking using simulated/guessed locations or fail completely when an agency does not publish real-time APIs.

ZTransit solves this through **verifiable baseline transit intelligence** (routes, stops, schedules, transfers, duration) combined with **strictly honest data provenance**: clearly distinguishing between **Static Schedules**, **Estimated Arrivals**, and **Genuine Live Vehicle Tracking** (displayed *only* when verified real-time telemetry is available).

---

## 2. Problem Statement & Real-World Problems Solved

Urban bus commuters in Chennai (and comparable Indian cities) encounter the following real-world barriers:

| ID | Real-World Problem | Impact on Commuters | How ZTransit Addresses It |
| --- | --- | --- | --- |
| **P1** | **Opaque Route & Stop Discovery** | Bus route numbers (e.g., `21G`, `29C`, `M70`, `570`, Deluxe/AC/Express variants) and local stop names vary across signage, colloquial names, and maps. Riders cannot easily tell which bus serves a corridor or which direction a stop serves. | Unified route/stop search supporting route codes, service types, colloquial aliases, directional stop grouping, and GPS-based nearby stop discovery. |
| **P2** | **Difficulty Planning Multi-Leg Journeys** | Direct buses do not connect all origin–destination pairs. Commuters rely on word-of-mouth to figure out where to transfer, how long walking between transfer stops takes, and total door-to-door travel time. | Origin-to-destination journey planner computing direct and 1–2 transfer itineraries with walking leg distances, transfer wait estimates, and total duration. |
| **P3** | **Schedule & Frequency Uncertainty** | Riders often do not know first/last bus timings, headway intervals (e.g., every 10–15 min vs. hourly), or weekday vs. weekend differences, leading to missed connections or stranded late-evening travel. | Clear schedule & headway viewer showing first/last departure, service frequency windows, and explicit service-calendar applicability. |
| **P4** | **Misleading "Fake Live" Tracking in Existing Tools** | Some consumer apps extrapolate static timetables onto a moving map icon and present it as live tracking, eroding rider trust when buses do not arrive. | Strict **Three-Tier Provenance Model** that separates `Scheduled`, `Estimated`, and `Live` states—never rendering simulated buses as live vehicles. |
| **P5** | **Data Fragmentation & City-Specific Hardcoding** | Tools built around one city's informal spreadsheet or proprietary format break when expanded to another Indian city (e.g., Bengaluru, Hyderabad, Kochi, Pune). | City-agnostic internal model aligned with **GTFS Static** (and optional **GTFS-RT**), isolated via per-city data ingestion adapters and configuration packs. |
| **P6** | **Connectivity & Device Constraints** | Commuters often check routes on entry-level Android devices over patchy 3G/4G connections at crowded bus stands. | Lightweight payload design, local caching of stop/route indexes, and offline-friendly saved routes/recent searches. |

---

## 3. Target Users & Requirements

### 3.1 Primary User Segments

1. **Daily Office & Industrial Commuters (High Frequency)**
   - **Profile:** Travel fixed or semi-fixed corridors 5–6 days/week; price- and time-sensitive.
   - **Needs:** Fast access to saved routes/stops, reliable first/last bus times, quick fallback routes when a primary bus is missed, minimal taps to check next departure.
2. **College Students & Young Professionals (Moderate–High Frequency)**
   - **Profile:** Travel across campuses, hostels, coaching centers, and transit hubs; comfortable with mobile apps.
   - **Needs:** Multi-leg transfer guidance, affordable/non-AC vs. AC/Express route filtering, nearby stop discovery with walking directions.
3. **Occasional Riders, Migrants & Visitors (Low Frequency)**
   - **Profile:** Unfamiliar with Chennai's colloquial stop names (e.g., "Broadway", "CMB", "Guindy Industrial Estate", "Tidel Park") and route numbering conventions.
   - **Needs:** Landmark-based A-to-B journey planning, clear stop landmarks/orientations (which side of the road to wait on), simple transfer instructions, bilingual/transliterated search tolerance.
4. **Transit Operations / Data Curators (Internal / Admin Persona)**
   - **Profile:** ZTransit engineering/data operations team maintaining datasets for Chennai and onboarding new cities.
   - **Needs:** Dataset validation pipelines, freshness monitoring, ability to toggle live feed adapters per agency without redeploying the client app, error reporting triage from users.

---

## 4. Geographical Scope & Multi-City Architecture Principles

### 4.1 Initial Scope: Chennai, Tamil Nadu, India
- **Primary Focus:** Urban bus network in the Chennai Metropolitan Area (operated primarily by Metropolitan Transport Corporation — MTC, subject to data availability verification).
- **Important Constraint:** ZTransit **does not assume** that MTC Chennai provides publicly available, open-licensed GTFS static feeds or real-time GPS/GTFS-RT APIs. Before implementation, Phase 2/Data Discovery must audit publicly available open datasets, civic data portals, OpenStreetMap (OSM) bus stop/route relations, and official agency channels to determine exact coverage and licensing.
- **Boundary Handling:** Stops and routes must handle major Chennai transit nodes (e.g., Koyambedu/CMBT, Broadway, Tambaram, Guindy, Adyar, T. Nagar, Thiruvanmiyur, Velachery, Sholinganallur, Kilambakkam) as well as directional pairs (Up/Down or Inbound/Outbound stops on opposite sides of arterial roads like Anna Salai, OMR, GST Road, ECR).

### 4.2 Expansion Scope: Other Indian Cities
To ensure seamless expansion (e.g., Bengaluru, Coimbatore, Madurai, Hyderabad, Pune, Kochi):
- **Tenant/City Isolation:** Every city is modeled as an independent **City Configuration Pack** (`city_id`, bounding box, timezone `Asia/Kolkata`, supported languages/scripts, active agencies, data capabilities manifest).
- **Standardized Core Schema:** All external city data—whether official GTFS, open civic CSVs, or curated OSM+timetable extracts—must normalize into a canonical GTFS-aligned internal schema.
- **No Hardcoded Locales:** Route numbering parsers, fare/service-class tags (Ordinary, Express, Deluxe, AC), and stop aliases must be data-driven rather than hardcoded to Chennai conventions.

---

## 5. Required Transport Datasets

To deliver the six core objectives honestly, ZTransit defines its dataset requirements in **three capability layers**:

### Layer A: Mandatory Baseline Datasets (Required for MVP Launch)
| Dataset | Purpose | Canonical Fields Required | Potential Candidate Sources (To Verify in Data Audit) |
| --- | --- | --- | --- |
| **1. Agencies & Service Classes** | Identify operator & bus tier (e.g., Ordinary, Express, Deluxe, AC) | `agency_id`, `agency_name`, `service_tier`, `timezone` | Official operator disclosures, open civic portals |
| **2. Stops & Platforms** | Nearby stop discovery, map pins, boarding/alighting points | `stop_id`, `stop_name`, `aliases`, `lat`, `lon`, `direction_hint`, `parent_station` | OpenStreetMap (`highway=bus_stop`), civic open data portals, field verification |
| **3. Routes & Directional Patterns** | Bus route search, stop sequences per direction | `route_id`, `route_short_name`, `route_long_name`, `direction_id`, `ordered_stop_ids[]` | Civic transit datasets, OSM `route=bus` relations, published route directories |
| **4. Schedules / Headways & Calendars** | View schedules, calculate journey duration & valid transfers | `trip_id`/`headway_secs`, `start_time`, `end_time`, `stop_times` or `frequencies`, `service_days` | Official published timetables, civic GTFS archives (if available), curated headway tables |
| **5. Pedestrian Road/Footpath Graph** | Walking distance/duration to stops and between transfer stops | Walkable street network (OSM PBF extract for Chennai) | OpenStreetMap (standard ODbL attribution required) |

### Layer B: Optional Enhancement Datasets (Improves Accuracy When Available)
| Dataset | Purpose | Notes |
| --- | --- | --- |
| **6. Route Shapes (Polylines)** | Accurate route path rendering on map and distance calculation | Derived from GPS traces or OSM route ways; fallback to stop-to-stop straight/road-snapped segments if absent. |
| **7. Time-of-Day Speed Profiles** | Refine Tier 2 *Estimated* travel durations during peak vs. off-peak hours | Derived only from verified historical observations or documented speed bands; never fabricated. |
| **8. Multimodal Feeders (Future)** | Connect bus journeys with Suburban Rail, MRTS, and Chennai Metro (CMRL) | Out of MVP bus-first scope unless clean static GTFS is verified in later phases. |

### Layer C: Conditional Real-Time Datasets (Required *Only* for Live Tracking)
| Dataset | Purpose | Strict Gate Condition |
| --- | --- | --- |
| **9. Live Vehicle Positions (e.g., GTFS-RT VehiclePositions)** | Show live bus markers on route map | **Only enabled** if an authenticated, legally permissible, genuine telemetry feed exists with documented refresh cadence. |
| **10. Live Trip Updates (e.g., GTFS-RT TripUpdates)** | Real-time arrival/delay predictions at stops | **Only enabled** if agency/provider publishes live trip predictions or validated GPS-matched ETAs. |

---

## 6. Data Provenance, Accuracy & Freshness Requirements

A foundational rule of ZTransit is **never conflating static, estimated, and live data**.

### 6.1 Three-Tier Information Model

| Tier | Label in UI | Definition | Underlying Data Source | Freshness SLA & Degradation Rule |
| --- | --- | --- | --- | --- |
| **Tier 1** | `Scheduled` | Published departure time or headway window from timetable | Static GTFS `stop_times` / `frequencies` | Static dataset audited at least **monthly** (or upon agency revision); displays dataset `effective_date` / `last_verified_at`. |
| **Tier 2** | `Estimated` | Model-calculated arrival or journey duration | Static schedule + segment speed/headway model | Explicitly marked `Estimated` (e.g., `~14 min (est.)`). Must clearly state it is **not** live GPS tracking. |
| **Tier 3** | `Live` | Real-time bus position and/or telemetry-based ETA | Genuine real-time vehicle feed (GTFS-RT or equivalent) | Telemetry age **≤ 90 seconds** = `Live` (shows `Updated Xs ago`). **91–300 seconds** = `Delayed Signal / Stale`. **> 300 seconds** = hide live pin and fall back to Tier 1/Tier 2 with explicit notice. |

### 6.2 Accuracy Targets
- **Stop Geocoding Accuracy:** ≥ 95% of active stops within **25 meters** of physical boarding point, with correct road-side polarity where directional data exists.
- **Stop Sequence Integrity:** 100% of published MVP routes must have validated ordered stop sequences (no broken loops or inverted terminal directions).
- **Transfer Feasibility:** Minimum transfer buffer (default **5 minutes** + walking time at **1.2 m/s**) enforced so unachievable 30-second transfers are never recommended.

---

## 7. Technical & Operational Challenges

1. **Data Scarcity & Licensing Ambiguity in Chennai:**
   - MTC schedules, real-time bus GPS feeds, and complete GTFS files may not be openly available or may lack clear redistribution licenses.
   - *Design response:* Build a modular ingestion pipeline supporting partial/curated static datasets, transparent "last verified" metadata, and graceful feature gating.
2. **Stop Name Ambiguity & Colloquial Variants:**
   - The same physical stop may appear as `Koyambedu`, `CMBT`, `Puratchi Thalaivar Dr. M.G.R. Bus Terminus`, or `Omni Bus Stand` across datasets and user queries.
   - *Design response:* Alias normalization index, fuzzy/phonetic search, and bilingual/transliterated keyword support (English + Tamil script/transliteration readiness).
3. **Directional Pair Disambiguation:**
   - Boarding on the wrong side of an arterial road sends a commuter in the opposite direction.
   - *Design response:* Model stops with explicit bearing/direction (`Towards Tambaram` vs. `Towards Broadway`) and parent-station grouping.
4. **Irregular Headways vs. Exact Timetables:**
   - High-frequency Indian city routes often operate on headways ("every 10–15 mins") rather than exact minute-by-minute timetables, while long-distance suburban routes run on fixed departures.
   - *Design response:* Native support for both **frequency-based** (`frequencies.txt` semantics) and **schedule-based** (`stop_times.txt` semantics) route representations.
5. **Traffic Variability Affecting Journey Duration:**
   - Chennai peak-hour travel times (e.g., OMR, Guindy, Anna Salai) can vary by 1.5x–2.5x compared to off-peak hours.
   - *Design response:* Display duration **ranges** when using static/estimated profiles rather than falsely precise single-minute guarantees.
6. **Operational Maintenance & Route Drift:**
   - Metro construction (e.g., Chennai Metro Phase 2 corridors), flyover work, and monsoon diversions frequently alter bus stops and routes.
   - *Design response:* Lightweight admin curation workflow + in-app community discrepancy flagging ("Stop moved / Route diverted") reviewed before publishing updates.
