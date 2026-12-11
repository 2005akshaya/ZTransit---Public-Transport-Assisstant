import type { GeocodePlace } from '@ztransit/shared';
import { searchStopsInDb } from '../stops/stops.repository.js';
import { autocompletePhoton } from '../integrations/photon.adapter.js';
import { reverseNominatim, searchNominatim } from '../integrations/nominatim.adapter.js';
import { getCityMetadata } from '../../common/responseMeta.js';
import { logger } from '../../common/logger.js';

export async function searchLocations(params: {
  cityId: string;
  query: string;
  mode: 'autocomplete' | 'search';
  limit: number;
}): Promise<GeocodePlace[]> {
  const cityMeta = await getCityMetadata(params.cityId);

  // 1. Always search local verified bus stops first (sub-10ms, zero external dependency)
  let localPlaces: GeocodePlace[] = [];
  try {
    const localStops = await searchStopsInDb({
      cityId: params.cityId,
      query: params.query,
      limit: Math.min(params.limit, 5),
      offset: 0,
    });
    localPlaces = localStops.stops.map((s) => ({
      provider: 'local_stop',
      label: s.stop_name,
      lat: s.stop_lat,
      lon: s.stop_lon,
      category: 'bus_stop',
      stop_id: s.stop_id,
    }));
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Local stop lookup failed during geocoding; continuing with external provider',
    );
  }

  // 2. Query Photon for fast proximity-biased autocomplete or Nominatim for exact place search
  let externalPlaces: GeocodePlace[] = [];
  if (params.mode === 'autocomplete') {
    try {
      externalPlaces = await autocompletePhoton(
        params.query,
        cityMeta.center_lat,
        cityMeta.center_lon,
        params.limit,
      );
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Photon autocomplete failed; falling back to Nominatim search',
      );
      try {
        externalPlaces = await searchNominatim(
          params.query,
          `${cityMeta.name}, ${cityMeta.state_name}, India`,
          params.limit,
        );
      } catch (nomErr) {
        if (localPlaces.length === 0) throw nomErr;
        logger.warn(
          { err: nomErr instanceof Error ? nomErr.message : String(nomErr) },
          'Nominatim fallback also failed; returning local stop matches only',
        );
      }
    }
  } else {
    try {
      externalPlaces = await searchNominatim(
        params.query,
        `${cityMeta.name}, ${cityMeta.state_name}, India`,
        params.limit,
      );
    } catch (err) {
      if (localPlaces.length === 0) throw err;
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Nominatim search failed; returning local stop matches only',
      );
    }
  }

  // Keep external results bounded to the requested Tamil Nadu city's bbox (with ~0.15 deg margin)
  const boundedExternal = externalPlaces.filter(
    (p) =>
      p.lat >= cityMeta.bbox_min_lat - 0.15 &&
      p.lat <= cityMeta.bbox_max_lat + 0.15 &&
      p.lon >= cityMeta.bbox_min_lon - 0.15 &&
      p.lon <= cityMeta.bbox_max_lon + 0.15,
  );

  const finalExternal = boundedExternal.length > 0 ? boundedExternal : externalPlaces;

  if (finalExternal.length === 0 && localPlaces.length > 0) {
    return localPlaces;
  }

  return [...localPlaces, ...finalExternal].slice(0, params.limit * 2);
}

export async function reverseGeocodeLocation(lat: number, lon: number): Promise<GeocodePlace> {
  return reverseNominatim(lat, lon);
}
