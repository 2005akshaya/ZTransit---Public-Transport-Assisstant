# ZTransit Phase 3: API Validation & Proof-of-Concept Backend

This lightweight, zero-dependency Python 3.11 Proof-of-Concept validates genuine third-party APIs and Chennai transit data sources before full application development.

## Files

- [`validate_apis.py`](validate_apis.py): Executes real HTTP requests against Nominatim, Photon, Overpass API, OpenFreeMap, OpenRouteService, OSRM, Mobility Database API, `mtcbus.tn.gov.in`, and Chennai GTFS archives; records raw timings, headers, schemas, and error responses to `output/validation_results.json`.
- [`server.py`](server.py): Local PoC HTTP API (`http://127.0.0.1:8080`) wrapping genuine upstream APIs and the parsed Chennai GTFS static dataset with zero mocked responses.
- [`.env.example`](.env.example): Environment variable template for optional/authenticated APIs (`ORS_API_KEY`, `MOBILITY_DB_REFRESH_TOKEN`, `GOOGLE_MAPS_API_KEY`).

## Running the Validation Script

```powershell
python poc\validate_apis.py
```

## Running the PoC Backend Server

```powershell
python poc\server.py
```

### PoC Endpoints

| Endpoint | Backing Source |
| --- | --- |
| `GET /api/health` | Local GTFS stats & configured API capability flags |
| `GET /api/geocode?q=T.+Nagar` | Nominatim `/search` (rate-limited at 1 req/s) |
| `GET /api/reverse?lat=13.0418&lon=80.2341` | Nominatim `/reverse` |
| `GET /api/autocomplete?q=Guindy` | Photon `/api/` biased to Chennai |
| `GET /api/stops/nearby?lat=13.0827&lon=80.2707&radius_m=600` | Loaded Chennai GTFS `stops.txt` (or `?source=overpass` for live OSM Overpass) |
| `GET /api/routes/search?q=21G` | Loaded Chennai GTFS `routes.txt` |
| `GET /api/routes/schedule?route_id=<id>` | Loaded Chennai GTFS `trips.txt`, `stop_times.txt`, `frequencies.txt` |
| `GET /api/route/walk?from=80.2707,13.0827&to=80.2824,13.0500` | OpenRouteService (when `ORS_API_KEY` set) or OSRM demo fallback |
| `GET /api/transit/live` | Returns `501` honestly (no verified Chennai MTC live feed exists) |
