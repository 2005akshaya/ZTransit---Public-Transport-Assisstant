# Phase 1: Product Discovery & Requirement Analysis

This folder contains the formal Phase 1 deliverables for **ZTransit** under the Z3Connect Internship Product Development Assignment.

## Core Design Commitments

1. **No Unverified Data Assumptions**: Public availability, completeness, and real-time API access for Chennai (MTC and partner agencies) are never assumed. Data acquisition requires explicit source verification and licensing checks.
2. **Honest Data Provenance**: Static timetables, model-estimated arrivals, and genuine live vehicle telemetry are strictly separated in both backend contracts and UI presentation.
3. **No Fabricated Capabilities**: Features requiring live GPS/GTFS-RT feeds are modularly gated and activate only when verified telemetry exists for a city/operator.
4. **India-First Multi-City Extensibility**: Data schemas, stop/route identifiers, multi-lingual naming, and routing engines are designed around open standards (GTFS / GTFS-RT) and city configuration packs rather than Chennai-hardcoded logic.

## Documents

1. [Product Requirements Document (PRD)](01-product-requirements-document.md)
2. [Functional Requirements Document](02-functional-requirements.md)
3. [Non-Functional Requirements Document](03-non-functional-requirements.md)
4. [Feature Prioritisation Matrix & MVP Scope](04-feature-prioritisation-and-mvp-scope.md)
5. [User Stories & Acceptance Criteria](05-user-stories-and-acceptance-criteria.md)
6. [Success Metrics & Risk Assessment](06-success-metrics-and-risk-assessment.md)
7. [ZTransit Tamil Nadu — Existing Project Audit & Expansion Plan](07-tamil-nadu-expansion-audit.md)
