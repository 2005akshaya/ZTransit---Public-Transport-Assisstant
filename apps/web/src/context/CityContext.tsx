import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { CityConfigDto, CityCoverageStatus } from '@ztransit/shared';
import { api } from '../api/client';
import { getStoredCityId, setStoredCityId } from '../utils/storage';

export const CHENNAI_FALLBACK_CITY: CityConfigDto = {
  city_id: 'chennai',
  name: 'Chennai',
  district_name: 'Chennai',
  state_code: 'TN',
  state_name: 'Tamil Nadu',
  city_type: 'metro',
  timezone: 'Asia/Kolkata',
  center_lat: 13.0827,
  center_lon: 80.2707,
  bbox: { min_lat: 12.5, min_lon: 79.7, max_lat: 13.6, max_lon: 80.45 },
  is_active: true,
  coverage_status: 'schedule_data_available',
  coverage_notes:
    'MTC static bus schedules verified (4,611 routes, 5,580 stops). Live GPS/GTFS-RT unavailable.',
  supports_live_tracking: false,
  attribution_text:
    'Map data © OpenStreetMap contributors (ODbL). Chennai bus schedule data compiled from community MTC GTFS archive.',
  dataset_version: null,
  last_verified_at: null,
  route_count: 4611,
  stop_count: 5580,
  hubs: [
    { hub_id: 'chennai-central', hub_name: 'Chennai Central', hub_lat: 13.0827, hub_lon: 80.2707, hub_type: 'transit_hub' },
    { hub_id: 't-nagar', hub_name: 'T. Nagar', hub_lat: 13.0386, hub_lon: 80.2336, hub_type: 'bus_terminus' },
    { hub_id: 'koyambedu-cmbt', hub_name: 'Koyambedu (CMBT)', hub_lat: 13.0694, hub_lon: 80.2054, hub_type: 'bus_terminus' },
    { hub_id: 'guindy', hub_name: 'Guindy', hub_lat: 13.0087, hub_lon: 80.2126, hub_type: 'transit_hub' },
    { hub_id: 'adyar', hub_name: 'Adyar', hub_lat: 13.0065, hub_lon: 80.2578, hub_type: 'bus_terminus' },
  ],
  operators: [
    {
      agency_id: 'MTC',
      agency_name: 'Metropolitan Transport Corporation (Chennai)',
      agency_url: null,
      agency_timezone: 'Asia/Kolkata',
      supports_live_tracking: false,
      operator_code: 'MTC',
      primary_mode_id: 3,
      mode_code: 'BUS',
      provider_adapter: 'static_gtfs',
    },
  ],
};

export const COVERAGE_BADGE_MAP: Record<
  CityCoverageStatus,
  { label: string; badgeClass: string; summary: string }
> = {
  fully_supported: {
    label: 'Fully supported',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    summary: 'Complete schedules, routes, and verified live vehicle telemetry are active.',
  },
  route_data_available: {
    label: 'Route data available',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    summary: 'Verified route corridors and stop sequences are available; full timetables pending.',
  },
  schedule_data_available: {
    label: 'Schedule data available',
    badgeClass: 'bg-brand-50 text-brand-700 border-brand-200',
    summary: 'Verified static routes, stops, timetables, and RAPTOR planning are active.',
  },
  partial_data_available: {
    label: 'Partial data available',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    summary: 'Selected operators or corridors are available; additional feeds pending.',
  },
  live_tracking_available: {
    label: 'Live tracking available',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    summary: 'Verified real-time GTFS-RT vehicle telemetry is active for one or more operators.',
  },
  integration_pending: {
    label: 'Integration pending',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    summary: 'Registered in Tamil Nadu catalog; transit data audit & ingestion in progress.',
  },
  not_yet_supported: {
    label: 'Not yet supported',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    summary: 'No verified public transit dataset onboarded yet.',
  },
};

interface CityContextValue {
  cities: CityConfigDto[];
  selectedCityId: string;
  selectedCity: CityConfigDto;
  selectCity: (cityId: string) => void;
  loading: boolean;
  error: string | null;
}

const CityContext = createContext<CityContextValue | null>(null);

export function CityProvider({ children }: { children: React.ReactNode }) {
  const [cities, setCities] = useState<CityConfigDto[]>([CHENNAI_FALLBACK_CITY]);
  const [selectedCityId, setSelectedCityId] = useState<string>(() => getStoredCityId());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getCities()
      .then((res) => {
        if (cancelled) return;
        if (res.data.length > 0) {
          setCities(res.data);
          setSelectedCityId((prev) =>
            res.data.some((c) => c.city_id === prev) ? prev : res.data[0].city_id,
          );
        }
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load Tamil Nadu cities.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const selectCity = (cityId: string) => {
    setSelectedCityId(cityId);
    setStoredCityId(cityId);
  };

  const selectedCity = useMemo(
    () => cities.find((c) => c.city_id === selectedCityId) ?? cities[0] ?? CHENNAI_FALLBACK_CITY,
    [cities, selectedCityId],
  );

  const value = useMemo<CityContextValue>(
    () => ({
      cities,
      selectedCityId: selectedCity.city_id,
      selectedCity,
      selectCity,
      loading,
      error,
    }),
    [cities, selectedCity, loading, error],
  );

  return <CityContext.Provider value={value}>{children}</CityContext.Provider>;
}

export function useCity(): CityContextValue {
  const ctx = useContext(CityContext);
  if (!ctx) {
    throw new Error('useCity must be used inside CityProvider');
  }
  return ctx;
}
