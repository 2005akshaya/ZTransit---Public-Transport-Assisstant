import { useEffect, useState } from 'react';
import { ArrowUpDown, Clock, History, MapPin, Navigation, Search, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { CityProvenanceDto, StopSummary } from '@ztransit/shared';
import { api, isAbortError } from '../api/client';
import { useCity, COVERAGE_BADGE_MAP } from '../context/CityContext';
import { LocationInput } from '../components/LocationInput';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../components/StatusStates';
import { formatDistance } from '../utils/format';
import {
  clearRecentSearches,
  getRecentSearches,
  saveRecentSearch,
  type LocationSelection,
  type RecentJourneySearch,
} from '../utils/storage';

export function HomePage() {
  const navigate = useNavigate();
  const { selectedCityId, selectedCity, selectCity } = useCity();
  const [origin, setOrigin] = useState<LocationSelection>({ label: '' });
  const [destination, setDestination] = useState<LocationSelection>({ label: '' });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentJourneySearch[]>(() =>
    getRecentSearches(selectedCityId),
  );

  const [nearbyStops, setNearbyStops] = useState<StopSummary[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(true);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<CityProvenanceDto | null>(null);
  const defaultHubLabel = selectedCity.hubs[0]?.hub_name ?? `${selectedCity.name} Center`;
  const [nearbyCoordsLabel, setNearbyCoordsLabel] = useState(`${defaultHubLabel} area`);

  const loadNearby = async (lat: number, lon: number, label: string) => {
    if (!selectedCity.is_active) {
      setNearbyStops([]);
      setNearbyLoading(false);
      setNearbyError(null);
      setNearbyCoordsLabel(label);
      return;
    }
    setNearbyLoading(true);
    setNearbyError(null);
    setNearbyCoordsLabel(label);
    try {
      const res = await api.getNearbyStops(lat, lon, 650, 6, selectedCityId);
      setNearbyStops(res.data);
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Unable to load nearby stops.');
    } finally {
      setNearbyLoading(false);
    }
  };

  useEffect(() => {
    setRecent(getRecentSearches(selectedCityId));
    setOrigin({ label: '' });
    setDestination({ label: '' });
    const hubLat = selectedCity.hubs[0]?.hub_lat ?? selectedCity.center_lat;
    const hubLon = selectedCity.hubs[0]?.hub_lon ?? selectedCity.center_lon;
    const hubLabel = `near ${selectedCity.hubs[0]?.hub_name ?? selectedCity.name}`;

    if (selectedCityId === 'chennai' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void loadNearby(
            Number(pos.coords.latitude.toFixed(5)),
            Number(pos.coords.longitude.toFixed(5)),
            'near your location',
          );
        },
        () => {
          void loadNearby(hubLat, hubLon, hubLabel);
        },
        { timeout: 4000 },
      );
    } else {
      void loadNearby(hubLat, hubLon, hubLabel);
    }

    if (!selectedCity.is_active) {
      setProvenance(null);
      return;
    }
    const controller = new AbortController();
    api
      .getCityProvenance(selectedCityId, controller.signal)
      .then((res) => setProvenance(res.data))
      .catch((err) => {
        if (!isAbortError(err)) setProvenance(null);
      });
    return () => controller.abort();
  }, [selectedCityId, selectedCity.is_active]);

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
    setValidationError(null);
  };

  const navigateToResults = (orig: LocationSelection, dest: LocationSelection) => {
    const qs = new URLSearchParams();
    if (orig.lat !== undefined && orig.lon !== undefined) {
      qs.set('originLat', String(orig.lat));
      qs.set('originLon', String(orig.lon));
    }
    qs.set('originQuery', orig.label);

    if (dest.lat !== undefined && dest.lon !== undefined) {
      qs.set('destLat', String(dest.lat));
      qs.set('destLon', String(dest.lon));
    }
    qs.set('destQuery', dest.label);
    navigate(`/results?${qs.toString()}`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (origin.label.trim().length < 2 || destination.label.trim().length < 2) {
      setValidationError('Please enter both a valid starting location and destination.');
      return;
    }
    setValidationError(null);
    saveRecentSearch(origin, destination, selectedCityId);
    setRecent(getRecentSearches(selectedCityId));
    navigateToResults(origin, destination);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-gradient-to-br from-brand-700 via-brand-600 to-blue-700 p-6 text-white shadow-md sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Navigate {selectedCity.name} Transit Reliably
            </h1>
            <p className="mt-1 text-sm text-blue-100">
              {selectedCity.is_active
                ? `${selectedCity.route_count.toLocaleString()} verified static routes across ${selectedCity.operators.map((o) => o.operator_code ?? o.agency_id).join(', ') || selectedCity.name}, PostGIS nearby stops, and multi-transfer journey planning.`
                : selectedCity.coverage_notes ?? 'City dataset onboarding pending.'}
            </p>
          </div>
          <ProvenanceBadge
            provenance={
              !selectedCity.is_active
                ? 'unavailable'
                : selectedCity.supports_live_tracking
                  ? 'live'
                  : 'scheduled'
            }
            className="bg-white/95"
          />
        </div>

        {selectedCity.is_active && provenance && provenance.passenger_notices.length > 0 && (
          <div
            aria-label="Transit data transparency"
            className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white/10 px-3 py-2 text-xs text-blue-50"
          >
            {provenance.passenger_notices.map((notice) => (
              <span key={notice}>• {notice}</span>
            ))}
          </div>
        )}

        {!selectedCity.is_active ? (
          <div className="mt-6 rounded-2xl bg-white p-5 text-slate-900 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${COVERAGE_BADGE_MAP[selectedCity.coverage_status].badgeClass}`}
              >
                {COVERAGE_BADGE_MAP[selectedCity.coverage_status].label}
              </span>
              <span className="text-xs text-slate-500">
                {selectedCity.district_name} District, Tamil Nadu
              </span>
            </div>
            <p className="mt-3 text-sm text-slate-700">
              {selectedCity.coverage_notes ??
                COVERAGE_BADGE_MAP[selectedCity.coverage_status].summary}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              ZTransit never fabricates bus routes, stops, or schedules for cities without verified datasets.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => selectCity('chennai')}
                className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
              >
                Switch to Chennai (Active)
              </button>
              <Link
                to="/cities"
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Explore All Tamil Nadu Cities
              </Link>
            </div>
          </div>
        ) : (
        <form
          onSubmit={handleSearchSubmit}
          className="mt-6 rounded-2xl bg-white p-4 text-slate-900 shadow-lg sm:p-5"
        >
          <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-end">
            <LocationInput
              id="home-origin"
              label="Starting Location"
              placeholder={`e.g. ${selectedCity.hubs[0]?.hub_name ?? selectedCity.name}...`}
              value={origin}
              onChange={setOrigin}
              allowCurrentLocation
            />

            <div className="flex justify-center md:pb-1">
              <button
                type="button"
                onClick={handleSwap}
                aria-label="Swap starting location and destination"
                title="Swap locations"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
              >
                <ArrowUpDown className="h-4 w-4" />
              </button>
            </div>

            <LocationInput
              id="home-destination"
              label="Destination"
              placeholder={`e.g. ${selectedCity.hubs[1]?.hub_name ?? selectedCity.name}...`}
              value={destination}
              onChange={setDestination}
            />
          </div>

          {validationError && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-600">
              {validationError}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/plan"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
            >
              <Clock className="h-3.5 w-3.5" />
              Advanced options (departure/arrival time & sorting)
            </Link>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 sm:w-auto"
            >
              <Search className="h-4 w-4" />
              Search Journeys
            </button>
          </div>
        </form>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <History className="h-4 w-4 text-brand-600" />
              Recent Searches
            </h2>
            {recent.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearRecentSearches(selectedCityId);
                  setRecent([]);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          {recent.length === 0 ? (
            <EmptyState
              title="No recent searches yet"
              description={`Your recent ${selectedCity.name} transit journeys will appear here for one-tap reuse.`}
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigateToResults(item.origin, item.destination)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">
                        {item.origin.label} → {item.destination.label}
                      </p>
                      <p className="text-xs text-slate-500">
                        {new Date(item.timestamp).toLocaleDateString()}
                      </p>
                    </div>
                    <Navigation className="h-4 w-4 shrink-0 text-brand-600" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <MapPin className="h-4 w-4 text-brand-600" />
                Nearby Bus Stops
              </h2>
              <p className="text-xs text-slate-500">Stops {nearbyCoordsLabel}</p>
            </div>
            <Link to="/stops" className="text-xs font-semibold text-brand-700 hover:underline">
              View all →
            </Link>
          </div>

          {nearbyLoading && <LoadingSpinner label={`Finding nearby ${selectedCity.name} stops...`} />}
          {nearbyError && (
            <ErrorBanner
              message={nearbyError}
              onRetry={() =>
                void loadNearby(
                  selectedCity.center_lat,
                  selectedCity.center_lon,
                  `near ${selectedCity.name}`,
                )
              }
            />
          )}
          {!nearbyLoading && !nearbyError && nearbyStops.length === 0 && (
            <EmptyState
              title="No stops found within 650m"
              description="Try expanding your search radius on the Nearby Stops page."
            />
          )}
          {!nearbyLoading && !nearbyError && nearbyStops.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {nearbyStops.map((stop) => (
                <li key={stop.stop_id} className="py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">
                        {stop.stop_name}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(stop.serving_routes ?? []).slice(0, 5).map((r) => (
                          <Link
                            key={r}
                            to={`/routes?q=${encodeURIComponent(r)}`}
                            className="rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                          >
                            {r}
                          </Link>
                        ))}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {formatDistance(stop.distance_meters)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
