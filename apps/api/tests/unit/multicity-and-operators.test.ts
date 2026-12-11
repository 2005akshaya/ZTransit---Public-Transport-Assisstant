import { describe, expect, it } from 'vitest';
import {
  getOperatorProviderAdapter,
  registerOperatorAdapter,
  type OperatorAgencyContext,
  type OperatorProviderAdapter,
} from '../../src/modules/integrations/operators/operatorAdapter.js';
import { routeTypeToMode } from '../../src/modules/journey/raptorEngine.js';

describe('Tamil Nadu Multi-City & Operator Adapter Unit Tests', () => {
  it('maps GTFS route_type integers to canonical TransportModeCode values', () => {
    expect(routeTypeToMode(1)).toBe('METRO');
    expect(routeTypeToMode(2)).toBe('RAIL');
    expect(routeTypeToMode(3)).toBe('BUS');
    expect(routeTypeToMode(4)).toBe('FERRY');
    expect(routeTypeToMode(undefined)).toBe('BUS');
  });

  it('defaults to StaticGtfsOperatorAdapter and honestly reports unavailable live tracking', async () => {
    const adapter = getOperatorProviderAdapter('unknown_or_static');
    expect(adapter.adapterKey).toBe('static_gtfs');

    const ctx: OperatorAgencyContext = {
      cityId: 'coimbatore',
      agencyId: 'TNSTC-CBE',
      agencyName: 'TNSTC Coimbatore',
      operatorCode: 'TNSTC-CBE',
      providerAdapter: 'static_gtfs',
      supportsLiveTracking: false,
      gtfsRtVehicleUrl: null,
      operatorConfig: {},
    };

    const res = await adapter.fetchLiveVehicles(ctx);
    expect(res.liveAvailable).toBe(false);
    expect(res.provenance).toBe('unavailable');
    expect(res.vehicles).toEqual([]);
    expect(res.reason).toContain('TNSTC Coimbatore');
    expect(res.reason).toContain('coimbatore');
  });

  it('supports registering reusable custom operator provider adapters', async () => {
    const customAdapter: OperatorProviderAdapter = {
      adapterKey: 'cmrl_mock_test',
      async fetchLiveVehicles(ctx) {
        return {
          liveAvailable: true,
          provenance: 'live',
          vehicles: [
            {
              vehicle_id: `${ctx.operatorCode}-TRAIN-1`,
              route_id: 'BLUE_LINE',
              trip_id: 'CMRL-T1',
              latitude: 13.0827,
              longitude: 80.2707,
              bearing: 180,
              speed_mps: 12,
              observed_at: new Date().toISOString(),
              telemetry_age_seconds: 5,
              freshness: 'live',
            },
          ],
        };
      },
    };

    registerOperatorAdapter(customAdapter);
    const resolved = getOperatorProviderAdapter('cmrl_mock_test');
    const result = await resolved.fetchLiveVehicles({
      cityId: 'chennai',
      agencyId: 'CMRL',
      agencyName: 'Chennai Metro Rail Limited',
      operatorCode: 'CMRL',
      providerAdapter: 'cmrl_mock_test',
      supportsLiveTracking: true,
      gtfsRtVehicleUrl: null,
      operatorConfig: {},
    });

    expect(result.liveAvailable).toBe(true);
    expect(result.provenance).toBe('live');
    expect(result.vehicles[0].vehicle_id).toBe('CMRL-TRAIN-1');
  });
});
