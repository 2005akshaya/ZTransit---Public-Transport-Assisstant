# Phase 8: ZTransit Frontend Development

This directory documents the **React + TypeScript + Tailwind CSS + MapLibre GL JS** frontend built under [`apps/web/`](../../apps/web/).

## Deliverables

| Deliverable | Location | Contents |
| --- | --- | --- |
| **1. Complete Frontend Source Code** | [`apps/web/src/App.tsx`](../../apps/web/src/App.tsx), [`apps/web/src/pages/`](../../apps/web/src/pages/HomePage.tsx) | All 8 screens: Home, Journey Search, Journey Results, Bus Route Details, Nearby Stops, Map, Schedule Details, and Live Tracking. |
| **2. Responsive Layouts** | [`Layout.tsx`](../../apps/web/src/components/Layout.tsx) | Mobile-first bottom navigation + desktop top bar + Tailwind responsive grids. |
| **3. API Integration** | [`client.ts`](../../apps/web/src/api/client.ts), [`vite.config.ts`](../../apps/web/vite.config.ts) | Typed REST client consuming live `/api/*` endpoints with zero static demonstration transport data. |
| **4. Reusable Component Library** | [`ProvenanceBadge.tsx`](../../apps/web/src/components/ProvenanceBadge.tsx), [`LocationInput.tsx`](../../apps/web/src/components/LocationInput.tsx), [`TransitMap.tsx`](../../apps/web/src/components/TransitMap.tsx), [`StatusStates.tsx`](../../apps/web/src/components/StatusStates.tsx) | Provenance badges, debounced location autocomplete + GPS button, OpenFreeMap MapLibre renderer, and loading/error/empty states. |
| **5, 6 & 7. Loading/Error States, Setup & Checklist** | [`01-frontend-setup-and-verification.md`](01-frontend-setup-and-verification.md) | Setup instructions, build verification, and 8-screen functional verification checklist. |
