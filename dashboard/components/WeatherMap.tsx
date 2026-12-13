'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson'
import { CloudOff, Crosshair, Expand, Layers as LayersIcon, Minus, Plus } from 'lucide-react'
import { AttributionControl, LngLatBounds, Map as MapLibreMap, ScaleControl, type GeoJSONSource } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { configureWorker, webglAvailable } from '@/lib/map/engine'
import { alertKey, alertTone, LATEST_FRAME, RADAR_ATTRIBUTION, RADAR_OFFSETS, radarTiles, REFLECTIVITY_STOPS, type AlertTone } from '@/lib/map/radar'
import { BASEMAP_SOURCE, buildStyle, countyBounds, readPalette, type CountyCollection } from '@/lib/map/style'
import type { WeatherAlert } from '@/lib/schemas'
import { cn } from '@/lib/utils'
import styles from './map.module.css'
import weather from './weather.module.css'

type WeatherLayer = 'radar' | 'alerts' | 'terrain'
const LAYER_LABEL: Record<WeatherLayer, string> = { radar: 'Radar reflectivity', alerts: 'Alert areas', terrain: 'Terrain relief' }
const TONE_TOKEN: Record<AlertTone, string> = { critical: '--stage-bad', attention: '--stage-warn', advisory: '--stage-incident-other' }
const TONE_LABEL: Record<AlertTone, string> = { critical: 'Critical alert area', attention: 'Attention alert area', advisory: 'Advisory area' }
const RADAR_OPACITY = 0.72

export type WeatherMapProps = {
  alerts: WeatherAlert[]
  /** Index into RADAR_OFFSETS; the last frame is the latest composite. */
  frame: number
  selectedAlertId?: string | null
  onAlertSelect?: (id: string | null) => void
  className?: string
  /** Docked panels rendered over the map canvas. */
  overlay?: ReactNode
  /** Width in px covered by a panel docked over the map's right edge; controls and framing keep clear of it. */
  insetRight?: number
  layersOpenDefault?: boolean
}

const formatLat = (lat: number) => `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`
const formatLon = (lon: number) => `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`
const cssToken = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'

/** The county plus its surroundings, so storms approaching the county are in view. */
function regionBounds(county: CountyCollection): [[number, number], [number, number]] {
  const [[west, south], [east, north]] = countyBounds(county)
  return [[west - 0.45, south - 0.3], [east + 0.45, north + 0.3]]
}

function alertFeatures(alerts: WeatherAlert[]): FeatureCollection<Polygon | MultiPolygon> {
  const features: Feature<Polygon | MultiPolygon>[] = []
  alerts.forEach((alert, index) => {
    if (!alert.geometry) return
    features.push({ type: 'Feature', properties: { id: alertKey(alert, index), tone: alertTone(alert.severity), event: alert.event || 'Weather alert' }, geometry: alert.geometry as Polygon | MultiPolygon })
  })
  return { type: 'FeatureCollection', features }
}

function geometryBounds(geometry: Polygon | MultiPolygon) {
  const rings: Position[][] = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()
  const bounds = new LngLatBounds()
  rings.flat().forEach(([lon, lat]) => bounds.extend([lon, lat]))
  return bounds
}

export default function WeatherMap({ alerts, frame, selectedAlertId, onAlertSelect, className, overlay, insetRight = 0, layersOpenDefault = false }: WeatherMapProps) {
  const stageRef = useRef<HTMLElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const countyRef = useRef<CountyCollection | null>(null)
  const selectRef = useRef(onAlertSelect)
  const fitted = useRef('')
  const [styleReady, setStyleReady] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [basemapOffline, setBasemapOffline] = useState(false)
  const [radarOffline, setRadarOffline] = useState(false)
  const [zoom, setZoom] = useState(8.6)
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const [layers, setLayers] = useState<Record<WeatherLayer, boolean>>({ radar: true, alerts: true, terrain: true })
  const [layersOpen, setLayersOpen] = useState(layersOpenDefault)
  useEffect(() => { setLayersOpen(layersOpenDefault) }, [layersOpenDefault])
  useEffect(() => { selectRef.current = onAlertSelect }, [onAlertSelect])
  const framing = useRef({ insetRight, layersOpen })
  useEffect(() => { framing.current = { insetRight, layersOpen } }, [insetRight, layersOpen])
  const padding = () => ({ top: 28, bottom: 28, left: framing.current.layersOpen ? 236 : 28, right: 64 + framing.current.insetRight })

  const areas = useMemo(() => alertFeatures(alerts), [alerts])

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    if (!webglAvailable()) { setUnavailable(true); return }
    configureWorker()
    let disposed = false
    let map: MapLibreMap | null = null
    fetch('/maps/fairfax-county.geojson').then((response) => response.json()).then((county: CountyCollection) => {
      if (disposed) return
      countyRef.current = county
      try {
        map = new MapLibreMap({
          container,
          style: buildStyle(readPalette(), county, { buildings: false, terrain: true }),
          bounds: regionBounds(county),
          fitBoundsOptions: { padding: padding() },
          minZoom: 6,
          maxZoom: 12.5,
          maxPitch: 0,
          dragRotate: false,
          attributionControl: false,
          fadeDuration: 0,
        })
      } catch {
        setUnavailable(true)
        return
      }
      mapRef.current = map
      map.touchZoomRotate.disableRotation()
      map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
      map.addControl(new ScaleControl({ unit: 'imperial', maxWidth: 110 }), 'bottom-left')
      map.on('load', () => {
        if (disposed || !map) return
        // Radar sits above the outside mask so approaching weather stays legible, and below the glowing boundary.
        RADAR_OFFSETS.forEach((offset, index) => {
          map!.addSource(`radar-${index}`, { type: 'raster', tiles: [radarTiles(offset)], tileSize: 256, maxzoom: 10, attribution: RADAR_ATTRIBUTION })
          map!.addLayer({ id: `radar-${index}`, type: 'raster', source: `radar-${index}`, paint: { 'raster-opacity': index === LATEST_FRAME ? RADAR_OPACITY : 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'county-glow')
        })
        map.addSource('alerts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        const toneColor = ['match', ['get', 'tone'], 'critical', cssToken(TONE_TOKEN.critical), 'attention', cssToken(TONE_TOKEN.attention), cssToken(TONE_TOKEN.advisory)] as unknown as string
        map.addLayer({ id: 'alert-fill', type: 'fill', source: 'alerts', paint: { 'fill-color': toneColor, 'fill-opacity': 0.12 } }, 'county-glow')
        map.addLayer({ id: 'alert-glow', type: 'line', source: 'alerts', paint: { 'line-color': toneColor, 'line-width': 8, 'line-blur': 8, 'line-opacity': 0 } }, 'county-glow')
        map.addLayer({ id: 'alert-line', type: 'line', source: 'alerts', paint: { 'line-color': toneColor, 'line-width': 1.6, 'line-dasharray': [3, 2], 'line-opacity': 0.9 } }, 'county-glow')
        map.on('click', 'alert-fill', (event) => selectRef.current?.(String(event.features?.[0]?.properties?.id ?? '') || null))
        map.on('mouseenter', 'alert-fill', () => { map!.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', 'alert-fill', () => { map!.getCanvas().style.cursor = '' })
        setStyleReady(true)
        container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
      })
      map.on('idle', () => { if (stageRef.current) stageRef.current.dataset.mapIdle = 'true' })
      map.on('movestart', () => { delete stageRef.current?.dataset.mapIdle })
      map.on('zoom', () => setZoom(map!.getZoom()))
      map.on('mousemove', (event) => setCursor([event.lngLat.lng, event.lngLat.lat]))
      map.on('mouseout', () => setCursor(null))
      map.on('error', (event) => {
        const source = (event as { sourceId?: string }).sourceId
        if (source === BASEMAP_SOURCE) setBasemapOffline(true)
        if (source?.startsWith('radar-')) setRadarOffline(true)
      })
      map.on('webglcontextlost', () => setUnavailable(true))
    }).catch(() => setUnavailable(true))
    const observer = new ResizeObserver(() => mapRef.current?.resize())
    observer.observe(container)
    return () => {
      disposed = true
      observer.disconnect()
      mapRef.current?.remove()
      mapRef.current = null
    }
    // The map is created once; props are applied by the effects below.
  }, [])

  // Show one radar frame at a time; every frame stays loaded so the loop never flickers.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReady) return
    RADAR_OFFSETS.forEach((_, index) => {
      map.setLayoutProperty(`radar-${index}`, 'visibility', layers.radar ? 'visible' : 'none')
      map.setPaintProperty(`radar-${index}`, 'raster-opacity', index === frame ? RADAR_OPACITY : 0)
    })
  }, [styleReady, frame, layers.radar])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReady) return
    map.setLayoutProperty('hillshade', 'visibility', layers.terrain ? 'visible' : 'none')
    for (const id of ['alert-fill', 'alert-glow', 'alert-line']) map.setLayoutProperty(id, 'visibility', layers.alerts ? 'visible' : 'none')
  }, [styleReady, layers.terrain, layers.alerts])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReady) return
    ;(map.getSource('alerts') as GeoJSONSource | undefined)?.setData(areas)
  }, [styleReady, areas])

  // The selected alert area glows and comes into view.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReady) return
    const selected = selectedAlertId ?? ''
    map.setPaintProperty('alert-glow', 'line-opacity', ['case', ['==', ['get', 'id'], selected], 0.55, 0])
    map.setPaintProperty('alert-line', 'line-width', ['case', ['==', ['get', 'id'], selected], 2.6, 1.6])
    map.setPaintProperty('alert-fill', 'fill-opacity', ['case', ['==', ['get', 'id'], selected], 0.22, 0.12])
    // Fly only when the selection changes, not when a refetch replaces the areas.
    if (fitted.current === selected) return
    const feature = areas.features.find((item) => item.properties?.id === selectedAlertId)
    if (feature) { fitted.current = selected; map.fitBounds(geometryBounds(feature.geometry), { padding: padding(), maxZoom: 10.5, duration: 1400 }) }
    else if (!selected) fitted.current = ''
  }, [styleReady, selectedAlertId, areas])

  const resetView = () => {
    const map = mapRef.current
    if (map && countyRef.current) map.fitBounds(regionBounds(countyRef.current), { padding: padding(), duration: 900 })
    onAlertSelect?.(null)
  }
  const toggle = (layer: WeatherLayer) => setLayers((current) => ({ ...current, [layer]: !current[layer] }))
  const counts: Record<WeatherLayer, string | undefined> = { radar: `${RADAR_OFFSETS.length}`, alerts: `${areas.features.length}`, terrain: undefined }
  const tones = (['critical', 'attention', 'advisory'] as AlertTone[]).filter((tone) => areas.features.some((feature) => feature.properties?.tone === tone))
  const ramp = `linear-gradient(90deg, ${REFLECTIVITY_STOPS.map(([, color], index) => `${color} ${(index / (REFLECTIVITY_STOPS.length - 1)) * 100}%`).join(', ')})`

  return (
    <section ref={stageRef} className={cn('ui-stage', styles.map, styles.geo, styles.geoFill, className)} aria-label="Weather radar map" data-ui="weather-map" data-engine={unavailable ? 'none' : 'webgl'} style={{ ['--map-inset-right' as string]: `${insetRight}px` }}>
      <header className="ui-stage-header">
        <div><h2>Radar and alert areas</h2><p>NEXRAD base reflectivity over Fairfax County · last 50 minutes</p></div>
        <div className={styles.layers} role="group" aria-label="Map layers">
          <button type="button" className="ui-stage-button" aria-pressed={layers.radar} onClick={() => toggle('radar')}>Radar</button>
          <button type="button" className="ui-stage-button" aria-pressed={layers.alerts} onClick={() => toggle('alerts')}>Alert areas</button>
          <button type="button" className="ui-stage-button" aria-expanded={layersOpen} aria-controls="weather-layer-panel" onClick={() => setLayersOpen((open) => !open)}><LayersIcon aria-hidden="true" />All layers</button>
        </div>
      </header>
      <div className={styles.canvas}>
        <div ref={containerRef} className={styles.geoCanvas} />
        {unavailable
          ? <div className={weather.mapUnavailable} role="status"><CloudOff aria-hidden="true" /><p>The radar map needs WebGL, which this browser cannot provide. Forecast and alerts below are unaffected.</p></div>
          : !styleReady && <div className={styles.geoLoading} aria-hidden="true" />}
        {layersOpen && !unavailable && (
          <div id="weather-layer-panel" className={styles.layerPanel} role="group" aria-label="All map layers">
            <p className="ui-label">Layers</p>
            {(Object.keys(LAYER_LABEL) as WeatherLayer[]).map((layer) => (
              <button key={layer} type="button" aria-pressed={layers[layer]} onClick={() => toggle(layer)}>
                <i aria-hidden="true" />
                <span>{LAYER_LABEL[layer]}</span>
                {counts[layer] !== undefined && <b aria-hidden="true">{counts[layer]}</b>}
              </button>
            ))}
          </div>
        )}
        {overlay}
        {!unavailable && (
          <div className={styles.tools}>
            <button type="button" className="ui-stage-button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()} disabled={zoom >= 12.4}><Plus aria-hidden="true" /></button>
            <button type="button" className="ui-stage-button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()} disabled={zoom <= 6.1}><Minus aria-hidden="true" /></button>
            <button type="button" className="ui-stage-button" aria-label="Reset map view" onClick={resetView}><Crosshair aria-hidden="true" /></button>
            <button type="button" className="ui-stage-button" aria-label="Focus map full screen" onClick={() => void stageRef.current?.requestFullscreen?.()}><Expand aria-hidden="true" /></button>
          </div>
        )}
        {cursor && <p className={styles.readout} aria-hidden="true"><span>{formatLat(cursor[1])}</span><span>{formatLon(cursor[0])}</span><span>Z {zoom.toFixed(1)}</span></p>}
        {(basemapOffline || radarOffline) && <p className={styles.offline} role="status">{radarOffline ? 'Radar tiles unavailable · use the official source' : 'Basemap unavailable · county outline only'}</p>}
      </div>
      <ul className={styles.legend} aria-label="Map legend">
        <li className={weather.ramp}><span>Reflectivity</span><i style={{ background: ramp }} /><span className="ui-mono">5–70+ dBZ</span></li>
        {tones.map((tone) => <li key={tone}><i data-kind="alert-area" data-tone={tone} className={weather.areaSwatch} />{TONE_LABEL[tone]}</li>)}
        <li><i data-kind="boundary" />County boundary</li>
      </ul>
    </section>
  )
}
