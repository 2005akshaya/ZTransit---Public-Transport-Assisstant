import {
  fetchGtfsRtVehiclesFromFeed,
  type ParsedLiveVehicle,
} from '../gtfsRt.adapter.js';

export interface OperatorAgencyContext {
  cityId: string;
  agencyId: string;
  agencyName: string;
  operatorCode: string | null;
  providerAdapter: string;
  supportsLiveTracking: boolean;
  gtfsRtVehicleUrl: string | null;
  operatorConfig: Record<string, unknown>;
}

export interface OperatorLiveVehiclesResult {
  liveAvailable: boolean;
  provenance: 'live' | 'estimated' | 'unavailable';
  vehicles: ParsedLiveVehicle[];
  reason?: string;
}

export interface OperatorProviderAdapter {
  readonly adapterKey: string;
  fetchLiveVehicles(
    ctx: OperatorAgencyContext,
    routeFilter?: string,
  ): Promise<OperatorLiveVehiclesResult>;
}

export class StaticGtfsOperatorAdapter implements OperatorProviderAdapter {
  public readonly adapterKey = 'static_gtfs';

  async fetchLiveVehicles(ctx: OperatorAgencyContext): Promise<OperatorLiveVehiclesResult> {
    return {
      liveAvailable: false,
      provenance: 'unavailable',
      vehicles: [],
      reason: `Operator '${ctx.agencyName}' in '${ctx.cityId}' publishes static schedules only (no live GTFS-RT feed connected).`,
    };
  }
}

export class GtfsRtJsonOperatorAdapter implements OperatorProviderAdapter {
  public readonly adapterKey = 'gtfs_rt_json';

  async fetchLiveVehicles(
    ctx: OperatorAgencyContext,
    routeFilter?: string,
  ): Promise<OperatorLiveVehiclesResult> {
    if (!ctx.supportsLiveTracking || !ctx.gtfsRtVehicleUrl) {
      return {
        liveAvailable: false,
        provenance: 'unavailable',
        vehicles: [],
        reason: `Live vehicle feed is not configured for '${ctx.agencyName}' in '${ctx.cityId}'.`,
      };
    }

    const vehicles = await fetchGtfsRtVehiclesFromFeed(ctx.gtfsRtVehicleUrl, routeFilter);
    return {
      liveAvailable: true,
      provenance: vehicles.some((v) => v.freshness === 'live') ? 'live' : 'unavailable',
      vehicles,
    };
  }
}

export interface GtfsStaticFeedDescriptor {
  sourceId: string;
  cityId: string;
  operatorCode: string;
  feedUrl: string;
  isOfficial: boolean;
  supportsShapes: boolean;
}

export class GtfsRtPbOperatorAdapter implements OperatorProviderAdapter {
  public readonly adapterKey = 'gtfs_rt_pb';

  async fetchLiveVehicles(ctx: OperatorAgencyContext): Promise<OperatorLiveVehiclesResult> {
    // Binary protobuf GTFS-RT feeds require a verified operator endpoint + protobuf decoder.
    // Never fabricate or extrapolate static schedules as live positions.
    return {
      liveAvailable: false,
      provenance: 'unavailable',
      vehicles: [],
      reason: `Binary GTFS-RT protobuf feed for '${ctx.agencyName}' in '${ctx.cityId}' is not active in this runtime.`,
    };
  }
}

const ADAPTER_REGISTRY = new Map<string, OperatorProviderAdapter>();

export function registerOperatorAdapter(adapter: OperatorProviderAdapter): void {
  ADAPTER_REGISTRY.set(adapter.adapterKey, adapter);
}

registerOperatorAdapter(new StaticGtfsOperatorAdapter());
registerOperatorAdapter(new GtfsRtJsonOperatorAdapter());
registerOperatorAdapter(new GtfsRtPbOperatorAdapter());

export function getOperatorProviderAdapter(adapterKey?: string | null): OperatorProviderAdapter {
  if (adapterKey && ADAPTER_REGISTRY.has(adapterKey)) {
    return ADAPTER_REGISTRY.get(adapterKey)!;
  }
  return ADAPTER_REGISTRY.get('static_gtfs')!;
}
