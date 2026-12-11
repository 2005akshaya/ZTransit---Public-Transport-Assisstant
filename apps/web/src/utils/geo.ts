export function isValidCoordinate(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (lat === 0 && lon === 0) return false;
  return true;
}

export function sanitizeLineCoordinates(
  coords: Array<[number, number]>,
): Array<[number, number]> {
  return coords.filter(([lon, lat]) => isValidCoordinate(lat, lon));
}
