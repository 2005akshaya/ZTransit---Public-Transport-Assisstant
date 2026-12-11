import type { DatasetFreshnessStatus, ProvenanceDiagnosticsDto } from '@ztransit/shared';

export interface FreshnessThresholds {
  /** Maximum age (days) since verified source_updated_at to be considered 'fresh'. */
  freshMaxAgeDays: number;
  /** Maximum age (days) since verified source_updated_at before becoming 'stale'. */
  agingMaxAgeDays: number;
  /** Days since last successful import before flagging a long import gap warning. */
  importGapWarnDays: number;
  /** Percentage drop in route/stop/trip counts vs previous loaded import to flag anomaly. */
  countDropWarnPct: number;
}

export const DEFAULT_FRESHNESS_THRESHOLDS: FreshnessThresholds = {
  freshMaxAgeDays: 30,
  agingMaxAgeDays: 90,
  importGapWarnDays: 60,
  countDropWarnPct: 20,
};

export interface FreshnessEvaluationInput {
  hasActiveDataset: boolean;
  sourceUpdatedAt: string | null;
  importedAt: string | null;
  serviceStartDate: string | null;
  serviceEndDate: string | null;
  failedImportsCount: number;
  supersededImportsCount: number;
  rolledBackImportsCount: number;
  activeImportsCount: number;
  currentCounts?: { routes?: number; stops?: number; trips?: number } | null;
  previousCounts?: { routes?: number; stops?: number; trips?: number } | null;
  thresholds?: Partial<FreshnessThresholds>;
  /** Fixed clock override for deterministic testing. */
  now?: Date;
}

function diffDays(later: Date, earlierIso: string): number | null {
  const earlier = new Date(earlierIso);
  if (Number.isNaN(earlier.getTime())) return null;
  return Math.floor((later.getTime() - earlier.getTime()) / (24 * 60 * 60 * 1000));
}

function toIsoDateUtc(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

/**
 * Evaluates dataset freshness and operational diagnostics without guessing.
 * - Future calendar end dates never prove currency.
 * - Recent import timestamps never prove upstream source freshness.
 * - Missing source_updated_at yields 'unknown' (unless expired or unavailable).
 */
export function evaluateDatasetFreshness(input: FreshnessEvaluationInput): {
  freshness_status: DatasetFreshnessStatus;
  diagnostics: ProvenanceDiagnosticsDto;
} {
  const cfg: FreshnessThresholds = {
    ...DEFAULT_FRESHNESS_THRESHOLDS,
    ...input.thresholds,
  };
  const now = input.now ?? new Date();
  const todayStr = toIsoDateUtc(now);

  const expiredServicePeriod = Boolean(
    input.serviceEndDate && input.serviceEndDate < todayStr,
  );
  const missingSourceUpdatedAt = !input.sourceUpdatedAt;
  const daysSinceLastImport = input.importedAt ? diffDays(now, input.importedAt) : null;
  const longImportGap =
    daysSinceLastImport !== null && daysSinceLastImport > cfg.importGapWarnDays;

  const countAnomalies: string[] = [];
  if (input.currentCounts && input.previousCounts) {
    for (const key of ['routes', 'stops', 'trips'] as const) {
      const prev = input.previousCounts[key];
      const curr = input.currentCounts[key];
      if (typeof prev === 'number' && prev > 0 && typeof curr === 'number') {
        const dropPct = ((prev - curr) / prev) * 100;
        if (dropPct >= cfg.countDropWarnPct) {
          countAnomalies.push(
            `${key} dropped by ${dropPct.toFixed(1)}% (${prev} -> ${curr})`,
          );
        }
      }
    }
  }

  let freshness_status: DatasetFreshnessStatus;
  if (!input.hasActiveDataset) {
    freshness_status = 'unavailable';
  } else if (expiredServicePeriod) {
    freshness_status = 'expired';
  } else if (!input.sourceUpdatedAt) {
    freshness_status = 'unknown';
  } else {
    const sourceAgeDays = diffDays(now, input.sourceUpdatedAt);
    if (sourceAgeDays === null || sourceAgeDays < 0) {
      freshness_status = 'unknown';
    } else if (sourceAgeDays <= cfg.freshMaxAgeDays) {
      freshness_status = 'fresh';
    } else if (sourceAgeDays <= cfg.agingMaxAgeDays) {
      freshness_status = 'aging';
    } else {
      freshness_status = 'stale';
    }
  }

  return {
    freshness_status,
    diagnostics: {
      missing_source_updated_at: input.hasActiveDataset ? missingSourceUpdatedAt : false,
      expired_service_period: input.hasActiveDataset ? expiredServicePeriod : false,
      failed_imports_count: input.failedImportsCount,
      superseded_imports_count: input.supersededImportsCount,
      rolled_back_imports_count: input.rolledBackImportsCount,
      days_since_last_import: daysSinceLastImport,
      long_import_gap: longImportGap,
      count_anomalies: countAnomalies,
      multiple_active_datasets: input.activeImportsCount > 1,
    },
  };
}
