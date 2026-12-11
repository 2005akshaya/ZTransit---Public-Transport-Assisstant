import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { isValidCoordinate, sanitizeLineCoordinates } from '../utils/geo';

export interface MapMarker {
  id: string;
  lat: number;
  lon: number;
  label: string;
  color?: string;
  kind?: 'stop' | 'origin' | 'destination' | 'vehicle';
}

export interface MapLine {
  id: string;
  coordinates: Array<[number, number]>; // [lon, lat]
  color?: string;
  dashed?: boolean;
}

interface Props {
  center?: [number, number]; // [lon, lat]
  zoom?: number;
  markers?: MapMarker[];
  lines?: MapLine[];
  heightClass?: string;
}

const STOPS_SOURCE_ID = 'ztransit-stops-src';
const STOPS_LAYER_ID = 'ztransit-stops-circles';

export function TransitMap({
  center = [80.2707, 13.0827],
  zoom = 12,
  markers = [],
  lines = [],
  heightClass = 'h-80',
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pinMarkersRef = useRef<maplibregl.Marker[]>([]);
  const [mapError, setMapError] = useState<string | null>(null);
  const [tileWarning, setTileWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const safeCenter: [number, number] = isValidCoordinate(center[1], center[0])
      ? center
      : [80.2707, 13.0827];
    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: 'https://tiles.openfreemap.org/styles/liberty',
        center: safeCenter,
        zoom,
      });
      map.addControl(new maplibregl.NavigationControl(), 'top-right');
      map.on('error', (e) => {
        // Surface a non-blocking notice if base map style/tiles fail while keeping overlays usable
        const evt = e as { sourceId?: string } | undefined;
        if (!evt?.sourceId || evt.sourceId === 'openmaptiles') {
          setTileWarning('Base map tiles unavailable — transit stops and route lines remain active.');
        }
      });
      mapRef.current = map;
      return () => {
        map.remove();
        mapRef.current = null;
      };
    } catch (err) {
      setMapError(err instanceof Error ? err.message : 'Unable to initialize WebGL map.');
      return undefined;
    }
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyOverlays = () => {
      // 1. Clear DOM pin markers (used only for Origin/Destination/Live Vehicle)
      for (const m of pinMarkersRef.current) m.remove();
      pinMarkersRef.current = [];

      const validMarkers = markers.filter((m) => isValidCoordinate(m.lat, m.lon));
      const stopFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];
      const bounds = new maplibregl.LngLatBounds();
      let hasBounds = false;

      for (const m of validMarkers) {
        bounds.extend([m.lon, m.lat]);
        hasBounds = true;

        const isPin = m.kind === 'origin' || m.kind === 'destination' || m.kind === 'vehicle';
        if (isPin) {
          const popup = new maplibregl.Popup({ offset: 18 }).setText(m.label);
          const pin = new maplibregl.Marker({ color: m.color ?? '#2563eb' })
            .setLngLat([m.lon, m.lat])
            .setPopup(popup)
            .addTo(map);
          pinMarkersRef.current.push(pin);
        } else {
          stopFeatures.push({
            type: 'Feature',
            properties: {
              id: m.id,
              label: m.label,
              color: m.color ?? '#2563eb',
            },
            geometry: {
              type: 'Point',
              coordinates: [m.lon, m.lat],
            },
          });
        }
      }

      // 2. Render all bus stops via a single GPU-accelerated GeoJSON circle layer
      const existingStopsSrc = map.getSource(STOPS_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      const stopCollection: GeoJSON.FeatureCollection<GeoJSON.Point> = {
        type: 'FeatureCollection',
        features: stopFeatures,
      };

      if (existingStopsSrc) {
        existingStopsSrc.setData(stopCollection);
      } else {
        map.addSource(STOPS_SOURCE_ID, {
          type: 'geojson',
          data: stopCollection,
        });
        map.addLayer({
          id: STOPS_LAYER_ID,
          type: 'circle',
          source: STOPS_SOURCE_ID,
          paint: {
            'circle-radius': 6,
            'circle-color': ['coalesce', ['get', 'color'], '#2563eb'],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff',
          },
        });
        map.on('click', STOPS_LAYER_ID, (e) => {
          const feat = e.features?.[0];
          if (!feat || feat.geometry.type !== 'Point') return;
          const coords = feat.geometry.coordinates as [number, number];
          const label = String(feat.properties?.label ?? 'Bus Stop');
          new maplibregl.Popup({ offset: 12 }).setLngLat(coords).setText(label).addTo(map);
        });
        map.on('mouseenter', STOPS_LAYER_ID, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', STOPS_LAYER_ID, () => {
          map.getCanvas().style.cursor = '';
        });
      }

      // 3. Remove previous line layers/sources before adding updated route/walk lines
      const style = map.getStyle();
      if (style?.layers) {
        for (const layer of style.layers) {
          if (layer.id.startsWith('ztransit-line-')) {
            map.removeLayer(layer.id);
          }
        }
      }
      if (style?.sources) {
        for (const srcId of Object.keys(style.sources)) {
          if (srcId.startsWith('ztransit-line-')) {
            map.removeSource(srcId);
          }
        }
      }

      for (const line of lines) {
        const cleanCoords = sanitizeLineCoordinates(line.coordinates);
        if (cleanCoords.length < 2) continue;
        const id = `ztransit-line-${line.id}`;
        map.addSource(id, {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: cleanCoords,
            },
          },
        });
        map.addLayer(
          {
            id,
            type: 'line',
            source: id,
            paint: {
              'line-color': line.color ?? '#1d4ed8',
              'line-width': line.dashed ? 3 : 4,
              ...(line.dashed ? { 'line-dasharray': [2, 2] } : {}),
            },
          },
          STOPS_LAYER_ID,
        );
        for (const pt of cleanCoords) {
          bounds.extend(pt);
          hasBounds = true;
        }
      }

      if (hasBounds) {
        map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 400 });
      } else if (isValidCoordinate(center[1], center[0])) {
        map.flyTo({ center, zoom, duration: 300 });
      }
    };

    if (map.isStyleLoaded()) {
      applyOverlays();
    } else {
      map.once('load', applyOverlays);
    }
  }, [markers, lines, center, zoom]);

  if (mapError) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 p-4 text-center text-xs text-slate-600 ${heightClass}`}
      >
        Interactive map unavailable ({mapError}). Stop & route lists remain fully usable.
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-sm">
      {tileWarning && (
        <div
          role="status"
          className="pointer-events-none absolute left-2 top-2 z-10 max-w-xs rounded-lg border border-amber-200 bg-amber-50/95 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 shadow-sm"
        >
          {tileWarning}
        </div>
      )}
      <div ref={containerRef} className={`w-full ${heightClass}`} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-500">
        <span>Base map © OpenStreetMap contributors (ODbL) via OpenFreeMap</span>
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-brand-600" /> Bus Stop
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-brand-700" /> Bus Route
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 border-b-2 border-dashed border-slate-500" /> Walk Path
          </span>
        </span>
      </div>
    </div>
  );
}
