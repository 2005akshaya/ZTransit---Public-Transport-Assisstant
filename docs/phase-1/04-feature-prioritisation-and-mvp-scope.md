# 4. Feature Prioritisation Matrix & MVP Scope — ZTransit

**Version:** 1.0  
**Scope:** Chennai Launch & Multi-City Roadmap  

---

## 1. Feature Prioritisation Matrix

Features are evaluated using **MoSCoW** priority, **Data Dependency** (which data layer is required), and **RICE-inspired Impact/Effort** rationale.

| Feature ID | Feature Name | MoSCoW | Target Phase | Data Dependency | User Value | Effort | Notes / Gating Rule |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **F-01** | Route search by number, name & corridor | Must | **MVP** | Layer A (Static Routes & Stops) | High | Medium | Core entry point for commuters. |
| **F-02** | Directional stop sequence & route map | Must | **MVP** | Layer A (Static Stops/Patterns) | High | Medium | Must separate Inbound/Outbound directions cleanly. |
| **F-03** | GPS + manual nearby bus stop discovery | Must | **MVP** | Layer A (Stops + OSM Walk Graph) | High | Medium | Must handle denied GPS via map pan/search. |
| **F-04** | A-to-B journey planner (0–2 transfers) | Must | **MVP** | Layer A (Static GTFS + Walk Graph) | Very High | High | Core differentiator; computes transfers & walk legs. |
| **F-05** | Schedule, headway & first/last bus viewer | Must | **MVP** | Layer A (Timetables / Headways) | High | Low | Supports both exact times and headway windows. |
| **F-06** | Duration & transfer breakdown with buffers | Must | **MVP** | Layer A (Static + Walk Speed) | High | Medium | Enforces ≥ 5 min transfer buffer + walk time. |
| **F-07** | Provenance badges (`Scheduled` / `Estimated` / `Live`) | Must | **MVP** | Core Platform Contract | Very High | Low | Non-negotiable trust guardrail. |
| **F-08** | GTFS validation & city-pack ingestion CLI/pipeline | Must | **MVP** | Internal Engineering | High | Medium | Enables Chennai launch + multi-city expansion. |
| **F-09** | Stop alias & fuzzy/colloquial search (`CMBT` ↔ `Koyambedu`) | Should | **MVP** | Curated Alias Dictionary | High | Low | Critical for Chennai usability. |
| **F-10** | Saved favorite stops, routes & recent searches (local) | Should | **Phase 2** | Client Storage | High | Low | High retention boost; works offline. |
| **F-11** | Multi-city switcher & city config loader | Should | **Phase 2** | Layer A (2nd City Pack) | Medium | Medium | Architecture built in MVP; UI exposed in Phase 2. |
| **F-12** | Tamil / regional script & bilingual stop labels | Should | **Phase 2** | Localized Stop Dictionary | High | Medium | UTF-8 schema in MVP; full translations in Phase 2. |
| **F-13** | Time-of-day speed profile refinement (`Estimated` ranges) | Could | **Phase 2** | Layer B (Verified Historical Speeds) | Medium | Medium | Activated only with empirical corridor data; tagged `Estimated`. |
| **F-14** | User discrepancy reporting ("Stop moved / wrong timing") | Could | **Phase 2** | Moderation Queue | Medium | Low | Closes curation feedback loop. |
| **F-15** | Live bus locations on route map | **Data-Gated** | **Conditional (Phase 2/3)** | Layer C (Verified GTFS-RT VehiclePositions) | Very High | Medium | **Disabled by default** for Chennai unless genuine live feed is verified. |
| **F-16** | Live telemetry-backed stop ETAs | **Data-Gated** | **Conditional (Phase 2/3)** | Layer C (Verified GTFS-RT TripUpdates) | Very High | Medium | Must degrade to `Scheduled`/`Estimated` if telemetry > 300s old. |
| **F-17** | Multimodal feeder routing (Metro + Suburban Rail + Bus) | Could | **Phase 3** | Layer B (Verified CMRL/Rail GTFS) | High | High | Out of MVP bus-first scope. |
| **F-18** | Fare estimation | Could | **Phase 3** | Verified Official Fare Rules | Medium | Medium | Do not guess fares without official stage/slab tables. |

---

## 2. Strict MVP Scope Definition (Chennai Launch)

The **MVP** is deliberately scoped so that it delivers **100% genuine, verifiable utility** even if **zero real-time bus GPS APIs** are publicly available in Chennai at launch.

### 2.1 Included in MVP
1. **City Foundation (Chennai, Configurable):**
   - GTFS-aligned canonical database and ingestion validator populated with **verified** Chennai bus routes, stops, directional sequences, and static timetables/headways (scoped initially to validated corridors/full network depending on Phase 2 Data Discovery audit coverage).
   - Every dataset record exposes `source_name` and `last_verified_at`.
2. **Route Search & Directional Inspection:**
   - Search by route number, stop name, or colloquial alias.
   - View directional stop lists (`Direction A` / `Direction B`), service class tags, and route stop map.
3. **Nearby Bus Stops:**
   - Locate stops within 500 m / 1 km / 2 km of user GPS or a manually chosen map location.
   - Show directional orientation, walking distance/time, and serving routes.
4. **Journey Planning (A-to-B):**
   - Multi-leg transit routing supporting 0, 1, and 2 transfers + walking access/egress using OSM pedestrian paths.
   - Leg-by-leg breakdown of walk duration, expected wait time (from schedule/headway), ride duration, and transfer buffer.
5. **Schedules & Timings:**
   - Display first/last bus timings, active day types, and exact departures or frequency bands (`Scheduled`).
6. **Honest Provenance & Capability Gating:**
   - Clear `Scheduled` vs. `Estimated` badges on all timings and journey durations.
   - Backend adapter interface (`LiveFeedProvider`) implemented as a clean abstraction, returning `live_available = false` for agencies without verified telemetry so the UI transparently informs users rather than fabricating live pins.

### 2.2 Conditionally Enabled in MVP (Only If Genuine Data Is Verified)
- **Live Bus Locations & Telemetry ETAs (`F-15`, `F-16`):** Only activated in Chennai (or specific routes/agencies) if Data Discovery secures documented, legally permissible, genuine real-time vehicle telemetry meeting freshness SLAs (≤ 90s).

### 2.3 Explicitly Excluded from MVP (Do Not Promise / Out of Scope)
- **Simulated or "Fake Live" Bus Icons:** Strictly prohibited.
- **Bus Crowd / Seat Occupancy Levels:** No verified occupancy sensor feed exists; cannot be promised.
- **Automated Live Diversion / Breakdown Alerts:** Requires official operator alert feeds (GTFS-RT ServiceAlerts).
- **Digital Ticketing / UPI Payments:** Requires commercial payment gateway and MTC/CMRL ticketing integration.
- **Turn-by-Turn Voice Navigation:** Out of scope for transit discovery MVP.
- **Full Multimodal Metro/Suburban Routing:** Deferred to Phase 3 after bus core is proven.
