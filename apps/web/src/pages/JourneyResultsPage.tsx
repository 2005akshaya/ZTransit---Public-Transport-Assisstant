import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bus, Clock, Footprints, Repeat } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { JourneyItinerary, JourneySortOption } from '@ztransit/shared';
import { api, isAbortError, type JourneySearchApiResponse } from '../api/client';
import { useCity } from '../context/CityContext';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../components/StatusStates';
import { TransitMap, type MapLine, type MapMarker } from '../components/TransitMap';
import { formatDistance, formatDuration, formatGtfsTimeShort } from '../utils/format';

export function JourneyResultsPage() {
  const { selectedCityId, selectedCity } = useCity();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<JourneySearchApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const sortBy = (searchParams.get('sortBy') as JourneySortOption) || 'fastest';

  const fetchResults = useCallback(async () => {
    abortRef.current?.abort();
    if (!selectedCity.is_active) {
      setData(null);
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
      const originLat = searchParams.get('originLat');
      const originLon = searchParams.get('originLon');
      const destLat = searchParams.get('destLat');
      const destLon = searchParams.get('destLon');

      const res = await api.searchJourneys(
        {
          city: selectedCityId,
          originLat: originLat ? Number(originLat) : undefined,
          originLon: originLon ? Number(originLon) : undefined,
          originQuery: searchParams.get('originQuery') ?? undefined,
          destLat: destLat ? Number(destLat) : undefined,
          destLon: destLon ? Number(destLon) : undefined,
          destQuery: searchParams.get('destQuery') ?? undefined,
          date: searchParams.get('date') ?? undefined,
          departTime: searchParams.get('departTime') ?? undefined,
          arriveTime: searchParams.get('arriveTime') ?? undefined,
          maxTransfers: searchParams.get('maxTransfers')
            ? Number(searchParams.get('maxTransfers'))
            : 2,
          sortBy,
        },
        controller.signal
      );
      if (reqId !== reqIdRef.current) return;
      setData(res);
      setSelectedId(res.data.itineraries[0]?.id ?? null);
    } catch (err) {
      if (isAbortError(err) || reqId !== reqIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to calculate bus journeys.');
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [searchParams, selectedCityId, selectedCity.is_active, sortBy]);

  useEffect(() => {
    void fetchResults();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchResults]);

  const selectedItinerary: JourneyItinerary | undefined = useMemo(
    () => data?.data.itineraries.find((i) => i.id === selectedId) ?? data?.data.itineraries[0],
    [data, selectedId],
  );

  const mapMarkers: MapMarker[] = useMemo(() => {
    if (!data || !selectedItinerary) return [];
    const markers: MapMarker[] = [
      {
        id: 'orig',
        lat: data.data.origin.lat,
        lon: data.data.origin.lon,
        label: `Origin: ${data.data.origin.label}`,
        color: '#16a34a',
        kind: 'origin',
      },
      {
        id: 'dest',
        lat: data.data.destination.lat,
        lon: data.data.destination.lon,
        label: `Destination: ${data.data.destination.label}`,
        color: '#dc2626',
        kind: 'destination',
      },
    ];
    selectedItinerary.legs.forEach((leg, idx) => {
      if (leg.from_stop) {
        markers.push({
          id: `b-${idx}`,
          lat: leg.from_stop.stop_lat,
          lon: leg.from_stop.stop_lon,
          label: `Board ${leg.route_short_name}: ${leg.from_stop.stop_name}`,
          color: '#2563eb',
        });
      }
      if (leg.to_stop) {
        markers.push({
          id: `a-${idx}`,
          lat: leg.to_stop.stop_lat,
          lon: leg.to_stop.stop_lon,
          label: `Alight ${leg.route_short_name}: ${leg.to_stop.stop_name}`,
          color: '#f59e0b',
        });
      }
    });
    return markers;
  }, [data, selectedItinerary]);

  const mapLines: MapLine[] = useMemo(() => {
    if (!selectedItinerary) return [];
    const lines: MapLine[] = [];
    selectedItinerary.legs.forEach((leg, idx) => {
      if (leg.mode === 'WALK' && leg.geometry) {
        lines.push({
          id: `walk-${idx}`,
          coordinates: leg.geometry.coordinates,
          color: '#64748b',
          dashed: true,
        });
      } else if (leg.mode !== 'WALK' && leg.from_stop && leg.to_stop) {
        lines.push({
          id: `transit-${idx}`,
          coordinates: [
            [leg.from_stop.stop_lon, leg.from_stop.stop_lat],
            [leg.to_stop.stop_lon, leg.to_stop.stop_lat],
          ],
          color: '#1d4ed8',
        });
      }
    });
    return lines;
  }, [selectedItinerary]);

  const handleSortChange = (nextSort: JourneySortOption) => {
    const next = new URLSearchParams(searchParams);
    next.set('sortBy', nextSort);
    setSearchParams(next);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Journey Results</h1>
          {data && (
            <p className="text-xs text-slate-600">
              {data.data.origin.label} → {data.data.destination.label} · {data.data.service_date} ·{' '}
              Computed in {data.data.compute_ms} ms
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="results-sort" className="text-xs font-semibold text-slate-600">
            Sort:
          </label>
          <select
            id="results-sort"
            value={sortBy}
            onChange={(e) => handleSortChange(e.target.value as JourneySortOption)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="fastest">Fastest</option>
            <option value="fewest_transfers">Fewest Transfers</option>
            <option value="least_walking">Least Walking</option>
          </select>
        </div>
      </div>

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <ProvenanceBadge provenance="scheduled" />
            <span>
              Dataset: <strong>{data.meta.dataset_version ?? `${selectedCity.name} GTFS`}</strong>
              {data.meta.last_verified_at
                ? ` · Verified ${new Date(data.meta.last_verified_at).toLocaleDateString()}`
                : ''}
            </span>
          </div>
          <ProvenanceBadge provenance="unavailable" />
        </div>
      )}

      {!selectedCity.is_active && (
        <EmptyState
          title={`Journey planning unavailable for ${selectedCity.name}`}
          description={
            selectedCity.coverage_notes ??
            `${selectedCity.name} does not have an active verified transit schedule yet.`
          }
          action={
            <Link
              to="/cities"
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
            >
              View Tamil Nadu City Coverage
            </Link>
          }
        />
      )}

      {selectedCity.is_active && loading && (
        <LoadingSpinner label={`Calculating optimal ${selectedCity.name} routes & transfers...`} />
      )}
      {selectedCity.is_active && error && (
        <ErrorBanner message={error} onRetry={() => void fetchResults()} />
      )}

      {!loading && !error && data && data.data.itineraries.length === 0 && (
        <EmptyState
          title="No feasible bus journey found"
          description={
            data.data.message ??
            'No bus itineraries matched within 900m access/egress stops and active service schedules.'
          }
          action={
            <Link
              to="/plan"
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Adjust Search Options
            </Link>
          }
        />
      )}

      {!loading && !error && data && data.data.itineraries.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <div className="space-y-4">
            {data.data.itineraries.map((itin) => {
              const isSelected = itin.id === selectedItinerary?.id;
              return (
                <article
                  key={itin.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(itin.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(itin.id);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border bg-white p-4 shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                    isSelected
                      ? 'border-brand-500 ring-2 ring-brand-500/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-slate-900">
                        {formatGtfsTimeShort(itin.departure_time)} –{' '}
                        {formatGtfsTimeShort(itin.arrival_time)}
                      </span>
                      <ProvenanceBadge provenance={itin.provenance} />
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-brand-700">
                        {formatDuration(itin.duration_range_seconds[0])} –{' '}
                        {formatDuration(itin.duration_range_seconds[1])}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {itin.transfers === 0
                          ? 'Direct route'
                          : `${itin.transfers} transfer${itin.transfers > 1 ? 's' : ''}`}{' '}
                        ·{' '}
                        {itin.total_walk_meters === 0
                          ? 'No walking'
                          : `Walk ${formatDistance(itin.total_walk_meters)}`}{' '}
                        ·{' '}
                        {itin.fare?.available
                          ? `${itin.fare.currency_type ?? 'INR'} ${itin.fare.price?.toFixed(2)}`
                          : 'Fare unavailable'}
                      </p>
                    </div>
                  </div>

                  <ol className="mt-3 space-y-2.5">
                    {itin.legs.map((leg, idx) => {
                      const hasPriorBusLeg = itin.legs
                        .slice(0, idx)
                        .some((prior) => prior.mode !== 'WALK');
                      const hasNextBusLeg = itin.legs
                        .slice(idx + 1)
                        .some((next) => next.mode !== 'WALK');
                      const isTransferWalk = leg.mode === 'WALK' && hasPriorBusLeg && hasNextBusLeg;
                      const isTransferBus = leg.mode !== 'WALK' && hasPriorBusLeg;

                      return (
                      <li key={idx} className="flex items-start gap-3 text-sm">
                        {leg.mode === 'WALK' ? (
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <Footprints className="h-4 w-4" aria-hidden="true" />
                          </span>
                        ) : (
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
                            <Bus className="h-4 w-4" aria-hidden="true" />
                          </span>
                        )}

                        <div className="min-w-0 flex-1">
                          {leg.mode === 'WALK' ? (
                            <div className="flex flex-wrap items-center justify-between gap-1 text-slate-700">
                              <span>
                                {isTransferWalk ? 'Transfer walk: ' : 'Walk '}
                                {formatDistance(leg.distance_meters)} (~
                                {formatDuration(leg.duration_seconds)})
                                {leg.from_stop?.stop_name && leg.to_stop?.stop_name
                                  ? ` (${leg.from_stop.stop_name} → ${leg.to_stop.stop_name})`
                                  : ''}
                              </span>
                              <ProvenanceBadge provenance={leg.provenance} />
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {isTransferBus && leg.from_stop?.stop_name && (
                                <p className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  <Repeat className="h-3 w-3" aria-hidden="true" />
                                  Transfer at {leg.from_stop.stop_name}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Link
                                    to={`/routes/${leg.route_id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700 hover:bg-brand-100"
                                  >
                                    {leg.mode} {leg.route_short_name}
                                  </Link>
                                  {leg.agency_name && (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                      {leg.agency_name}
                                    </span>
                                  )}
                                  <span className="text-xs font-medium text-slate-500">
                                    {leg.intermediate_stops_count ?? 0} intermediate stops
                                  </span>
                                </div>
                                {leg.trip_id && (
                                  <Link
                                    to={`/schedules/${leg.trip_id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-xs font-semibold text-brand-700 hover:underline"
                                  >
                                    Schedule →
                                  </Link>
                                )}
                              </div>
                              <p className="text-xs text-slate-700">
                                <strong>Board:</strong> {leg.from_stop?.stop_name} at{' '}
                                {formatGtfsTimeShort(leg.scheduled_departure)}
                              </p>
                              <p className="text-xs text-slate-700">
                                <strong>Alight:</strong> {leg.to_stop?.stop_name} at{' '}
                                {formatGtfsTimeShort(leg.scheduled_arrival)}
                              </p>
                            </div>
                          )}
                        </div>
                      </li>
                      );
                    })}
                  </ol>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Repeat className="h-3 w-3" /> Rank #{itin.ranking.rank} ({itin.ranking.sort_by})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Wait {formatDuration(itin.total_wait_seconds)}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="lg:sticky lg:top-20 lg:self-start">
            <TransitMap markers={mapMarkers} lines={mapLines} heightClass="h-96" />
          </div>
        </div>
      )}
    </div>
  );
}
