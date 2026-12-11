import type { ApiMeta } from '@ztransit/shared';
import { NotFoundError } from './errors.js';
import { dbQuery } from '../db/pool.js';

export interface CityMetadata {
  city_id: string;
  name: string;
  state_code: string;
  state_name: string;
  timezone: string;
  center_lat: number;
  center_lon: number;
  bbox_min_lat: number;
  bbox_min_lon: number;
  bbox_max_lat: number;
  bbox_max_lon: number;
  supports_live_tracking: boolean;
  attribution_text: string;
  dataset_version: string | null;
  last_verified_at: string | null;
}

const CITY_META_CACHE = new Map<string, { data: CityMetadata; expiresAt: number }>();

export function clearCityMetadataCache(cityId?: string): void {
  if (cityId) {
    CITY_META_CACHE.delete(cityId);
  } else {
    CITY_META_CACHE.clear();
  }
}

export async function getCityMetadata(cityId = 'chennai'): Promise<CityMetadata> {
  const normalizedCityId = cityId.trim().toLowerCase();
  const cached = CITY_META_CACHE.get(normalizedCityId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const res = await dbQuery<{
    city_id: string;
    name: string;
    state_code: string;
    state_name: string;
    timezone: string;
    center_lat: number;
    center_lon: number;
    bbox_min_lat: number;
    bbox_min_lon: number;
    bbox_max_lat: number;
    bbox_max_lon: number;
    supports_live_tracking: boolean;
    attribution_text: string;
    dataset_version: string | null;
    last_verified_at: Date | null;
  }>(
    `
    SELECT
      c.city_id, c.name, c.state_code, c.state_name, c.timezone,
      c.center_lat, c.center_lon,
      c.bbox_min_lat, c.bbox_min_lon, c.bbox_max_lat, c.bbox_max_lon,
      c.supports_live_tracking, c.attribution_text,
      di.dataset_version,
      di.last_verified_at
    FROM cities c
    LEFT JOIN LATERAL (
      SELECT dataset_version, last_verified_at
      FROM dataset_imports
      WHERE city_id = c.city_id AND status = 'loaded'
      ORDER BY imported_at DESC
      LIMIT 1
    ) di ON TRUE
    WHERE c.city_id = $1 AND c.state_code = 'TN' AND c.is_active = TRUE
    `,
    [normalizedCityId],
  );

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError(`City '${cityId}' is not an active Tamil Nadu transit city.`);
  }

  const meta: CityMetadata = {
    ...row,
    last_verified_at: row.last_verified_at ? row.last_verified_at.toISOString() : null,
  };
  CITY_META_CACHE.set(normalizedCityId, { data: meta, expiresAt: Date.now() + 60_000 });
  return meta;
}

export function buildApiMeta(requestId: string, city: CityMetadata): ApiMeta {
  return {
    request_id: requestId,
    city: city.city_id,
    dataset_version: city.dataset_version,
    last_verified_at: city.last_verified_at,
    live_tracking_available: city.supports_live_tracking,
    attribution: city.attribution_text,
  };
}
