# 3. Non-Functional Requirements Document (NFR) — ZTransit

**Version:** 1.0  
**Scope:** Chennai MVP + Multi-City Expansion  

---

## 1. Performance & Responsiveness

| ID | Category | Requirement | Target Metric |
| --- | --- | --- | --- |
| **NFR-001** | Search Latency | Route and stop autocomplete queries shall respond rapidly even over Indian 3G/congested 4G mobile networks. | p95 API latency ≤ **200 ms**; client autocomplete debounce ≤ 150 ms. |
| **NFR-002** | Journey Routing Latency | A-to-B multi-leg journey planning (up to 2 transfers) across a metro-scale bus network (~4,000–6,000 stops, ~800–1,500 route patterns) shall complete quickly. | p95 computation ≤ **600 ms**; end-to-end API response ≤ **1.0 s**. |
| **NFR-003** | Nearby Stops Query | Geospatial radius lookup (`lat/lon` → sorted stops) shall scale cleanly under concurrent commuter load. | p95 API latency ≤ **150 ms** using spatial indexing (e.g., PostGIS / R-tree / H3). |
| **NFR-004** | Payload Efficiency | Initial app boot and mobile API payloads shall stay compact to reduce mobile data usage and parse time on budget Android devices. | Route/stop JSON responses gzipped ≤ **50 KB** per query; static tile/index cache refresh delta-compressed. |

---

## 2. Availability, Reliability & Offline Resilience

| ID | Category | Requirement | Target Metric |
| --- | --- | --- | --- |
| **NFR-005** | Service Uptime | Core routing, stop lookup, and schedule APIs shall remain highly available during peak transit hours (05:00–23:30 IST). | ≥ **99.5%** monthly availability for MVP; ≥ **99.9%** for production multi-city. |
| **NFR-006** | Graceful Feed Failure Isolation | Failure, timeout, or schema drift in an external live telemetry feed (Layer C) must **never** crash or block static route search, schedules, or journey planning. | Circuit breaker opens within **3 s** on upstream live feed failure; automatic fallback to Tier 1/2 within **1 request cycle**. |
| **NFR-007** | Low-Connectivity / Offline Support | Previously viewed schedules, saved stops, and route stop lists shall remain readable offline; app shell shall load gracefully on flaky networks. | 100% of user-saved routes/stops readable with **0 KB** network connectivity after first load. |

---

## 3. Data Integrity, Transparency & Freshness

| ID | Category | Requirement | Target Metric |
| --- | --- | --- | --- |
| **NFR-008** | Zero-Fabrication Integrity | System architecture shall enforce strict schema separation between `static_schedule`, `estimated_prediction`, and `live_telemetry`. No endpoint may coerce estimated or scheduled values into a `live` field. | **0** tolerance for mislabeled provenance in API responses or UI components (enforced by automated contract tests). |
| **NFR-009** | Dataset Versioning & Auditability | Every route, stop, and schedule record served to clients shall be traceable to a `dataset_version`, `source_name`, and `last_verified_at` timestamp. | 100% of published records carry provenance metadata. |
| **NFR-010** | Ingestion Validation Gate | Automated CI/ingestion checks must block malformed transit feeds from overwriting production data (rollback-safe atomic dataset swap). | 100% pass rate on GTFS structural & coordinate-bounding checks prior to release. |

---

## 4. Scalability & Multi-City Extensibility

| ID | Category | Requirement | Target Metric |
| --- | --- | --- | --- |
| **NFR-011** | Multi-City Partitioning | Adding a new Indian city shall require deploying a validated City Configuration Pack + GTFS/data bundle without modifying core routing or UI code. | New city onboarding time ≤ **1 engineering day** once clean static data is prepared. |
| **NFR-012** | Concurrent Traffic Scaling | Stateless API and routing worker tier shall scale horizontally to handle weekday morning (08:00–10:30 IST) and evening (17:30–20:30 IST) spikes. | Support **5x** baseline RPS burst without exceeding NFR-001/002 latency thresholds. |
| **NFR-013** | Standards Compliance | Internal data model shall conform to **GTFS Static** (and **GTFS-RT** for live feeds) so open-source tooling, validators, and external transit feeds integrate cleanly. | 100% compatibility with standard GTFS core files (`agency`, `stops`, `routes`, `trips`, `stop_times`, `calendar`/`frequencies`). |

---

## 5. Usability, Localization & Accessibility

| ID | Category | Requirement | Target Metric |
| --- | --- | --- | --- |
| **NFR-014** | Localization Readiness | UI strings and stop/route name fields shall support UTF-8 multi-script rendering (English + Tamil for Chennai; extensible to Kannada, Telugu, Malayalam, Hindi, Marathi for future cities). | 100% UTF-8 support; zero hardcoded English-only stop assumptions in database schemas. |
| **NFR-015** | Mobile Accessibility | Interactive controls, transit badges (`Scheduled` / `Estimated` / `Live`), and map pins shall meet readability and contrast standards under bright outdoor sunlight. | WCAG 2.1 **AA** contrast ratio (≥ 4.5:1 for text); touch targets ≥ **44×44 px**; color never used as sole status indicator (always paired with text/icon). |
| **NFR-016** | Low-End Device Compatibility | Web/mobile client shall run smoothly on budget smartphones (e.g., 2–3 GB RAM Android devices) without heavy map memory leaks. | Initial bundle ≤ **350 KB** gzipped (web); steady memory usage without crash during 30-min session. |

---

## 6. Security, Privacy & Licensing Compliance

| ID | Category | Requirement | Target Metric |
| --- | --- | --- | --- |
| **NFR-017** | Location Privacy | User GPS coordinates used for nearby stop discovery or A-to-B planning shall not be stored persistently or sold/shared; server logs must anonymize/truncate coordinates. | **0** persistent PII/location history stored server-side without explicit opt-in. |
| **NFR-018** | Data License & Attribution Compliance | All third-party datasets (e.g., OpenStreetMap ODbL, open civic datasets, agency APIs) shall include automated attribution strings configured per City Pack and respect terms of use (no unauthorized scraping). | 100% of active datasets have documented license approval before production activation. |
