import type { ApiMeta } from '@ztransit/shared';
import { dbQuery } from '../db/pool.js';

export interface CityMetadata {
  city_id: string;
  name: string;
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

export async function getCityMetadata(cityId = 'chennai'): Promise<CityMetadata> {
  const cached = CITY_META_CACHE.get(cityId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const res = await dbQuery<{
    city_id: string;
    name: string;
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
      c.city_id, c.name, c.timezone,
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
    WHERE c.city_id = $1 AND c.is_active = TRUE
    `,
    [cityId],
  );

  const row = res.rows[0];
  if (!row) {
    return {
      city_id: cityId,
      name: cityId,
      timezone: 'Asia/Kolkata',
      center_lat: 13.0827,
      center_lon: 80.2707,
      bbox_min_lat: 12.5,
      bbox_min_lon: 79.7,
      bbox_max_lat: 13.6,
      bbox_max_lon: 80.45,
      supports_live_tracking: false,
      attribution_text: 'Map data © OpenStreetMap contributors (ODbL).',
      dataset_version: null,
      last_verified_at: null,
    };
  }

  const meta: CityMetadata = {
    ...row,
    last_verified_at: row.last_verified_at ? row.last_verified_at.toISOString() : null,
  };
  CITY_META_CACHE.set(cityId, { data: meta, expiresAt: Date.now() + 60_000 });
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
