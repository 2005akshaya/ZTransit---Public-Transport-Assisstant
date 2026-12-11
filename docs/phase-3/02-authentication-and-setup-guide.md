# 2. Authentication & Environment Configuration Guide — ZTransit

**Version:** 1.0  
**Target Environment:** Local Development / PoC (`poc/`) & Production Backend  

---

## 1. Security & Secrets Hygiene

- **Never hardcode API keys or tokens** in Python, JavaScript, or Git-tracked files.
- All credentials are passed strictly via environment variables (loaded locally from `poc/.env`, which must remain `.gitignore`d).
- Use [`poc/.env.example`](../../poc/.env.example) as the template.

---

## 2. Provider-by-Provider Registration & Setup

### A. OpenRouteService (`ORS_API_KEY`) — Required Only for Hosted Walking Directions
1. Create a free developer account at https://account.heigit.org/.
2. Verify your email and open the **Tokens** dashboard.
3. Generate a free **Standard Plan** API token (`2,000` directions/day, `1,000` geocodes/day).
4. Configure the base URL as **`https://api.heigit.org/openrouteservice`** (do **not** use deprecated `api.openrouteservice.org`).
5. Set in `.env`:
   ```env
   ORS_API_KEY=your_heigit_token_here
   ```
6. Send in HTTP requests as:
   - Header: `Authorization: <ORS_API_KEY>`
   - Header: `Content-Type: application/json`

### B. Mobility Database API (`MOBILITY_DB_REFRESH_TOKEN`) — Optional (Catalog Mirror Available Key-Free)
1. Register for a free API account at https://mobilitydatabase.org/api-login.
2. Copy your **Refresh Token** from the developer portal.
3. Set in `.env`:
   ```env
   MOBILITY_DB_REFRESH_TOKEN=your_refresh_token_here
   ```
4. Exchange the refresh token for a short-lived Bearer JWT via:
   ```http
   POST https://api.mobilitydatabase.org/v1/tokens
   Content-Type: application/json

   {"refresh_token": "<MOBILITY_DB_REFRESH_TOKEN>"}
   ```
5. Pass `Authorization: Bearer <access_token>` on catalog requests.
   > **Note:** Due to the `HeadersOverflowError` (`> 65536 bytes`) observed on `api.mobilitydatabase.org/v1/gtfs_feeds` during Phase 3 validation, ZTransit's ingestion pipeline can consume the official public GitHub catalog repository (`https://github.com/MobilityData/mobility-database-catalogs`) with **zero authentication required**.

### C. Nominatim & OpenStreetMap (`ZTRANSIT_USER_AGENT`) — Mandatory Policy Header
- Nominatim (`nominatim.openstreetmap.org`) and Overpass (`overpass-api.de`) **do not use API keys**, but **strictly require** a unique, descriptive `User-Agent` header identifying your application and contact email. Default library agents (e.g., `Python-urllib/3.11`) risk immediate `403` blocking.
- Set in `.env`:
  ```env
  ZTRANSIT_USER_AGENT=ZTransit-App/0.1 (contact: your-email@domain.com)
  ```
- Enforce a **≥ 1.05 second** mutex/throttle between consecutive Nominatim requests (`_nominatim_lock` in `poc/server.py`).

### D. OpenFreeMap (`tiles.openfreemap.org`) & Photon (`photon.komoot.io`)
- **OpenFreeMap:** Requires **no registration, no API key, and no cookies**. Point MapLibre GL JS directly to `https://tiles.openfreemap.org/styles/liberty`.
- **Photon Demo (`photon.komoot.io`):** Requires no API key for PoC testing; for production, **self-host Photon** using an India/South-India OSM extract behind ZTransit's backend.

### E. Google Maps Platform (`GOOGLE_MAPS_API_KEY`) — Not Used in MVP
- Only needed if a future phase requires Google fallback routing. Requires a Google Cloud Project with an active **Credit Card Billing Account** and restricted API key (`X-Goog-Api-Key`).
