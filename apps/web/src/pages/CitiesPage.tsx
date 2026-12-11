import { useMemo, useState } from 'react';
import { Building2, Check, MapPin, Radio, Route, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { CityCoverageStatus } from '@ztransit/shared';
import { COVERAGE_BADGE_MAP, useCity } from '../context/CityContext';
import { EmptyState, LoadingSpinner } from '../components/StatusStates';

const STATUS_FILTERS: Array<{ key: 'all' | CityCoverageStatus; label: string }> = [
  { key: 'all', label: 'All Cities' },
  { key: 'schedule_data_available', label: 'Schedule Available' },
  { key: 'integration_pending', label: 'Integration Pending' },
  { key: 'not_yet_supported', label: 'Not Yet Supported' },
];

export function CitiesPage() {
  const { cities, selectedCityId, selectCity, loading } = useCity();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CityCoverageStatus>('all');

  const filteredCities = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cities.filter((city) => {
      if (statusFilter !== 'all' && city.coverage_status !== statusFilter) return false;
      if (!q) return true;
      return (
        city.name.toLowerCase().includes(q) ||
        city.district_name.toLowerCase().includes(q) ||
        city.operators.some(
          (op) =>
            op.agency_name.toLowerCase().includes(q) ||
            (op.operator_code ?? '').toLowerCase().includes(q),
        )
      );
    });
  }, [cities, query, statusFilter]);

  const handleSelectCity = (cityId: string) => {
    selectCity(cityId);
    navigate('/');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tamil Nadu City Discovery</h1>
          <p className="mt-1 text-sm text-slate-600">
            Explore all {cities.length} registered Tamil Nadu cities, districts, transport operators, and verified data coverage.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700">
            {cities.filter((c) => c.is_active).length} Active ·{' '}
            {cities.filter((c) => c.coverage_status === 'integration_pending').length} Pending ·{' '}
            {cities.filter((c) => c.coverage_status === 'not_yet_supported').length} Not Yet Supported
          </span>
        </div>
      </div>

      {/* Coverage Status Legend */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          City Coverage Legend
        </h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(COVERAGE_BADGE_MAP) as CityCoverageStatus[]).map((status) => {
            const meta = COVERAGE_BADGE_MAP[status];
            return (
              <div key={status} className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5">
                <span
                  className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                >
                  {meta.label}
                </span>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">{meta.summary}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by city, district, or operator (e.g. Chennai, Coimbatore, MTC)..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key)}
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                statusFilter === f.key
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading && <LoadingSpinner label="Loading Tamil Nadu city catalog..." />}

      {!loading && filteredCities.length === 0 && (
        <EmptyState
          title="No matching Tamil Nadu cities"
          description="Try clearing the search query or selecting 'All Cities'."
        />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {filteredCities.map((city) => {
          const isSelected = city.city_id === selectedCityId;
          const cov = COVERAGE_BADGE_MAP[city.coverage_status];
          return (
            <div
              key={city.city_id}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-sm transition ${
                isSelected ? 'border-brand-500 ring-2 ring-brand-500/15' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-slate-900">{city.name}</h2>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                          <Check className="h-3 w-3" /> Selected
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                      <Building2 className="h-3.5 w-3.5" />
                      {city.district_name} District, {city.state_name}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cov.badgeClass}`}
                  >
                    {cov.label}
                  </span>
                </div>

                {city.coverage_notes && (
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">{city.coverage_notes}</p>
                )}

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                  <div>
                    <div className="flex items-center justify-center gap-1 text-xs font-bold text-slate-900">
                      <Route className="h-3.5 w-3.5 text-brand-600" />
                      {city.route_count.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-500">Routes</div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-xs font-bold text-slate-900">
                      <MapPin className="h-3.5 w-3.5 text-brand-600" />
                      {city.stop_count.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-500">Stops</div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-xs font-bold text-slate-900">
                      <Radio className="h-3.5 w-3.5 text-slate-500" />
                      {city.supports_live_tracking ? 'Active' : 'Unavailable'}
                    </div>
                    <div className="text-[11px] text-slate-500">Live GPS</div>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Transport Operators
                  </div>
                  {city.operators.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {city.operators.map((op) => (
                        <span
                          key={op.agency_id}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
                        >
                          {op.operator_code ?? op.agency_id} · {op.mode_code ?? 'BUS'}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-slate-400">
                      No verified operator feed onboarded yet.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-400">
                  {city.is_active ? 'Ready for transit search' : 'Catalog preview only'}
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectCity(city.city_id)}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                    isSelected
                      ? 'border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                      : 'bg-brand-600 text-white hover:bg-brand-700'
                  }`}
                >
                  {isSelected ? 'Open City Dashboard' : `Select ${city.name}`}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
