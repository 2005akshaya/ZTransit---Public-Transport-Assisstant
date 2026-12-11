import { LRUCache } from 'lru-cache';
import type { GeocodePlace, RouteDetail, WalkDirectionsResult } from '@ztransit/shared';

export const geocodeCache = new LRUCache<string, GeocodePlace | GeocodePlace[]>({
  max: 5000,
  ttl: 1000 * 60 * 60 * 24, // 24 hours
});

export const walkRouteCache = new LRUCache<string, WalkDirectionsResult>({
  max: 5000,
  ttl: 1000 * 60 * 60 * 24, // 24 hours
});

export const routeDetailCache = new LRUCache<string, RouteDetail>({
  max: 1000,
  ttl: 1000 * 60 * 15, // 15 minutes
});

export function clearAllCaches(): void {
  geocodeCache.clear();
  walkRouteCache.clear();
  routeDetailCache.clear();
}
