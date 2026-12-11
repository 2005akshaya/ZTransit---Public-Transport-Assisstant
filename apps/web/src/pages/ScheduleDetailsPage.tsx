import { useEffect, useState } from 'react';
import { Calendar, Clock } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import type { TripScheduleDto } from '@ztransit/shared';
import { api } from '../api/client';
import { useCity } from '../context/CityContext';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { EmptyState, ErrorBanner, LoadingSpinner } from '../components/StatusStates';
import { formatGtfsTimeShort } from '../utils/format';

const DAY_LABELS: Array<{ key: keyof NonNullable<TripScheduleDto['calendar']>; label: string }> = [
  { key: 'monday', label: 'Mon' },
  { key: 'tuesday', label: 'Tue' },
  { key: 'wednesday', label: 'Wed' },
  { key: 'thursday', label: 'Thu' },
  { key: 'friday', label: 'Fri' },
  { key: 'saturday', label: 'Sat' },
  { key: 'sunday', label: 'Sun' },
];

export function ScheduleDetailsPage() {
  const { tripId, routeId } = useParams<{ tripId?: string; routeId?: string }>();
  const { selectedCityId, selectedCity } = useCity();
  const [trip, setTrip] = useState<TripScheduleDto | null>(null);
  const [departures, setDepartures] = useState<
    Array<{
      trip_id: string;
      direction_id: number;
      service_id: string;
      origin_stop_name: string;
      departure_time: string;
      destination_stop_name: string;
      arrival_time: string;
      provenance: 'scheduled';
    }>
  >([]);
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedCity.is_active) {
      setTrip(null);
      setDepartures([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    if (tripId) {
      api
        .getTripSchedule(tripId, selectedCityId)
        .then((res) => setTrip(res.data))
        .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load trip schedule.'))
        .finally(() => setLoading(false));
    } else if (routeId) {
      api
        .getRouteDepartures(routeId, dateStr, 0, selectedCityId)
        .then((res) => setDepartures(res.data.departures))
        .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load departures.'))
        .finally(() => setLoading(false));
    }
  }, [tripId, routeId, dateStr, selectedCityId, selectedCity.is_active]);

  if (!selectedCity.is_active) {
    return (
      <EmptyState
        title={`Schedules unavailable for ${selectedCity.name}`}
        description={
          selectedCity.coverage_notes ??
          `${selectedCity.name} does not have verified schedule data onboarded yet.`
        }
      />
    );
  }

  if (routeId) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to={`/routes/${routeId}`} className="text-xs font-semibold text-brand-700 hover:underline">
              ← Back to Route Details
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Scheduled Departures</h1>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sched-date" className="text-xs font-semibold text-slate-600">
              Date:
            </label>
            <input
              id="sched-date"
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        {loading && <LoadingSpinner label="Loading scheduled departures..." />}
        {error && <ErrorBanner message={error} />}
        {!loading && !error && departures.length === 0 && (
          <EmptyState
            title="No scheduled trips for this date"
            description="No active service calendar matched this route on the selected date."
          />
        )}

        {!loading && !error && departures.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Departure</th>
                  <th className="px-4 py-3">Origin → Destination</th>
                  <th className="px-4 py-3">Arrival</th>
                  <th className="px-4 py-3">Timetable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departures.map((d) => (
                  <tr key={d.trip_id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {formatGtfsTimeShort(d.departure_time)}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {d.origin_stop_name} → {d.destination_stop_name}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatGtfsTimeShort(d.arrival_time)}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/schedules/${d.trip_id}`}
                        className="text-xs font-semibold text-brand-700 hover:underline"
                      >
                        Stop times →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {trip && (
            <Link to={`/routes/${trip.route_id}`} className="text-xs font-semibold text-brand-700 hover:underline">
              ← Route {trip.route_short_name}
            </Link>
          )}
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            {trip ? `Schedule — Bus ${trip.route_short_name}` : 'Schedule Details'}
          </h1>
          {trip && <p className="text-sm text-slate-600">{trip.route_long_name}</p>}
        </div>
        {trip && <ProvenanceBadge provenance={trip.provenance} />}
      </div>

      {loading && <LoadingSpinner label="Loading trip stop timetable..." />}
      {error && <ErrorBanner message={error} />}

      {!loading && !error && trip && (
        <div className="space-y-4">
          {trip.calendar && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <Calendar className="h-4 w-4 text-brand-600" />
                <span>
                  Service: {trip.service_id} ({trip.calendar.start_date} to {trip.calendar.end_date})
                </span>
              </div>
              <div className="flex gap-1.5">
                {DAY_LABELS.map((d) => {
                  const active = Boolean(trip.calendar?.[d.key]);
                  return (
                    <span
                      key={d.key}
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                        active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {d.label}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Stop Name</th>
                  <th className="px-4 py-3">Arrival</th>
                  <th className="px-4 py-3">Departure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trip.stop_times.map((st) => (
                  <tr key={st.stop_sequence} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-xs font-semibold text-slate-500">
                      {st.stop_sequence}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{st.stop_name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {formatGtfsTimeShort(st.arrival_time)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                      {formatGtfsTimeShort(st.departure_time)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
