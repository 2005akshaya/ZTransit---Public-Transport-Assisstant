import { describe, expect, it } from 'vitest';
import { evaluateDatasetFreshness } from '../../src/modules/provenance/freshness.js';

const FIXED_NOW = new Date('2026-12-12T00:00:00Z');

describe('Phase 3R: Dataset Freshness & Diagnostics Evaluator (Fixed Clock)', () => {
  it('returns fresh when verified source_updated_at is within 30 days and service period is active', () => {
    const res = evaluateDatasetFreshness({
      hasActiveDataset: true,
      sourceUpdatedAt: '2026-12-01T00:00:00Z',
      importedAt: '2026-12-02T00:00:00Z',
      serviceStartDate: '2026-01-01',
      serviceEndDate: '2027-01-01',
      failedImportsCount: 0,
      supersededImportsCount: 1,
      rolledBackImportsCount: 0,
      activeImportsCount: 1,
      now: FIXED_NOW,
    });
    expect(res.freshness_status).toBe('fresh');
    expect(res.diagnostics.missing_source_updated_at).toBe(false);
    expect(res.diagnostics.expired_service_period).toBe(false);
  });

  it('returns unknown when source_updated_at is missing even if imported today and calendar ends in 2030', () => {
    const res = evaluateDatasetFreshness({
      hasActiveDataset: true,
      sourceUpdatedAt: null,
      importedAt: '2026-12-12T00:00:00Z',
      serviceStartDate: '2024-05-01',
      serviceEndDate: '2030-05-01',
      failedImportsCount: 0,
      supersededImportsCount: 0,
      rolledBackImportsCount: 0,
      activeImportsCount: 1,
      now: FIXED_NOW,
    });
    expect(res.freshness_status).toBe('unknown');
    expect(res.diagnostics.missing_source_updated_at).toBe(true);
    expect(res.diagnostics.expired_service_period).toBe(false);
  });

  it('distinguishes aging (31..90d) and stale (>90d) thresholds', () => {
    const aging = evaluateDatasetFreshness({
      hasActiveDataset: true,
      sourceUpdatedAt: '2026-10-25T00:00:00Z',
      importedAt: '2026-10-26T00:00:00Z',
      serviceStartDate: '2026-01-01',
      serviceEndDate: '2027-01-01',
      failedImportsCount: 0,
      supersededImportsCount: 0,
      rolledBackImportsCount: 0,
      activeImportsCount: 1,
      now: FIXED_NOW,
    });
    expect(aging.freshness_status).toBe('aging');

    const stale = evaluateDatasetFreshness({
      hasActiveDataset: true,
      sourceUpdatedAt: '2026-08-01T00:00:00Z',
      importedAt: '2026-08-02T00:00:00Z',
      serviceStartDate: '2026-01-01',
      serviceEndDate: '2027-01-01',
      failedImportsCount: 0,
      supersededImportsCount: 0,
      rolledBackImportsCount: 0,
      activeImportsCount: 1,
      now: FIXED_NOW,
    });
    expect(stale.freshness_status).toBe('stale');
    expect(stale.diagnostics.long_import_gap).toBe(true);
  });

  it('returns expired when serviceEndDate has passed even if source_updated_at is recent', () => {
    const res = evaluateDatasetFreshness({
      hasActiveDataset: true,
      sourceUpdatedAt: '2026-12-10T00:00:00Z',
      importedAt: '2026-12-10T00:00:00Z',
      serviceStartDate: '2026-01-01',
      serviceEndDate: '2026-12-11',
      failedImportsCount: 1,
      supersededImportsCount: 2,
      rolledBackImportsCount: 1,
      activeImportsCount: 2,
      currentCounts: { routes: 3000, stops: 5500, trips: 47000 },
      previousCounts: { routes: 4611, stops: 5580, trips: 47047 },
      now: FIXED_NOW,
    });
    expect(res.freshness_status).toBe('expired');
    expect(res.diagnostics.expired_service_period).toBe(true);
    expect(res.diagnostics.failed_imports_count).toBe(1);
    expect(res.diagnostics.rolled_back_imports_count).toBe(1);
    expect(res.diagnostics.multiple_active_datasets).toBe(true);
    expect(res.diagnostics.count_anomalies.length).toBe(1);
  });

  it('returns unavailable when no active dataset exists', () => {
    const res = evaluateDatasetFreshness({
      hasActiveDataset: false,
      sourceUpdatedAt: null,
      importedAt: null,
      serviceStartDate: null,
      serviceEndDate: null,
      failedImportsCount: 0,
      supersededImportsCount: 0,
      rolledBackImportsCount: 0,
      activeImportsCount: 0,
      now: FIXED_NOW,
    });
    expect(res.freshness_status).toBe('unavailable');
  });
});
