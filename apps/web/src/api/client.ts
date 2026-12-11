import type {
  ApiErrorBody,
  ApiMeta,
  CityConfigDto,
  CityProvenanceDto,
  GeocodePlace,
  JourneyItinerary,
  JourneySortOption,
  RouteDetail,
  RouteSummary,
  StopSummary,
  TripScheduleDto,
  VehicleLocationResponse,
} from '@ztransit/shared';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

async function requestJson<T>(url: string, options?: { signal?: AbortSignal }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(url), { signal: options?.signal });
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Unable to reach transit service. Please check your connection and retry.');
  }

  let json: T | ApiErrorBody;
  try {
    json = (await res.json()) as T | ApiErrorBody;
  } catch {
    throw new ApiClientError(res.status, 'INVALID_RESPONSE', `Service returned an unexpected response (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    const errBody = json as ApiErrorBody;
    throw new ApiClientError(
      res.status,
      errBody?.error?.code ?? 'HTTP_ERROR',
      errBody?.error?.message ?? `Request failed with status ${res.status}`,
    );
  }
  return json as T;
}

export interface HealthResponse {
  meta: { request_id: string };
  data: {
    status: 'ok' | 'degraded';
    uptime_seconds: number;
    timestamp: string;
    database: { connected: boolean; postgis_version: string | null; error?: string };
    stats: { routes: number; stops: number; trips: number; active_cities: number } | null;
    capabilities: {
      ors_configured: boolean;
      live_vehicle_tracking_by_city?: Record<string, boolean>;
      live_vehicle_tracking_chennai: boolean;
    };
  };
}

export interface JourneySearchApiResponse {
  meta: ApiMeta;
  data: {
    status: 'ok' | 'no_route_found';
    message?: string;
    service_date: string;
    sort_by: JourneySortOption;
    compute_ms: number;
    origin: { lat: number; lon: number; label: string };
    destination: { lat: number; lon: number; label: string };
    itineraries_count: number;
    itineraries: JourneyItinerary[];
  };
}

export const api = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),

  getCities: () =>
    requestJson<{
      meta: { request_id: string; state_code: string; state_name: string; count: number };
      data: CityConfigDto[];
    }>('/api/cities'),

  getCityProvenance: (cityId: string, signal?: AbortSignal) =>
    requestJson<{ meta: ApiMeta; data: CityProvenanceDto }>(
      `/api/cities/${encodeURIComponent(cityId)}/provenance`,
      { signal },
    ),

  searchRoutes: (q: string, limit = 25, city = 'chennai', agencyId?: string, signal?: AbortSignal) =>
    requestJson<{ meta: ApiMeta; pagination: { total: number }; data: RouteSummary[] }>(
      `/api/routes?city=${encodeURIComponent(city)}&q=${encodeURIComponent(q)}&limit=${limit}${
        agencyId ? `&agencyId=${encodeURIComponent(agencyId)}` : ''
      }`,
      { signal },
    ),

  getRouteDetail: (routeId: string, city = 'chennai', signal?: AbortSignal) =>
    requestJson<{ meta: ApiMeta; data: RouteDetail }>(
      `/api/routes/${encodeURIComponent(routeId)}?city=${encodeURIComponent(city)}`,
      { signal },
    ),

  searchStops: (q: string, limit = 25, city = 'chennai', signal?: AbortSignal) =>
    requestJson<{ meta: ApiMeta; pagination: { total: number }; data: StopSummary[] }>(
      `/api/stops?city=${encodeURIComponent(city)}&q=${encodeURIComponent(q)}&limit=${limit}`,
      { signal },
    ),

  getNearbyStops: (lat: number, lon: number, radius = 600, limit = 20, city = 'chennai', signal?: AbortSignal) =>
    requestJson<{ meta: ApiMeta; data: StopSummary[] }>(
      `/api/stops/nearby?city=${encodeURIComponent(city)}&lat=${lat}&lon=${lon}&radius=${radius}&limit=${limit}`,
      { signal },
    ),

  autocompleteLocations: (q: string, limit = 6, city = 'chennai', signal?: AbortSignal) =>
    requestJson<{ meta: ApiMeta; data: GeocodePlace[] }>(
      `/api/geocoding/search?city=${encodeURIComponent(city)}&q=${encodeURIComponent(q)}&mode=autocomplete&limit=${limit}`,
      { signal },
    ),

  reverseGeocode: (lat: number, lon: number, city = 'chennai') =>
    requestJson<{ meta: ApiMeta; data: GeocodePlace }>(
      `/api/geocoding/reverse?city=${encodeURIComponent(city)}&lat=${lat}&lon=${lon}`,
    ),

  searchJourneys: (
    params: {
      city?: string;
      originLat?: number;
      originLon?: number;
      originQuery?: string;
      destLat?: number;
      destLon?: number;
      destQuery?: string;
      date?: string;
      departTime?: string;
      arriveTime?: string;
      maxTransfers?: number;
      sortBy?: JourneySortOption;
    },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams({ city: params.city ?? 'chennai' });
    if (params.originLat !== undefined && params.originLon !== undefined) {
      qs.set('originLat', String(params.originLat));
      qs.set('originLon', String(params.originLon));
    }
    if (params.originQuery) qs.set('originQuery', params.originQuery);
    if (params.destLat !== undefined && params.destLon !== undefined) {
      qs.set('destLat', String(params.destLat));
      qs.set('destLon', String(params.destLon));
    }
    if (params.destQuery) qs.set('destQuery', params.destQuery);
    if (params.date) qs.set('date', params.date);
    if (params.departTime) qs.set('departTime', params.departTime);
    if (params.arriveTime) qs.set('arriveTime', params.arriveTime);
    if (params.maxTransfers !== undefined) qs.set('maxTransfers', String(params.maxTransfers));
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    return requestJson<JourneySearchApiResponse>(`/api/journeys/search?${qs.toString()}`, { signal });
  },

  getTripSchedule: (tripId: string, city = 'chennai') =>
    requestJson<{ meta: ApiMeta; data: TripScheduleDto }>(
      `/api/schedules/${encodeURIComponent(tripId)}?city=${encodeURIComponent(city)}`,
    ),

  getRouteDepartures: (routeId: string, date?: string, fromHour = 0, city = 'chennai') => {
    const qs = new URLSearchParams({ city, fromHour: String(fromHour) });
    if (date) qs.set('date', date);
    return requestJson<{
      meta: ApiMeta;
      data: {
        route_id: string;
        service_date: string;
        departures: Array<{
          trip_id: string;
          direction_id: number;
          service_id: string;
          origin_stop_name: string;
          departure_time: string;
          destination_stop_name: string;
          arrival_time: string;
          provenance: 'scheduled';
        }>;
      };
    }>(`/api/schedules/route/${encodeURIComponent(routeId)}?${qs.toString()}`);
  },

  getVehicleLocation: async (vehicleId: string, city = 'chennai'): Promise<VehicleLocationResponse> => {
    const res = await fetch(
      apiUrl(`/api/vehicles/${encodeURIComponent(vehicleId)}/location?city=${encodeURIComponent(city)}`),
    );
    const json = (await res.json()) as { data?: VehicleLocationResponse } & ApiErrorBody;
    if (json.data) return json.data;
    throw new ApiClientError(
      res.status,
      json.error?.code ?? 'UNAVAILABLE',
      json.error?.message ?? 'Live tracking unavailable',
    );
  },

  listLiveVehicles: (routeId?: string, city = 'chennai') =>
    requestJson<{
      meta: ApiMeta;
      data: {
        city_id: string;
        route_id: string | null;
        live_available: boolean;
        provenance: 'live' | 'estimated' | 'unavailable';
        refresh_interval_seconds: number | null;
        reason?: string;
        vehicles: Array<{
          vehicle_id: string;
          route_id: string | null;
          trip_id: string | null;
          latitude: number;
          longitude: number;
          observed_at: string;
          telemetry_age_seconds: number;
          freshness: 'live' | 'stale';
        }>;
      };
    }>(
      `/api/vehicles?city=${encodeURIComponent(city)}${routeId ? `&routeId=${encodeURIComponent(routeId)}` : ''}`,
    ),
};
