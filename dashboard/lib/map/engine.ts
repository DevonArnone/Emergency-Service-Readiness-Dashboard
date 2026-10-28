import { setWorkerUrl } from 'maplibre-gl'

export type RGBA = [number, number, number, number]

let workerConfigured = false
export function configureWorker() {
  if (workerConfigured) return
  // Served from public/ (copied by scripts/copy-map-worker.mjs) so dev and production bundles agree on its URL.
  setWorkerUrl('/vendor/maplibre-gl-worker.mjs')
  workerConfigured = true
}

export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

/** Resolves a CSS color token (hex or rgba) to deck.gl's RGBA tuple. */
export function tokenColor(name: string, alpha?: number): RGBA {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha ?? 255]
  }
  const rgba = value.match(/rgba?\(([^)]+)\)/)
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map((part) => part.trim())
    return [Number(r), Number(g), Number(b), alpha ?? Math.round(Number(a) * 255)]
  }
  return [255, 255, 255, alpha ?? 255]
}
