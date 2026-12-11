# 1. Frontend Setup Instructions & Functional Verification Checklist

**Stack:** React 18 + TypeScript + Tailwind CSS + React Router + MapLibre GL JS + OpenFreeMap

---

## 1. Frontend Setup Instructions

### Prerequisites
- Running ZTransit Backend (`npm run dev:api` on `http://127.0.0.1:3000` with `ztransit-postgis` active)
- Node.js `22+`

### Run Development Server
```powershell
npm install
npm run dev:web
```
Vite serves the frontend on `http://localhost:5173` and proxies `/api/*` requests to `http://127.0.0.1:3000`.

### Typecheck & Production Build
```powershell
npm run typecheck
npm run build:web
```

---

## 2. Implemented Screens & Functional Verification Checklist

| # | Screen | Route | Verified Capabilities |
| --- | --- | --- | --- |
| 1 | **Home Page** | `/` | ZTransit branding, Source & Destination `LocationInput` with debounced `/api/geocoding/search`, Swap button, Current GPS Location button (`navigator.geolocation` + `/api/geocoding/reverse`), Search Journeys validation, `localStorage` Recent Searches (with Clear), and live Nearby Stops preview (`/api/stops/nearby`). |
| 2 | **Journey Search Page** | `/plan` | Travel date, Leave Now / Depart At / Arrive By selector, Max Transfers (`0..2`), and Rank By (`fastest`, `fewest_transfers`, `least_walking`). |
| 3 | **Journey Results Page** | `/results` | Live `/api/journeys/search` results showing route number, boarding/alighting stops, intermediate stops count, scheduled departure/arrival, duration range, transfers, walking distance, `ProvenanceBadge` (`Scheduled` / `Estimated`), dataset verification date, sort switcher, and `TransitMap` leg visualization. |
| 4 | **Bus Route Details Page** | `/routes`, `/routes/:id` | Route search (`/api/routes`), Direction `0`/`1` toggle, ordered stop list (`/api/routes/:id`), `TransitMap` stop-to-stop geometry, and link to scheduled departures. |
| 5 | **Nearby Stops Page** | `/stops` | GPS + radius (`300m`–`2km`) PostGIS lookup (`/api/stops/nearby`), stop name search (`/api/stops`), clickable serving route badges, and map markers. |
| 6 | **Map Page** | `/map` | Full OpenFreeMap vector map (`tiles.openfreemap.org/styles/liberty`) with Chennai hub quick-switchers (Central, T. Nagar, CMBT, Guindy, Adyar, Tambaram) and stop markers. |
| 7 | **Schedule Details Page** | `/schedules/:tripId`, `/schedules/route/:routeId` | Active operating days (`Mon–Sun`), service validity dates, departure table, and ordered `stop_times` tagged `Scheduled`. |
| 8 | **Live Tracking Page** | `/live` | Queries `/api/health` and `/api/vehicles/:id/location`; honestly displays *"Live GPS Tracking Unavailable for Chennai"* (`501`) with zero simulated buses and links to scheduled routes. |
