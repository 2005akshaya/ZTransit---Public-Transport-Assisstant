# Phase 3: API Validation and Proof of Concept

This directory contains the empirical API validation deliverables and references to the working Proof-of-Concept backend under [`poc/`](../../poc/README.md).

## Deliverables

| Deliverable | Location | Contents |
| --- | --- | --- |
| **1. Working API Proof of Concept** | [`poc/validate_apis.py`](../../poc/validate_apis.py), [`poc/server.py`](../../poc/server.py), [`poc/test_poc_endpoints.py`](../../poc/test_poc_endpoints.py) | Executable zero-dependency Python 3.11 validation runner & HTTP API backend with zero mocked responses. |
| **Raw Captured Evidence** | [`poc/output/validation_results.json`](../../poc/output/validation_results.json), [`poc/output/poc_endpoint_samples.json`](../../poc/output/poc_endpoint_samples.json) | Unmodified HTTP status codes, headers, latencies, and JSON payloads from live runs on 2026-12-11. |
| **2, 3 & 5. API Validation Report, Request/Response & Error Examples** | [`01-api-validation-report.md`](01-api-validation-report.md) | 14-point live verification per API, captured JSON payloads, error responses, latencies, and rate limits. |
| **4. Authentication Guide** | [`02-authentication-and-setup-guide.md`](02-authentication-and-setup-guide.md) | Key registration, `User-Agent` policy compliance, and `.env` configuration. |
| **6 & 7. Data Availability Report & Final API Selection Decision** | [`03-data-availability-and-final-decision.md`](03-data-availability-and-final-decision.md) | Empirical Chennai dataset audit, critical blockers discovered during PoC, and locked-in Phase 4 API stack. |
