import { useEffect, useState } from 'react';
import { Info, Radio, RefreshCw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { VehicleLocationResponse } from '@ztransit/shared';
import { api, type HealthResponse } from '../api/client';
import { useCity } from '../context/CityContext';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { ErrorBanner, LoadingSpinner } from '../components/StatusStates';
import { TransitMap } from '../components/TransitMap';

export function LiveTrackingPage() {
  const { selectedCityId, selectedCity } = useCity();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [vehicleId, setVehicleId] = useState('MTC-101');
  const [vehicleResp, setVehicleResp] = useState<VehicleLocationResponse | null>(null);
  const [routeLiveSummary, setRouteLiveSummary] = useState<{
    live_available: boolean;
    provenance: 'live' | 'estimated' | 'unavailable';
    reason?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const checkLiveStatus = async (vid: string) => {
    if (!selectedCity.is_active) {
      setVehicleResp({
        vehicle_id: vid,
        city_id: selectedCityId,
        live_available: false,
        provenance: 'unavailable',
        reason: selectedCity.coverage_notes ?? `Live tracking is unavailable for ${selectedCity.name}.`,
      });
      setRouteLiveSummary({
        live_available: false,
        provenance: 'unavailable',
        reason: selectedCity.coverage_notes ?? `Live tracking is unavailable for ${selectedCity.name}.`,
      });
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [h, v, listRes] = await Promise.all([
        api.getHealth(),
        api.getVehicleLocation(vid, selectedCityId),
        api.listLiveVehicles(undefined, selectedCityId),
      ]);
      setHealth(h);
      setVehicleResp(v);
      setRouteLiveSummary({
        live_available: listRes.data.live_available,
        provenance: listRes.data.provenance,
        reason: listRes.data.reason,
      });
      setLastCheckedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check live tracking status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void checkLiveStatus(vehicleId);
  }, [selectedCityId, selectedCity.is_active]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Live Vehicle Tracking</h1>
          <p className="text-sm text-slate-600">
            Real-time bus locations are displayed strictly when a verified agency GTFS-RT feed is active.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ProvenanceBadge
            provenance={vehicleResp?.live_available ? 'live' : 'unavailable'}
            ageSeconds={vehicleResp?.vehicle?.telemetry_age_seconds}
          />
          {lastCheckedAt && (
            <span className="text-xs text-slate-500">Checked {lastCheckedAt}</span>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (vehicleId.trim()) void checkLiveStatus(vehicleId.trim());
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={vehicleId}
          onChange={(e) => setVehicleId(e.target.value)}
          placeholder="Enter Vehicle ID (e.g. BUS-101)..."
          className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm shadow-sm"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <Search className="h-4 w-4" />
          Check Telemetry
        </button>
      </form>

      {loading && <LoadingSpinner label="Checking agency live telemetry status..." />}
      {error && <ErrorBanner message={error} onRetry={() => void checkLiveStatus(vehicleId)} />}

      {!loading && !error && vehicleResp && !vehicleResp.live_available && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <Info className="h-5 w-5" />
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Live GPS Tracking Unavailable for {selectedCity.name}
                </h2>
                <button
                  type="button"
                  onClick={() => void checkLiveStatus(vehicleId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3 w-3" /> Recheck
                </button>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {routeLiveSummary?.reason ??
                  vehicleResp.reason ??
                  `No verified official public GTFS-RT feed is connected for ${selectedCity.name}. ZTransit never simulates moving bus icons or labels static schedules as live.`}
              </p>
              {health && (
                <p className="mt-2 text-xs text-slate-500">
                  Backend capability flag:{' '}
                  <code>
                    live_vehicle_tracking[{selectedCityId}] ={' '}
                    {String(
                      health.data.capabilities.live_vehicle_tracking_by_city?.[selectedCityId] ??
                        false,
                    )}
                  </code>
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  to="/routes"
                  className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  Browse Scheduled Routes
                </Link>
                <Link
                  to="/plan"
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Plan a Scheduled Journey
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {!loading && !error && vehicleResp?.live_available && vehicleResp.vehicle && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <Radio className="h-4 w-4 shrink-0" />
            <span>
              Vehicle <strong>{vehicleResp.vehicle_id}</strong> on route{' '}
              <strong>{vehicleResp.vehicle.route_id ?? 'Unknown'}</strong> · Updated{' '}
              {vehicleResp.vehicle.telemetry_age_seconds}s ago
            </span>
          </div>
          <TransitMap
            center={[vehicleResp.vehicle.longitude, vehicleResp.vehicle.latitude]}
            zoom={15}
            markers={[
              {
                id: vehicleResp.vehicle_id,
                lat: vehicleResp.vehicle.latitude,
                lon: vehicleResp.vehicle.longitude,
                label: `Bus ${vehicleResp.vehicle_id}`,
                color: '#059669',
                kind: 'vehicle',
              },
            ]}
            heightClass="h-96"
          />
        </div>
      )}
    </div>
  );
}
