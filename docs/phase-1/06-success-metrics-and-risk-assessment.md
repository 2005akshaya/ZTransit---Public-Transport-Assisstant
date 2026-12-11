# 6. Project Success Metrics & Risk Assessment — ZTransit

**Version:** 1.0  
**Scope:** Chennai MVP & Multi-City Expansion Readiness  

---

## 1. Measurable Project Success Criteria (KPIs)

ZTransit measures success across **four balanced pillars**: Data Integrity & Coverage, Routing & Functional Quality, System Performance & Reliability, and User Adoption & Trust.

### 1.1 Data Integrity & Coverage Metrics (Chennai MVP Gate)
| Metric | Definition | MVP Target | Measurement Method |
| --- | --- | --- | --- |
| **Verified Route & Stop Validation Pass Rate** | % of ingested routes and stops passing automated structural, coordinate-bound, and monotonic-time checks | **100%** | Automated GTFS/data-pack validation CI gate |
| **Stop Geocoding Accuracy** | % of active MVP stops within 25 m of physical stop location (audited sample) | **≥ 95%** | Random spatial audit + OSM cross-check |
| **Dataset Freshness Age** | Days since `last_verified_at` for active Chennai static dataset | **≤ 30 days** | Dataset metadata monitor |
| **Provenance Compliance Rate** | % of departure/ETA/tracking responses explicitly tagged `Scheduled`, `Estimated`, or `Live` with zero mislabeling | **100%** | Automated API schema & UI contract tests |

### 1.2 Functional & Routing Quality Metrics
| Metric | Definition | MVP Target | Measurement Method |
| --- | --- | --- | --- |
| **Route & Alias Search Hit Rate** | % of non-gibberish commuter searches returning ≥ 1 relevant route or stop | **≥ 92%** | Anonymized search query telemetry (zero-result logging) |
| **Journey Planner Completion Rate** | % of valid in-boundary A-to-B searches returning ≥ 1 feasible itinerary (0–2 transfers) | **≥ 90%** | Synthetic benchmark test suite across 50+ Chennai O–D pairs |
| **Transfer Feasibility Compliance** | % of recommended transfer itineraries meeting `walk_time + 5 min` buffer | **100%** | Automated routing invariants test suite |

### 1.3 System Performance & Reliability Metrics
| Metric | Definition | MVP Target | Measurement Method |
| --- | --- | --- | --- |
| **Search & Nearby Stop Latency (p95)** | End-to-end API response time for search and geospatial stop lookup | **≤ 200 ms** | Server APM / synthetic probes |
| **Journey Planner Latency (p95)** | End-to-end API response time for A-to-B multi-leg routing | **≤ 1,000 ms** | Server APM / synthetic probes |
| **Core Service Availability** | Uptime during Chennai operating hours (05:00–23:30 IST) | **≥ 99.5%** | Health-check uptime monitoring |
| **Live Feed Fault Isolation** | % of upstream live-feed failures that leave static search/routing 100% functional | **100%** | Chaos/fault-injection testing |

### 1.4 User Adoption, Engagement & Trust Metrics (Post-Launch)
| Metric | Definition | Pilot Target (First 60 Days) | Measurement Method |
| --- | --- | --- | --- |
| **Task Completion Rate (Usability Testing)** | % of test users completing route lookup, nearby stop check, and A-to-B planning unassisted | **≥ 85%** | Moderated user testing (n ≥ 15 Chennai commuters) |
| **Day-7 / Day-30 Retention (Pilot Cohort)** | % of active commuters returning within 7 / 30 days | **≥ 35% (D7) / ≥ 20% (D30)** | Privacy-preserving cohort analytics |
| **Data Discrepancy Report Rate** | Verified stop/route error reports per 1,000 sessions (measures perceived accuracy) | **Trending down** after initial curation | In-app discrepancy log |

### 1.5 Multi-City Expansion Readiness Metric
| Metric | Definition | Target |
| --- | --- | --- |
| **Zero-Code City Onboarding** | Successfully ingesting and serving a second Indian city (e.g., Bengaluru or Coimbatore) using only a City Config Pack + GTFS bundle | **0 core routing/UI code changes** required |

---

## 2. Comprehensive Risk Assessment & Mitigation Matrix

### 2.1 Data & Licensing Risks
| ID | Risk | Likelihood | Impact | Mitigation Strategy |
| --- | --- | --- | --- | --- |
| **R-01** | **No Official Open GTFS / Live GPS API for Chennai MTC** | **High** | **High** | Do not depend on unverified APIs. Design MVP around verified static/curated Layer A datasets; gate Layer C (`Live`) behind adapter flags (`supports_live_tracking = false` by default). Conduct formal Data Discovery & Licensing Audit before Phase 2 engineering. |
| **R-02** | **Stale or Incomplete Timetable / Frequency Data** | **High** | **High** | Support both exact `stop_times` and realistic `frequencies`/headway bands. Display `last_verified_at` and dataset scope transparently; schedule monthly curation audits and add user discrepancy reporting. |
| **R-03** | **Licensing / Terms-of-Service Restrictions on Scraped or Civic Data** | **Medium** | **High** | Prohibit unauthorized scraping. Document license terms for every dataset (e.g., OSM ODbL attribution, open government data licenses) inside City Config Packs before ingestion (`NFR-018`). |
| **R-04** | **Stop Coordinate Drift & Missing Road-Side Polarity** | **High** | **Medium** | Cross-validate stop coordinates against OSM road geometry and directional bearings; group opposite-side poles cleanly; prioritize manual/field verification for top 50 Chennai transit hubs first. |

### 2.2 Technical & Architectural Risks
| ID | Risk | Likelihood | Impact | Mitigation Strategy |
| --- | --- | --- | --- | --- |
| **R-05** | **Routing Engine Generates Unrealistic Transfers** (e.g., crossing 8-lane arterial roads in 1 minute) | **Medium** | **High** | Enforce `transfer_walk_time + minimum_buffer (≥ 5 min)` using pedestrian street-network distances rather than straight-line radius alone. |
| **R-06** | **External Live Feed Degradation / Schema Changes** (when live feeds exist in Chennai or future cities) | **Medium** | **Medium** | Isolate Layer C via strict adapter pattern + circuit breakers (`3 s` timeout); automatically degrade `Stale` (> 90s) → `Hidden` (> 300s) and fall back to Tier 1/Tier 2 seamlessly. |
| **R-07** | **Slow Routing or High Mobile Data Usage on Budget Devices** | **Medium** | **Medium** | Use efficient graph/RAPTOR-style timetable routing in memory, gzip API payloads (`≤ 50 KB`), paginate/compress map geometry, and cache saved routes locally. |
| **R-08** | **Chennai-Specific Assumptions Leaking Into Codebase** | **Medium** | **Medium** | Enforce `city_id` partitioning, UTF-8 multi-script fields, and data-driven service-tier tags from Day 1; validate multi-city readiness in CI using a second test city GTFS fixture. |

### 2.3 Operational & Product Trust Risks
| ID | Risk | Likelihood | Impact | Mitigation Strategy |
| --- | --- | --- | --- | --- |
| **R-09** | **User Confusion Between Scheduled, Estimated & Live Times** | **High** | **High** | Enforce consistent visual badges (`Scheduled` vs. `Estimated` vs. `Live`), tooltips explaining the source, and clear range formatting (`~15–20 min`) for non-live estimates. |
| **R-10** | **Frequent Temporary Diversions (Metro Construction / Monsoon Flooding)** | **Medium** | **Medium** | Provide an admin override/notice banner per corridor/route (`Service Notice`) and fast rollback/patch capability for City Data Packs without full app releases. |
| **R-11** | **Scope Creep Beyond Available Data** (e.g., promising crowd levels or exact traffic ETAs without sensors) | **Medium** | **High** | Enforce the Phase 1 Feature Prioritisation Matrix & Data Gate checklist before accepting any Phase 2/3 feature into sprint execution. |
