import type { WalkDirectionsResult } from '@ztransit/shared';
import { getWalkingDirections } from '../integrations/openrouteservice.adapter.js';

export async function computeWalkingRoute(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
): Promise<WalkDirectionsResult> {
  return getWalkingDirections(fromLat, fromLon, toLat, toLon);
}
