/**
 * NEXRAD base reflectivity composites (NOAA data) served as web-mercator tiles by the Iowa Environmental Mesonet.
 * Free, no key. Each frame is the national composite a fixed number of minutes before the latest one.
 */
export const RADAR_OFFSETS = [50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0] as const
export const LATEST_FRAME = RADAR_OFFSETS.length - 1
export const RADAR_ATTRIBUTION = 'Radar: <a href="https://mesonet.agron.iastate.edu/ogc/">NOAA NEXRAD via Iowa Environmental Mesonet</a>'

export const radarTiles = (offset: number) => `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913${offset ? `-m${String(offset).padStart(2, '0')}m` : ''}/{z}/{x}/{y}.png`

export const frameLabel = (offset: number) => (offset ? `−${offset} min` : 'Latest')

/** The standard reflectivity ramp the tiles are drawn with, for the legend. */
export const REFLECTIVITY_STOPS: [number, string][] = [[5, '#04e9e7'], [20, '#019ff4'], [30, '#02fd02'], [40, '#fdf802'], [50, '#fd9500'], [60, '#fd0000'], [70, '#f800fd']]

/** Alert tone by NWS severity, shared by the alert list and the alert areas drawn on the map. */
export type AlertTone = 'critical' | 'attention' | 'advisory'
export function alertTone(severity?: string | null): AlertTone {
  const level = (severity || '').toLowerCase()
  if (level === 'extreme' || level === 'severe') return 'critical'
  if (level === 'moderate') return 'attention'
  return 'advisory'
}

/** A stable key for an alert; NWS ids can be missing in cached or partial reports. */
export const alertKey = (alert: { id?: string | null; event?: string | null }, index: number) => alert.id || `${alert.event || 'alert'}-${index}`
