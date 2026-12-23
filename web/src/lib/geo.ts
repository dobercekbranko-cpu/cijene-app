/** Straight-line distance in kilometres between two points (haversine). */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

export const RADIUS_MIN_KM = 1
export const RADIUS_MAX_KM = 30
export const RADIUS_DEFAULT_KM = 3

export function clampRadius(km: number): number {
  if (!Number.isFinite(km)) return RADIUS_DEFAULT_KM
  return Math.min(RADIUS_MAX_KM, Math.max(RADIUS_MIN_KM, Math.round(km)))
}
