# Phase 10: ZTransit Testing and Postman Collection

This directory contains the QA strategy, functional test cases, bug report, and final test results for **ZTransit**, alongside the importable Postman test suite under [`postman/`](../../postman/ZTransit-API.postman_collection.json).

## Deliverables

| Deliverable | Location | Contents |
| --- | --- | --- |
| **1. Postman Collection JSON (`ZTransit API Testing`)** | [`postman/ZTransit-API.postman_collection.json`](../../postman/ZTransit-API.postman_collection.json) | 18 requests across 5 folders (Health, Routes/Stops, Schedules/Journeys, Geocoding/Directions/Live, Negative tests) with `pm.test(...)` assertions and sample responses. |
| **2. Postman Environment JSON** | [`postman/ZTransit-Local.postman_environment.json`](../../postman/ZTransit-Local.postman_environment.json) | Variables (`baseUrl`, `city`, `validRouteId`, `validTripId`, coordinates, `orsApiKey`). |
| **3 & 4. Unit & Integration Test Results** | [`02-qa-and-test-results-report.md`](02-qa-and-test-results-report.md), [`apps/api/tests/`](../../apps/api/tests/integration/endpoints.test.ts) | Captured Vitest + Supertest results across unit and live PostGIS/external API suites. |
| **5 & 6. Functional Test Cases & Bug Report** | [`01-functional-test-cases-and-bug-report.md`](01-functional-test-cases-and-bug-report.md) | 8 end-to-end user journey test cases (`FT-001`–`FT-008`) and real defects caught & resolved during Phases 3–9. |
| **7. Final QA Report** | [`02-qa-and-test-results-report.md`](02-qa-and-test-results-report.md) | Coverage summary, release readiness verdict, and known limitations. |
