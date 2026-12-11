import { useEffect, useMemo, useRef, useState } from 'react';
import { Bus, Search, X } from 'lucide-react';
import type { RouteDetail, RouteSummary, StopSummary } from '@ztransit/shared';
import { api } from '../api/client';
import { useCity } from '../context/CityContext';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { ErrorBanner, EmptyState, LoadingSpinner } from '../components/StatusStates';
import { TransitMap, type MapLine, type MapMarker } from '../components/TransitMap';

export function MapPage() {
  const { selectedCityId, selectedCity } = useCity();
  const cityHubs = useMemo(
    () =>
      selectedCity.hubs.length > 0
        ? selectedCity.hubs.map((h) => ({ name: h.hub_name, lat: h.hub_lat, lon: h.hub_lon }))
        : [{ name: selectedCity.name, lat: selectedCity.center_lat, lon: selectedCity.center_lon }],
    [selectedCity],
  );
  const [selectedHub, setSelectedHub] = useState(cityHubs[0]);
  const [nearbyStops, setNearbyStops] = useState<StopSummary[]>([]);
  const [routeQuery, setRouteQuery] = useState('');
  const [routeMatches, setRouteMatches] = useState<RouteSummary[]>([]);
  const [activeRoute, setActiveRoute] = useState<RouteDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastVerifiedAt, setLastVerifiedAt] = useState<string | null>(null);

  // Client-side caches to prevent redundant API calls when switching hubs/routes
  const hubCacheRef = useRef<Map<string, StopSummary[]>>(new Map());
  const routeCacheRef = useRef<Map<string, RouteDetail>>(new Map());

  useEffect(() => {
    setActiveRoute(null);
    setRouteMatches([]);
    setSelectedHub(cityHubs[0]);
  }, [selectedCityId, cityHubs]);

  useEffect(() => {
    if (!selectedCity.is_active) {
      setNearbyStops([]);
      setLoading(false);
      setError(null);
      return;
    }
    const cacheKey = `${selectedCityId}:${selectedHub.name}`;
    const cached = hubCacheRef.current.get(cacheKey);
    if (cached) {
      setNearbyStops(cached);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    api
      .getNearbyStops(selectedHub.lat, selectedHub.lon, 900, 35, selectedCityId)
      .then((res) => {
        hubCacheRef.current.set(cacheKey, res.data);
        setNearbyStops(res.data);
        setLastVerifiedAt(res.meta.last_verified_at);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load stops for map.'))
      .finally(() => setLoading(false));
  }, [selectedHub, selectedCityId, selectedCity.is_active]);

  const handleRouteSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routeQuery.trim() || !selectedCity.is_active) return;
    try {
      const res = await api.searchRoutes(routeQuery.trim(), 6, selectedCityId);
      setRouteMatches(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Route search failed.');
    }
  };

  const handleSelectRoute = async (routeId: string) => {
    setRouteMatches([]);
    const cacheKey = `${selectedCityId}:${routeId}`;
    const cached = routeCacheRef.current.get(cacheKey);
    if (cached) {
      setActiveRoute(cached);
      return;
    }
    try {
      const res = await api.getRouteDetail(routeId, selectedCityId);
      routeCacheRef.current.set(cacheKey, res.data);
      setActiveRoute(res.data);
      setLastVerifiedAt(res.meta.last_verified_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load route geometry.');
    }
  };

  const markers: MapMarker[] = useMemo(() => {
    if (activeRoute && activeRoute.patterns[0]) {
      return activeRoute.patterns[0].stops.map((s) => ({
        id: `r-${s.stop_id}`,
        lat: s.stop_lat,
        lon: s.stop_lon,
        label: `${activeRoute.route_short_name} · #${s.stop_sequence} ${s.stop_name}`,
        kind: 'stop',
      }));
    }
    return nearbyStops.map((s) => ({
      id: s.stop_id,
      lat: s.stop_lat,
      lon: s.stop_lon,
      label: `${s.stop_name} (${(s.serving_routes ?? []).slice(0, 4).join(', ') || 'Stop'})`,
      kind: 'stop',
    }));
  }, [activeRoute, nearbyStops]);

  const lines: MapLine[] = useMemo(() => {
    const p = activeRoute?.patterns[0];
    if (!p) return [];
    const coords =
      p.geometry?.coordinates ?? p.stops.map((s) => [s.stop_lon, s.stop_lat] as [number, number]);
    return coords.length >= 2
      ? [
          {
            id: p.pattern_id,
            coordinates: coords,
            color: '#1d4ed8',
            dashed: !p.has_shape_geometry,
          },
        ]
      : [];
  }, [activeRoute]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{selectedCity.name} Transit Map</h1>
          <p className="text-sm text-slate-600">
            GPU-rendered stop layers & route geometries over OpenFreeMap vector tiles.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ProvenanceBadge provenance={selectedCity.is_active ? 'scheduled' : 'unavailable'} />
          <ProvenanceBadge provenance="unavailable" />
        </div>
      </div>

      {!selectedCity.is_active && (
        <EmptyState
          title={`Transit stops & route overlays unavailable for ${selectedCity.name}`}
          description={
            selectedCity.coverage_notes ??
            `${selectedCity.name} does not have verified stop or route geometry onboarded yet.`
          }
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {cityHubs.map((hub) => (
            <button
              key={hub.name}
              type="button"
              onClick={() => {
                setActiveRoute(null);
                setSelectedHub(hub);
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                !activeRoute && selectedHub.name === hub.name
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {hub.name}
            </button>
          ))}
        </div>

        <form onSubmit={handleRouteSearch} className="relative flex items-center gap-1.5">
          <input
            type="text"
            value={routeQuery}
            onChange={(e) => setRouteQuery(e.target.value)}
            placeholder="Overlay route (e.g. 21G, 29A)..."
            className="w-48 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            aria-label="Overlay bus route on map"
            className="rounded-xl bg-brand-600 p-1.5 text-white hover:bg-brand-700"
          >
            <Search className="h-4 w-4" />
          </button>

          {routeMatches.length > 0 && (
            <ul className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
              {routeMatches.map((r) => (
                <li key={r.route_id}>
                  <button
                    type="button"
                    onClick={() => void handleSelectRoute(r.route_id)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-brand-50"
                  >
                    <Bus className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                    <span className="font-bold text-brand-700">{r.route_short_name}</span>
                    <span className="truncate text-slate-600">{r.route_long_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
      </div>

      {activeRoute && (
        <div className="flex items-center justify-between rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-xs text-brand-800">
          <span>
            Overlaying <strong>Bus {activeRoute.route_short_name}</strong> —{' '}
            {activeRoute.route_long_name} ({activeRoute.patterns[0]?.stops.length ?? 0} stops)
          </span>
          <button
            type="button"
            onClick={() => setActiveRoute(null)}
            className="inline-flex items-center gap-1 font-semibold hover:underline"
          >
            <X className="h-3.5 w-3.5" /> Clear overlay
          </button>
        </div>
      )}

      {lastVerifiedAt && (
        <p className="text-[11px] text-slate-500">
          Static stop & route data verified: {new Date(lastVerifiedAt).toLocaleString()}
        </p>
      )}

      {error && <ErrorBanner message={error} />}
      {loading ? (
        <LoadingSpinner label={`Loading stops around ${selectedHub.name}...`} />
      ) : (
        <TransitMap
          center={[selectedHub.lon, selectedHub.lat]}
          zoom={14}
          markers={markers}
          lines={lines}
          heightClass="h-[34rem]"
        />
      )}
    </div>
  );
}
