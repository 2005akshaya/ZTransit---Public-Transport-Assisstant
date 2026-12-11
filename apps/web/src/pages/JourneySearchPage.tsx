import { useState } from 'react';
import { ArrowUpDown, Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { JourneySortOption } from '@ztransit/shared';
import { LocationInput } from '../components/LocationInput';
import { EmptyState } from '../components/StatusStates';
import { useCity } from '../context/CityContext';
import { saveRecentSearch, type LocationSelection } from '../utils/storage';

export function JourneySearchPage() {
  const navigate = useNavigate();
  const { selectedCityId, selectedCity, selectCity } = useCity();
  const [origin, setOrigin] = useState<LocationSelection>({ label: '' });
  const [destination, setDestination] = useState<LocationSelection>({ label: '' });
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [timeMode, setTimeMode] = useState<'now' | 'depart' | 'arrive'>('now');
  const [timeValue, setTimeValue] = useState('08:30');
  const [maxTransfers, setMaxTransfers] = useState(2);
  const [sortBy, setSortBy] = useState<JourneySortOption>('fastest');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (origin.label.trim().length < 2 || destination.label.trim().length < 2) {
      setError('Please enter both a valid origin and destination.');
      return;
    }
    setError(null);
    saveRecentSearch(origin, destination, selectedCityId);

    const qs = new URLSearchParams({
      date,
      maxTransfers: String(maxTransfers),
      sortBy,
    });
    if (origin.lat !== undefined && origin.lon !== undefined) {
      qs.set('originLat', String(origin.lat));
      qs.set('originLon', String(origin.lon));
    }
    qs.set('originQuery', origin.label);

    if (destination.lat !== undefined && destination.lon !== undefined) {
      qs.set('destLat', String(destination.lat));
      qs.set('destLon', String(destination.lon));
    }
    qs.set('destQuery', destination.label);

    if (timeMode === 'depart') qs.set('departTime', timeValue);
    if (timeMode === 'arrive') qs.set('arriveTime', timeValue);

    navigate(`/results?${qs.toString()}`);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Plan a Journey in {selectedCity.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Multi-criteria RAPTOR routing across verified {selectedCity.name} transit schedules and walking transfers.
        </p>
      </div>

      {!selectedCity.is_active ? (
        <EmptyState
          title={`Journey planning unavailable for ${selectedCity.name}`}
          description={
            selectedCity.coverage_notes ??
            `${selectedCity.name} (${selectedCity.district_name} District) does not have verified transit schedules onboarded yet.`
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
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
                View City Coverage
              </Link>
            </div>
          }
        />
      ) : (
      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <LocationInput
          id="plan-origin"
          label="Starting Location"
          placeholder="Search stop or landmark (e.g. Periyamedu, T. Nagar)"
          value={origin}
          onChange={setOrigin}
          allowCurrentLocation
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setOrigin(destination);
              setDestination(origin);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            Swap Origin & Destination
          </button>
        </div>

        <LocationInput
          id="plan-dest"
          label="Destination"
          placeholder="Search stop or landmark (e.g. Adyar, Guindy)"
          value={destination}
          onChange={setDestination}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="plan-date" className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              Travel Date
            </label>
            <input
              id="plan-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="plan-transfers" className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              Max Transfers
            </label>
            <select
              id="plan-transfers"
              value={maxTransfers}
              onChange={(e) => setMaxTransfers(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value={0}>Direct buses only (0 transfers)</option>
              <option value={1}>Up to 1 transfer</option>
              <option value={2}>Up to 2 transfers</option>
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="plan-time-mode" className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              Time Preference
            </label>
            <div className="flex gap-2">
              <select
                id="plan-time-mode"
                value={timeMode}
                onChange={(e) => setTimeMode(e.target.value as 'now' | 'depart' | 'arrive')}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="now">Leave Now</option>
                <option value="depart">Depart At</option>
                <option value="arrive">Arrive By</option>
              </select>
              {timeMode !== 'now' && (
                <input
                  aria-label="Preferred time"
                  type="time"
                  value={timeValue}
                  onChange={(e) => setTimeValue(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              )}
            </div>
          </div>

          <div>
            <label htmlFor="plan-sort" className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              Rank Results By
            </label>
            <select
              id="plan-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as JourneySortOption)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="fastest">Fastest journey</option>
              <option value="fewest_transfers">Fewest transfers</option>
              <option value="least_walking">Least walking</option>
            </select>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {error}
          </p>
        )}

        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <Search className="h-4 w-4" />
          Find Bus Journeys
        </button>
      </form>
      )}
    </div>
  );
}
