import type {
  AgencyDto,
  CityConfigDto,
  CityCoverageStatus,
  CityHubDto,
  TransportModeCode,
} from '@ztransit/shared';
import { dbQuery } from '../../db/pool.js';

interface CityRow {
  city_id: string;
  name: string;
  district_name: string;
  state_code: string;
  state_name: string;
  city_type: string;
  timezone: string;
  center_lat: number;
  center_lon: number;
  bbox_min_lat: number;
  bbox_min_lon: number;
  bbox_max_lat: number;
  bbox_max_lon: number;
  is_active: boolean;
  coverage_status: CityCoverageStatus;
  coverage_notes: string | null;
  supports_live_tracking: boolean;
  attribution_text: string;
  dataset_version: string | null;
  last_verified_at: Date | null;
  route_count: string;
  stop_count: string;
}

interface HubRow {
  city_id: string;
  hub_id: string;
  hub_name: string;
  hub_lat: number;
  hub_lon: number;
  hub_type: string;
}

interface AgencyRow {
  city_id: string;
  agency_id: string;
  agency_name: string;
  agency_url: string | null;
  agency_timezone: string;
  supports_live_tracking: boolean;
  operator_code: string | null;
  primary_mode_id: number;
  mode_code: TransportModeCode;
  provider_adapter: string;
}

function mapCityRow(
  row: CityRow,
  hubsByCity: Map<string, CityHubDto[]>,
  agenciesByCity: Map<string, AgencyDto[]>,
): CityConfigDto {
  return {
    city_id: row.city_id,
    name: row.name,
    district_name: row.district_name || row.name,
    state_code: row.state_code,
    state_name: row.state_name,
    city_type: row.city_type,
    timezone: row.timezone,
    center_lat: row.center_lat,
    center_lon: row.center_lon,
    bbox: {
      min_lat: row.bbox_min_lat,
      min_lon: row.bbox_min_lon,
      max_lat: row.bbox_max_lat,
      max_lon: row.bbox_max_lon,
    },
    is_active: row.is_active,
    coverage_status: row.coverage_status,
    coverage_notes: row.coverage_notes,
    supports_live_tracking: row.supports_live_tracking,
    attribution_text: row.attribution_text,
    dataset_version: row.dataset_version,
    last_verified_at: row.last_verified_at ? row.last_verified_at.toISOString() : null,
    route_count: Number(row.route_count ?? 0),
    stop_count: Number(row.stop_count ?? 0),
    hubs: hubsByCity.get(row.city_id) ?? [],
    operators: agenciesByCity.get(row.city_id) ?? [],
  };
}

export async function listTamilNaduCitiesInDb(params?: {
  query?: string;
  activeOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; cities: CityConfigDto[] }> {
  const q = params?.query?.trim().toLowerCase() ?? '';
  const activeOnly = params?.activeOnly ?? false;
  const limit = params?.limit ?? 50;
  const offset = params?.offset ?? 0;

  const [citiesRes, hubsRes, agenciesRes] = await Promise.all([
    dbQuery<CityRow>(`
      SELECT
        c.city_id, c.name, c.district_name, c.state_code, c.state_name, c.city_type, c.timezone,
        c.center_lat, c.center_lon,
        c.bbox_min_lat, c.bbox_min_lon, c.bbox_max_lat, c.bbox_max_lon,
        c.is_active, c.coverage_status, c.coverage_notes,
        c.supports_live_tracking, c.attribution_text,
        di.dataset_version, di.last_verified_at,
        (SELECT COUNT(*)::text FROM routes r WHERE r.city_id = c.city_id) AS route_count,
        (SELECT COUNT(*)::text FROM stops s WHERE s.city_id = c.city_id) AS stop_count
      FROM cities c
      LEFT JOIN LATERAL (
        SELECT dataset_version, last_verified_at
        FROM dataset_imports
        WHERE city_id = c.city_id AND status = 'loaded'
        ORDER BY imported_at DESC
        LIMIT 1
      ) di ON TRUE
      WHERE c.state_code = 'TN'
      ORDER BY c.display_order ASC, c.name ASC
    `),
    dbQuery<HubRow>(`
      SELECT city_id, hub_id, hub_name, hub_lat, hub_lon, hub_type
      FROM city_hubs
      ORDER BY display_order ASC, hub_name ASC
    `),
    dbQuery<AgencyRow>(`
      SELECT
        a.city_id, a.agency_id, a.agency_name, a.agency_url, a.agency_timezone,
        a.supports_live_tracking, a.operator_code, a.primary_mode_id,
        tm.mode_code, a.provider_adapter
      FROM agencies a
      JOIN transport_modes tm ON tm.mode_id = a.primary_mode_id
      JOIN cities c ON c.city_id = a.city_id
      WHERE c.is_active = TRUE AND c.state_code = 'TN'
      ORDER BY a.agency_name ASC
    `),
  ]);

  const hubsByCity = new Map<string, CityHubDto[]>();
  for (const h of hubsRes.rows) {
    const arr = hubsByCity.get(h.city_id) ?? [];
    arr.push({
      hub_id: h.hub_id,
      hub_name: h.hub_name,
      hub_lat: h.hub_lat,
      hub_lon: h.hub_lon,
      hub_type: h.hub_type,
    });
    hubsByCity.set(h.city_id, arr);
  }

  const agenciesByCity = new Map<string, AgencyDto[]>();
  for (const a of agenciesRes.rows) {
    const arr = agenciesByCity.get(a.city_id) ?? [];
    arr.push({
      agency_id: a.agency_id,
      agency_name: a.agency_name,
      agency_url: a.agency_url,
      agency_timezone: a.agency_timezone,
      supports_live_tracking: a.supports_live_tracking,
      operator_code: a.operator_code,
      primary_mode_id: a.primary_mode_id,
      mode_code: a.mode_code,
      provider_adapter: a.provider_adapter,
    });
    agenciesByCity.set(a.city_id, arr);
  }

  const allCities = citiesRes.rows.map((row) => mapCityRow(row, hubsByCity, agenciesByCity));
  const filtered = allCities.filter((c) => {
    if (activeOnly && !c.is_active) return false;
    if (!q) return true;
    return (
      c.city_id.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.district_name.toLowerCase().includes(q)
    );
  });

  return {
    total: filtered.length,
    cities: filtered.slice(offset, offset + limit),
  };
}

export async function getCityConfigInDb(cityId: string): Promise<CityConfigDto | null> {
  const normalized = cityId.trim().toLowerCase();
  const { cities } = await listTamilNaduCitiesInDb();
  return cities.find((c) => c.city_id === normalized) ?? null;
}

export async function listCityOperatorsInDb(cityId: string): Promise<AgencyDto[]> {
  const normalized = cityId.trim().toLowerCase();
  const res = await dbQuery<Omit<AgencyRow, 'city_id'>>(
    `
    SELECT
      a.agency_id, a.agency_name, a.agency_url, a.agency_timezone,
      a.supports_live_tracking, a.operator_code, a.primary_mode_id,
      tm.mode_code, a.provider_adapter
    FROM agencies a
    JOIN transport_modes tm ON tm.mode_id = a.primary_mode_id
    JOIN cities c ON c.city_id = a.city_id
    WHERE a.city_id = $1 AND c.state_code = 'TN'
    ORDER BY a.agency_name ASC
    `,
    [normalized],
  );
  return res.rows;
}

export async function listActiveCityIdsInDb(): Promise<string[]> {
  const res = await dbQuery<{ city_id: string }>(
    `
    SELECT city_id
    FROM cities
    WHERE is_active = TRUE AND state_code = 'TN'
    ORDER BY display_order ASC, city_id ASC
    `,
  );
  return res.rows.map((r) => r.city_id);
}
