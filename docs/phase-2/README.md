# Phase 2: Third-Party API Research and Comparison

This directory contains the Phase 2 technical discovery deliverables for **ZTransit**, evaluating genuine third-party APIs, open datasets, and self-hosted open-source engines for Chennai (MVP) and pan-India expansion.

## Specifications vs. Actual Providers (Critical Distinction)

Before evaluating providers, ZTransit explicitly separates **open data specifications** from **operational APIs/data providers**:

| Standard / Specification | Maintained By | What It Is | What It Is **Not** |
| --- | --- | --- | --- |
| **GTFS Schedule (Static)** | MobilityData / transit community (`gtfs.org`) | A standardized CSV/ZIP schema (`agency.txt`, `stops.txt`, `routes.txt`, `trips.txt`, `stop_times.txt`, `frequencies.txt`, `calendar.txt`) for schedules & stops. | Not a live API or hosted dataset; requires a specific agency or catalog to publish valid files. |
| **GTFS Realtime (GTFS-RT)** | MobilityData (`gtfs.org`) | A Protocol Buffers (`.pb`) schema for `VehiclePositions`, `TripUpdates`, and `ServiceAlerts`. | **Does not provide live bus locations by itself**; an agency (like Delhi OTD) must operate GPS hardware and expose a live `.pb` feed. |
| **Beckn / ONDC Mobility Protocol** | ONDC / Beckn Foundation | An open transactional protocol for mobility discovery & ticket booking across buyer/seller apps. | Not a raw static timetable or stop-sequence bulk download API. |

## Deliverables

1. **[API Research Report](01-api-research-report.md)** — 16-point technical evaluation across all 9 capability categories and candidate providers (MTC Chennai, CUMTA, `data.gov.in`, Delhi OTD, ONDC, Mobility Database, OpenStreetMap/Overpass/Tile Servers, OpenFreeMap, Nominatim, Photon, OpenRouteService, OpenTripPlanner, and Google Maps Platform).
2. **[API Comparison & Pricing Matrix](02-api-comparison-and-pricing-matrix.md)** — Suitability classifications (`Suitable for MVP`, `Suitable for future expansion`, `Unsuitable for our current requirements`), free-tier/pricing comparison, and consolidated official documentation links.
3. **[Recommended Stack, Justifications & Unresolved Gaps](03-recommended-stack-and-unresolved-gaps.md)** — Smallest practical API stack, feature-by-feature justification, fallback behavior, and unresolved Chennai data availability questions.
