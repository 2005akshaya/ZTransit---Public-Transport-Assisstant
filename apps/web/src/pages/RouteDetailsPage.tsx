import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bus, Calendar, Search } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { RouteDetail, RouteSummary } from '@ztransit/shared';
import { api, isAbortError } from '../api/client';
import { useCity } from '../context/CityContext';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../components/StatusStates';
import { TransitMap } from '../components/TransitMap';

export function RouteDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { selectedCityId, selectedCity } = useCity();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [selectedAgencyId, setSelectedAgencyId] = useState<string>('');
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [detail, setDetail] = useState<RouteDetail | null>(null);
  const [selectedPatternIdx, setSelectedPatternIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSelectedAgencyId('');
    setRoutes([]);
    setDetail(null);
    setError(null);
  }, [selectedCityId]);

  const loadRouteData = useCallback(async () => {
    abortRef.current?.abort();
    if (!selectedCity.is_active) {
      setDetail(null);
      setRoutes([]);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setLoading(true);
    setError(null);

    try {
      if (id) {
        const res = await api.getRouteDetail(id, selectedCityId, controller.signal);
        if (reqId !== reqIdRef.current) return;
        setDetail(res.data);
        setSelectedPatternIdx(0);
      } else {
        setDetail(null);
        const res = await api.searchRoutes(
          searchParams.get('q') ?? '',
          30,
          selectedCityId,
          selectedAgencyId || undefined,
          controller.signal
        );
        if (reqId !== reqIdRef.current) return;
        setRoutes(res.data);
      }
    } catch (err) {
      if (isAbortError(err) || reqId !== reqIdRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : id
            ? 'Failed to load route details.'
            : 'Failed to search routes.'
      );
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [id, searchParams, selectedCityId, selectedAgencyId, selectedCity.is_active]);

  useEffect(() => {
    void loadRouteData();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadRouteData]);

  const activePattern = detail?.patterns[selectedPatternIdx];

  const markers = useMemo(
    () =>
      (activePattern?.stops ?? []).map((s) => ({
        id: s.stop_id,
        lat: s.stop_lat,
        lon: s.stop_lon,
        label: `${s.stop_sequence}. ${s.stop_name}`,
      })),
    [activePattern],
  );

  const lines = useMemo(() => {
    if (!activePattern) return [];
    const coords =
      activePattern.geometry?.coordinates ??
      activePattern.stops.map((s) => [s.stop_lon, s.stop_lat] as [number, number]);
    return coords.length >= 2
      ? [
          {
            id: activePattern.pattern_id,
            coordinates: coords,
            color: '#1d4ed8',
            dashed: !activePattern.has_shape_geometry,
          },
        ]
      : [];
  }, [activePattern]);

  if (id) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to="/routes" className="text-xs font-semibold text-brand-700 hover:underline">
              ← Back to Route Search
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {detail ? `Bus ${detail.route_short_name}` : 'Bus Route Details'}
            </h1>
            {detail && <p className="text-sm text-slate-600">{detail.route_long_name}</p>}
          </div>
          {detail && (() => {
            const hasSchedules = detail.availability
              ? detail.availability.schedule_data
              : detail.patterns.length > 0;
            return (
              <div className="flex flex-wrap items-center gap-2">
                {hasSchedules ? (
                  <>
                    <ProvenanceBadge provenance={detail.provenance} />
                    <Link
                      to={`/schedules/route/${detail.route_id}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      View Departures
                    </Link>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                      Route Discovery Only — No Timetable Available
                    </span>
                    <button
                      type="button"
                      disabled
                      title="No timetable data is available for this route"
                      className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-xl bg-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-500"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      View Departures
                    </button>
                  </>
                )}
              </div>
            );
          })()}
        </div>

        {loading && <LoadingSpinner label="Loading ordered stop sequence..." />}
        {error && <ErrorBanner message={error} />}

        {!loading && !error && detail && detail.availability?.schedule_data === false && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Route Discovery Only — No Timetable Available</p>
            <p className="mt-1 text-xs text-amber-800">
              This route is registered in the transit catalog for route discovery, but no scheduled trips or stop times are present in the verified static GTFS feed.
            </p>
          </div>
        )}

        {!loading && !error && detail && (
          <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
            <div className="space-y-4">
              {detail.patterns.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {detail.patterns.map((p, idx) => (
                    <button
                      key={p.pattern_id}
                      type="button"
                      onClick={() => setSelectedPatternIdx(idx)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        idx === selectedPatternIdx
                          ? 'border-brand-600 bg-brand-50 text-brand-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Direction {p.direction_id} ({p.stops.length} stops · {p.trip_count} trips)
                    </button>
                  ))}
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <h2 className="mb-3 text-sm font-bold text-slate-800">
                  Ordered Stops ({activePattern?.stops.length ?? 0})
                </h2>
                <ol className="divide-y divide-slate-100">
                  {(activePattern?.stops ?? []).map((stop) => (
                    <li key={`${stop.stop_sequence}-${stop.stop_id}`} className="flex items-center gap-3 py-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">
                        {stop.stop_sequence}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{stop.stop_name}</p>
                        <p className="text-[11px] text-slate-400">
                          Stop ID: {stop.stop_id} · {stop.stop_lat.toFixed(4)}, {stop.stop_lon.toFixed(4)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="space-y-2 lg:sticky lg:top-20 lg:self-start">
              <TransitMap markers={markers} lines={lines} heightClass="h-96" />
              {!activePattern?.has_shape_geometry && (
                <p className="text-xs text-slate-500">
                  Dashed line connects ordered stops sequentially (road shape polyline not included in static GTFS).
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{selectedCity.name} Transit Routes</h1>
        <p className="mt-1 text-sm text-slate-600">
          {selectedCity.is_active
            ? `Search ${selectedCity.route_count.toLocaleString()} verified routes by route number or terminal name.`
            : selectedCity.coverage_notes ?? `No verified routes onboarded yet for ${selectedCity.name}.`}
        </p>
      </div>

      {selectedCity.operators.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedAgencyId('')}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
              selectedAgencyId === ''
                ? 'bg-brand-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            All Operators
          </button>
          {selectedCity.operators.map((op) => (
            <button
              key={op.agency_id}
              type="button"
              onClick={() => setSelectedAgencyId(op.agency_id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                selectedAgencyId === op.agency_id
                  ? 'bg-brand-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              {op.operator_code ?? op.agency_name}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSearchParams(query.trim() ? { q: query.trim() } : {});
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search route number or corridor (e.g. 21G, 29A, Kilambakkam)..."
          className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm shadow-sm outline-none focus:border-brand-500"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <Search className="h-4 w-4" />
          Search
        </button>
      </form>

      {loading && <LoadingSpinner label={`Searching ${selectedCity.name} routes...`} />}
      {error && <ErrorBanner message={error} onRetry={() => void loadRouteData()} />}
      {!loading && !error && routes.length === 0 && (
        <EmptyState
          title="No matching routes found"
          description={
            selectedCity.is_active
              ? `Try another route code or terminus name in ${selectedCity.name}.`
              : `${selectedCity.name} does not have an active transit dataset yet.`
          }
        />
      )}

      {!loading && !error && routes.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {routes.map((r) => (
            <Link
              key={r.route_id}
              to={`/routes/${r.route_id}`}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-400 hover:shadow"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-bold text-brand-700">
                    <Bus className="h-3.5 w-3.5" />
                    {r.route_short_name}
                  </span>
                  {r.availability?.schedule_data === false ? (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      Route Discovery Only — No Timetable Available
                    </span>
                  ) : (
                    <ProvenanceBadge provenance={r.provenance} />
                  )}
                </div>
                <p className="mt-2.5 text-sm font-medium text-slate-800">{r.route_long_name}</p>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>{r.service_tier}</span>
                <span className="inline-flex items-center gap-1 font-semibold text-brand-700">
                  Stops <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
