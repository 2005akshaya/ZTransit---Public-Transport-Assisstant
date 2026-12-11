export type ProvenanceType = 'scheduled' | 'estimated' | 'live' | 'unavailable';
export type TransportModeCode = 'BUS' | 'METRO' | 'RAIL' | 'FERRY';
export type CityCoverageStatus =
  | 'fully_supported'
  | 'route_data_available'
  | 'schedule_data_available'
  | 'partial_data_available'
  | 'live_tracking_available'
  | 'integration_pending'
  | 'not_yet_supported';

export interface CityHubDto {
  hub_id: string;
  hub_name: string;
  hub_lat: number;
  hub_lon: number;
  hub_type: string;
}

export interface CityConfigDto {
  city_id: string;
  name: string;
  district_name: string;
  state_code: string;
  state_name: string;
  city_type: string;
  timezone: string;
  center_lat: number;
  center_lon: number;
  bbox: {
    min_lat: number;
    min_lon: number;
    max_lat: number;
    max_lon: number;
  };
  is_active: boolean;
  coverage_status: CityCoverageStatus;
  coverage_notes: string | null;
  supports_live_tracking: boolean;
  attribution_text: string;
  dataset_version: string | null;
  last_verified_at: string | null;
  route_count: number;
  stop_count: number;
  hubs: CityHubDto[];
  operators: AgencyDto[];
}

export interface FareInfoDto {
  fare_id: string;
  agency_id: string | null;
  price: number;
  currency_type: string;
  payment_method: number;
  transfers: number | null;
  transfer_duration: number | null;
  service_tier: string | null;
  notes: string | null;
}

export interface ApiMeta {
  request_id: string;
  city: string;
  dataset_version: string | null;
  last_verified_at: string | null;
  live_tracking_available: boolean;
  attribution?: string;
}

export interface ApiErrorBody {
  meta: {
    request_id: string;
    timestamp: string;
  };
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AgencyDto {
  agency_id: string;
  agency_name: string;
  agency_url: string | null;
  agency_timezone: string;
  supports_live_tracking: boolean;
  operator_code?: string | null;
  primary_mode_id?: number;
  mode_code?: TransportModeCode;
  provider_adapter?: string;
}

export interface StopSummary {
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  direction_hint: string | null;
  distance_meters?: number;
  serving_routes?: string[];
  provenance: ProvenanceType;
}

export interface RouteAvailability {
  route_discovery: boolean;
  schedule_data: boolean;
  journey_planning: boolean;
}

export interface RouteSummary {
  route_id: string;
  agency_id: string;
  agency_name?: string;
  route_short_name: string;
  route_long_name: string;
  route_type: number;
  service_tier: string;
  provenance: ProvenanceType;
  availability?: RouteAvailability;
}

export interface RoutePatternStop {
  stop_sequence: number;
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
}

export interface RouteDetail extends RouteSummary {
  patterns: Array<{
    pattern_id: string;
    direction_id: number;
    headsign: string | null;
    trip_count: number;
    has_shape_geometry: boolean;
    stops: RoutePatternStop[];
    geometry?: {
      type: 'LineString';
      coordinates: Array<[number, number]>;
    } | null;
  }>;
}

export interface TripStopTimeDto {
  stop_sequence: number;
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  arrival_time: string;
  departure_time: string;
  arrival_secs: number;
  departure_secs: number;
}

export interface TripScheduleDto {
  trip_id: string;
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  service_id: string;
  direction_id: number;
  trip_headsign: string | null;
  provenance: ProvenanceType;
  calendar: {
    monday: boolean;
    tuesday: boolean;
    wednesday: boolean;
    thursday: boolean;
    friday: boolean;
    saturday: boolean;
    sunday: boolean;
    start_date: string;
    end_date: string;
  } | null;
  frequencies: Array<{
    start_time: string;
    end_time: string;
    headway_secs: number;
    exact_times: number;
  }>;
  stop_times: TripStopTimeDto[];
}

export type JourneySortOption = 'fastest' | 'fewest_transfers' | 'least_walking';

export interface JourneyLeg {
  mode: 'WALK' | TransportModeCode;
  provenance: ProvenanceType;
  duration_seconds: number;
  distance_meters?: number;
  geometry_type?: 'street_routed' | 'approximate_line';
  geometry?: {
    type: 'LineString';
    coordinates: Array<[number, number]>;
  };
  agency_id?: string;
  agency_name?: string;
  route_type?: number;
  route_id?: string;
  route_short_name?: string;
  route_long_name?: string;
  trip_id?: string;
  from_stop?: {
    stop_id: string;
    stop_name: string;
    stop_lat: number;
    stop_lon: number;
  };
  to_stop?: {
    stop_id: string;
    stop_name: string;
    stop_lat: number;
    stop_lon: number;
  };
  scheduled_departure?: string;
  scheduled_arrival?: string;
  wait_seconds?: number;
  intermediate_stops_count?: number;
}

export interface ItineraryFareInfo {
  available: boolean;
  price?: number;
  currency_type?: string;
  service_tier?: string | null;
  note: string;
}

export interface JourneyItinerary {
  id: string;
  total_duration_seconds: number;
  duration_range_seconds: [number, number];
  total_walk_meters: number;
  total_wait_seconds: number;
  transfers: number;
  departure_time: string;
  arrival_time: string;
  provenance: ProvenanceType;
  fare?: ItineraryFareInfo;
  ranking: {
    sort_by: JourneySortOption;
    rank: number;
    criteria_summary: string;
  };
  legs: JourneyLeg[];
}

export interface GeocodePlace {
  provider: 'nominatim' | 'photon' | 'local_stop';
  label: string;
  lat: number;
  lon: number;
  category?: string;
  address?: Record<string, string | undefined>;
  stop_id?: string;
}

export interface WalkDirectionsResult {
  provider: 'openrouteservice' | 'heuristic_fallback';
  provenance: ProvenanceType;
  distance_meters: number;
  duration_seconds: number;
  geometry_type: 'street_routed' | 'approximate_line';
  geometry: {
    type: 'LineString';
    coordinates: Array<[number, number]>;
  };
  warning?: string;
}

export interface VehicleLocationResponse {
  vehicle_id: string;
  city_id: string;
  live_available: boolean;
  provenance: ProvenanceType;
  reason?: string;
  vehicle?: {
    agency_id: string;
    route_id: string | null;
    trip_id: string | null;
    latitude: number;
    longitude: number;
    bearing: number | null;
    speed_mps: number | null;
    observed_at: string;
    telemetry_age_seconds: number;
  };
}

export type DatasetFreshnessStatus =
  | 'fresh'
  | 'aging'
  | 'stale'
  | 'expired'
  | 'unknown'
  | 'unavailable';

export interface ProvenanceDiagnosticsDto {
  missing_source_updated_at: boolean;
  expired_service_period: boolean;
  failed_imports_count: number;
  superseded_imports_count: number;
  rolled_back_imports_count: number;
  days_since_last_import: number | null;
  long_import_gap: boolean;
  count_anomalies: string[];
  multiple_active_datasets: boolean;
}

export interface CityProvenanceDto {
  city_id: string;
  city_name: string;
  freshness_status: DatasetFreshnessStatus;
  source_id: string | null;
  source_name: string | null;
  source_url: string | null;
  is_official: boolean;
  dataset_version: string | null;
  file_sha256: string | null;
  source_updated_at: string | null;
  retrieved_at: string | null;
  imported_at: string | null;
  last_verified_at: string | null;
  service_start_date: string | null;
  service_end_date: string | null;
  validation_status: 'passed' | 'warnings' | 'failed' | 'none';
  validation_errors_count: number;
  validation_warnings_count: number;
  live_tracking_available: boolean;
  known_limitations: string[];
  passenger_notices: string[];
  diagnostics: ProvenanceDiagnosticsDto;
}
