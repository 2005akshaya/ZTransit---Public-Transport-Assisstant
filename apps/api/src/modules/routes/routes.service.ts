import type { RouteDetail, RouteSummary } from '@ztransit/shared';
import { routeDetailCache } from '../../common/cache.js';
import { NotFoundError } from '../../common/errors.js';
import { getRouteDetailInDb, searchRoutesInDb, type SearchRoutesParams } from './routes.repository.js';

export async function listRoutes(params: SearchRoutesParams): Promise<{
  total: number;
  routes: RouteSummary[];
}> {
  return searchRoutesInDb(params);
}

export async function getRouteById(cityId: string, routeId: string): Promise<RouteDetail> {
  const cacheKey = `route:${cityId}:${routeId}`;
  const cached = routeDetailCache.get(cacheKey) as RouteDetail | undefined;
  if (cached) return cached;

  const detail = await getRouteDetailInDb(cityId, routeId);
  if (!detail) {
    throw new NotFoundError(`Route '${routeId}' not found for city '${cityId}'.`);
  }
  routeDetailCache.set(cacheKey, detail);
  return detail;
}
