import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, MapPin, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { StopSummary } from '@ztransit/shared';
import { api, isAbortError } from '../api/client';
import { useCity } from '../context/CityContext';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../components/StatusStates';
import { TransitMap } from '../components/TransitMap';
import { formatDistance } from '../utils/format';

export function NearbyStopsPage() {
  const { selectedCityId, selectedCity } = useCity();
  const [lat, setLat] = useState(selectedCity.center_lat);
  const [lon, setLon] = useState(selectedCity.center_lon);
  const [radius, setRadius] = useState(600);
  const [stopQuery, setStopQuery] = useState('');
  const [mode, setMode] = useState<'nearby' | 'text'>('nearby');
  const [stops, setStops] = useState<StopSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadNearby = async (nextLat: number, nextLon: number, nextRadius: number) => {
    abortRef.current?.abort();
    if (!selectedCity.is_active) {
      setStops([]);
      setLoading(false);
      setError(null);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setMode('nearby');
    setLoading(true);
    setError(null);
    try {
      const res = await api.getNearbyStops(nextLat, nextLon, nextRadius, 25, selectedCityId, controller.signal);
      if (reqId !== reqIdRef.current) return;
      setStops(res.data);
    } catch (err) {
      if (isAbortError(err) || reqId !== reqIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load nearby stops.');
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  };

  const runTextSearch = async (queryText: string) => {
    abortRef.current?.abort();
    if (!selectedCity.is_active) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setMode('text');
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchStops(queryText, 25, selectedCityId, controller.signal);
      if (reqId !== reqIdRef.current) return;
      setStops(res.data);
    } catch (err) {
      if (isAbortError(err) || reqId !== reqIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Stop search failed.');
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  };

  const handleTextSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stopQuery.trim()) {
      void loadNearby(lat, lon, radius);
      return;
    }
    void runTextSearch(stopQuery.trim());
  };

  useEffect(() => {
    setStopQuery('');
    setStops([]);
    setLat(selectedCity.center_lat);
    setLon(selectedCity.center_lon);
    void loadNearby(selectedCity.center_lat, selectedCity.center_lon, radius);
  }, [selectedCityId, selectedCity.is_active]);

  useEffect(() => {
    void loadNearby(lat, lon, radius);
  }, [radius]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLon = Number(pos.coords.longitude.toFixed(5));
        setLat(nextLat);
        setLon(nextLon);
        void loadNearby(nextLat, nextLon, radius);
      },
      (err) => setError(err.message || 'Unable to get GPS location.'),
    );
  };

  const markers = useMemo(
    () =>
      stops.map((s) => ({
        id: s.stop_id,
        lat: s.stop_lat,
        lon: s.stop_lon,
        label: `${s.stop_name}${s.distance_meters !== undefined ? ` (${formatDistance(s.distance_meters)})` : ''}`,
      })),
    [stops],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Nearby {selectedCity.name} Stops</h1>
          <p className="text-sm text-slate-600">
            PostGIS geospatial stop lookup & serving routes in {selectedCity.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={handleUseGps}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          Use My GPS
        </button>
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto]">
        <form onSubmit={handleTextSearch} className="flex gap-2">
          <input
            type="text"
            value={stopQuery}
            onChange={(e) => setStopQuery(e.target.value)}
            placeholder="Search stop by name (e.g. Periyamedu, Koyambedu, Guindy)..."
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Search className="h-4 w-4" />
            Find
          </button>
        </form>

        <div className="flex items-center gap-2">
          <label htmlFor="stop-radius" className="text-xs font-semibold text-slate-600">
            Radius:
          </label>
          <select
            id="stop-radius"
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value={300}>300 m</option>
            <option value={600}>600 m</option>
            <option value={1000}>1 km</option>
            <option value={2000}>2 km</option>
          </select>
        </div>
      </div>

      {loading && <LoadingSpinner label="Querying PostGIS stops..." />}
      {error && (
        <ErrorBanner
          message={error}
          onRetry={() =>
            mode === 'text' && stopQuery.trim()
              ? void runTextSearch(stopQuery.trim())
              : void loadNearby(lat, lon, radius)
          }
        />
      )}

      {!loading && !error && stops.length === 0 && (
        <EmptyState
          title="No bus stops found"
          description={
            !selectedCity.is_active
              ? selectedCity.coverage_notes ??
                `${selectedCity.name} does not have an active stop dataset yet.`
              : mode === 'nearby'
                ? `Try increasing the search radius or searching another ${selectedCity.name} area.`
                : 'No stops matched your search term.'
          }
        />
      )}

      {!loading && !error && stops.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white shadow-sm">
            {stops.map((s) => (
              <li key={s.stop_id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0 text-brand-600" />
                      <h2 className="truncate text-sm font-bold text-slate-900">{s.stop_name}</h2>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Stop ID: {s.stop_id} · {s.stop_lat.toFixed(4)}, {s.stop_lon.toFixed(4)}
                    </p>
                    {s.serving_routes && s.serving_routes.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {s.serving_routes.slice(0, 8).map((r) => (
                          <Link
                            key={r}
                            to={`/routes?q=${encodeURIComponent(r)}`}
                            className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                          >
                            {r}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {s.distance_meters !== undefined && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-800">
                        {formatDistance(s.distance_meters)}
                      </span>
                    )}
                    <ProvenanceBadge provenance={s.provenance} />
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <div className="lg:sticky lg:top-20 lg:self-start">
            <TransitMap center={[lon, lat]} markers={markers} heightClass="h-[28rem]" />
          </div>
        </div>
      )}
    </div>
  );
}
