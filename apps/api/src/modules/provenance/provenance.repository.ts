import type { CityProvenanceDto } from '@ztransit/shared';
import { NotFoundError } from '../../common/errors.js';
import { dbQuery } from '../../db/pool.js';
import { evaluateDatasetFreshness } from './freshness.js';

let hasExtendedColsCache: boolean | null = null;

async function hasExtendedProvenanceColumns(): Promise<boolean> {
  if (hasExtendedColsCache !== null) return hasExtendedColsCache;
  const res = await dbQuery<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'dataset_imports'
       AND column_name IN ('source_updated_at', 'retrieved_at')`,
  );
  hasExtendedColsCache = Number(res.rows[0]?.cnt ?? 0) === 2;
  return hasExtendedColsCache;
}

export async function getCityProvenanceInDb(
  cityId: string,
  now?: Date,
): Promise<CityProvenanceDto> {
  const normalizedCityId = cityId.trim().toLowerCase();
  const cityRes = await dbQuery<{
    city_id: string;
    name: string;
    is_active: boolean;
    supports_live_tracking: boolean;
  }>(
    `SELECT city_id, name, is_active, supports_live_tracking
     FROM cities
     WHERE city_id = $1 AND state_code = 'TN'`,
    [normalizedCityId],
  );
  const city = cityRes.rows[0];
  if (!city) {
    throw new NotFoundError(`Tamil Nadu city '${cityId}' is not registered.`);
  }

  const extended = await hasExtendedProvenanceColumns();
  const selectExt = extended
    ? 'di.source_updated_at, di.retrieved_at,'
    : 'NULL::timestamptz AS source_updated_at, NULL::timestamptz AS retrieved_at,';

  const [importsRes, statusCountsRes, calBoundsRes, calDatesRes, zeroTripRoutesRes, shapesRes] =
    await Promise.all([
      dbQuery<{
        source_id: string;
        source_name: string;
        source_url: string;
        is_official: boolean;
        dataset_version: string;
        file_sha256: string;
        feed_start_date: string | null;
        feed_end_date: string | null;
        status: string;
        row_counts_json: Record<string, number> | null;
        validation_errors_count: number;
        validation_warnings_count: number;
        imported_at: Date;
        last_verified_at: Date;
        source_updated_at: Date | null;
        retrieved_at: Date | null;
      }>(
        `
        SELECT
          di.source_id, ds.name AS source_name, ds.source_url, ds.is_official,
          di.dataset_version, di.file_sha256,
          TO_CHAR(di.feed_start_date, 'YYYY-MM-DD') AS feed_start_date,
          TO_CHAR(di.feed_end_date, 'YYYY-MM-DD') AS feed_end_date,
          di.status, di.row_counts_json,
          di.validation_errors_count, di.validation_warnings_count,
          di.imported_at, di.last_verified_at,
          ${selectExt}
          1
        FROM dataset_imports di
        JOIN data_sources ds ON ds.source_id = di.source_id
        WHERE di.city_id = $1 AND di.status IN ('loaded', 'superseded')
        ORDER BY (di.status = 'loaded') DESC, di.imported_at DESC
        LIMIT 2
        `,
        [normalizedCityId],
      ),
      dbQuery<{
        loaded_cnt: string;
        failed_cnt: string;
        superseded_cnt: string;
        rolled_back_cnt: string;
      }>(
        `
        SELECT
          COUNT(*) FILTER (WHERE status = 'loaded')::text AS loaded_cnt,
          COUNT(*) FILTER (WHERE status = 'failed')::text AS failed_cnt,
          COUNT(*) FILTER (WHERE status = 'superseded')::text AS superseded_cnt,
          COUNT(*) FILTER (WHERE status = 'rolled_back')::text AS rolled_back_cnt
        FROM dataset_imports
        WHERE city_id = $1
        `,
        [normalizedCityId],
      ),
      dbQuery<{ min_start: string | null; max_end: string | null }>(
        `
        SELECT
          TO_CHAR(MIN(start_date), 'YYYY-MM-DD') AS min_start,
          TO_CHAR(MAX(end_date), 'YYYY-MM-DD') AS max_end
        FROM calendars
        WHERE city_id = $1
        `,
        [normalizedCityId],
      ),
      dbQuery<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM calendar_dates WHERE city_id = $1`,
        [normalizedCityId],
      ),
      dbQuery<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM routes r
         WHERE r.city_id = $1
           AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.city_id = r.city_id AND t.route_id = r.route_id)`,
        [normalizedCityId],
      ),
      dbQuery<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM shapes WHERE city_id = $1`,
        [normalizedCityId],
      ),
    ]);

  const activeImport = importsRes.rows.find((r) => r.status === 'loaded') ?? null;
  const previousImport =
    importsRes.rows.find((r) => r.status === 'superseded') ?? null;
  const statusCounts = statusCountsRes.rows[0];
  const serviceStartDate =
    activeImport?.feed_start_date ?? calBoundsRes.rows[0]?.min_start ?? null;
  const serviceEndDate =
    activeImport?.feed_end_date ?? calBoundsRes.rows[0]?.max_end ?? null;

  const { freshness_status, diagnostics } = evaluateDatasetFreshness({
    hasActiveDataset: Boolean(activeImport && city.is_active),
    sourceUpdatedAt: activeImport?.source_updated_at
      ? activeImport.source_updated_at.toISOString()
      : null,
    importedAt: activeImport?.imported_at ? activeImport.imported_at.toISOString() : null,
    serviceStartDate,
    serviceEndDate,
    failedImportsCount: Number(statusCounts?.failed_cnt ?? 0),
    supersededImportsCount: Number(statusCounts?.superseded_cnt ?? 0),
    rolledBackImportsCount: Number(statusCounts?.rolled_back_cnt ?? 0),
    activeImportsCount: Number(statusCounts?.loaded_cnt ?? 0),
    currentCounts: activeImport?.row_counts_json ?? null,
    previousCounts: previousImport?.row_counts_json ?? null,
    now,
  });

  const knownLimitations: string[] = [];
  const passengerNotices: string[] = [];

  if (!activeImport || !city.is_active) {
    passengerNotices.push(`Schedule timetable data is not yet available for ${city.name}.`);
  } else {
    passengerNotices.push('Scheduled timetable available.');
    if (!activeImport.source_updated_at) {
      passengerNotices.push('Data update date not verified.');
    }
    if (!city.supports_live_tracking) {
      passengerNotices.push('Live bus tracking is unavailable.');
    }
    if (Number(calDatesRes.rows[0]?.cnt ?? 0) === 0) {
      knownLimitations.push('No holiday calendar_dates exceptions in source dataset.');
      passengerNotices.push('Some holiday service changes may not be reflected.');
    }
    if (Number(shapesRes.rows[0]?.cnt ?? 0) === 0) {
      knownLimitations.push('Source dataset omits GTFS shapes.txt; map uses stop-to-stop paths.');
    }
    const zeroTrips = Number(zeroTripRoutesRes.rows[0]?.cnt ?? 0);
    if (zeroTrips > 0) {
      knownLimitations.push(
        `${zeroTrips} routes are discovery-only without published timetable trips.`,
      );
    }
  }

  let validationStatus: 'passed' | 'warnings' | 'failed' | 'none' = 'none';
  if (activeImport) {
    if (activeImport.validation_errors_count > 0) validationStatus = 'failed';
    else if (activeImport.validation_warnings_count > 0) validationStatus = 'warnings';
    else validationStatus = 'passed';
  }

  return {
    city_id: city.city_id,
    city_name: city.name,
    freshness_status,
    source_id: activeImport?.source_id ?? null,
    source_name: activeImport?.source_name ?? null,
    source_url: activeImport?.source_url ?? null,
    is_official: activeImport?.is_official ?? false,
    dataset_version: activeImport?.dataset_version ?? null,
    file_sha256: activeImport?.file_sha256 ?? null,
    source_updated_at: activeImport?.source_updated_at
      ? activeImport.source_updated_at.toISOString()
      : null,
    retrieved_at: activeImport?.retrieved_at ? activeImport.retrieved_at.toISOString() : null,
    imported_at: activeImport?.imported_at ? activeImport.imported_at.toISOString() : null,
    last_verified_at: activeImport?.last_verified_at
      ? activeImport.last_verified_at.toISOString()
      : null,
    service_start_date: serviceStartDate,
    service_end_date: serviceEndDate,
    validation_status: validationStatus,
    validation_errors_count: activeImport?.validation_errors_count ?? 0,
    validation_warnings_count: activeImport?.validation_warnings_count ?? 0,
    live_tracking_available: city.supports_live_tracking,
    known_limitations: knownLimitations,
    passenger_notices: passengerNotices,
    diagnostics,
  };
}
