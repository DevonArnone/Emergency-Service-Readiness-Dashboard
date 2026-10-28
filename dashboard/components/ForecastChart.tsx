'use client'

import { useMemo, useState, type PointerEvent } from 'react'
import crosshair from './crosshair.module.css'
import styles from './forecast.module.css'

export type ForecastPoint = {
  start: number | null
  temperature: number | null
  unit: string
  precipitation: number | null
  windSpeed: string | null
  windDirection: string | null
  daytime: boolean | null
  label: string
}

const DIRECTIONS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
export const windAngle = (direction?: string | null) => { const index = DIRECTIONS.indexOf((direction || '').toUpperCase()); return index < 0 ? null : index * 22.5 }
const windNumber = (speed?: string | null) => speed?.match(/(\d+)(?!.*\d)/)?.[1] ?? null

const W = 900, LEFT = 44, RIGHT = 884
const TEMP_TOP = 24, TEMP_BOTTOM = 146, RAIN_TOP = 172, RAIN_BOTTOM = 208, WIND_Y = 226, AXIS_Y = 262, H = 270

const clock = (ms: number) => new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms)

/**
 * The forecast on the stage: a glowing temperature line over a gradient, precipitation chance as bars, wind arrows
 * pointing downwind, night bands, a "now" line, and a hover crosshair. Missing readings break the line; nothing is interpolated.
 */
export default function ForecastChart({ points, now, hourly, highlight, label }: { points: ForecastPoint[]; now: number; hourly: boolean; highlight?: [number, number] | null; label: string }) {
  const [hover, setHover] = useState<{ index: number; left: number; flip: boolean } | null>(null)
  const values = points.map((point) => point.temperature).filter((value): value is number => value != null)
  const low = Math.min(...values) - 3, high = Math.max(...values) + 3
  const slot = (RIGHT - LEFT) / Math.max(1, points.length)
  const x = (index: number) => LEFT + slot * (index + 0.5)
  const y = (temperature: number) => TEMP_BOTTOM - ((temperature - low) / Math.max(1, high - low)) * (TEMP_BOTTOM - TEMP_TOP)

  // Fractional slot position for a moment in time, from the recorded period starts.
  const position = useMemo(() => {
    const starts = points.map((point) => point.start)
    return (ms: number) => {
      for (let index = 0; index < starts.length; index += 1) {
        const from = starts[index], to = starts[index + 1] ?? (from != null && starts[index - 1] != null ? from + (from - starts[index - 1]!) : null)
        if (from == null || to == null || to <= from) continue
        if (ms >= from && ms < to) return index + (ms - from) / (to - from)
      }
      return null
    }
  }, [points])
  const nowAt = position(now)
  // The selected forecast period, clamped to the plotted range.
  const first = points[0]?.start, last = points.at(-1)?.start
  const clamped = (ms: number) => (first != null && ms <= first ? 0 : last != null && ms > last ? position(ms) ?? points.length : position(ms))
  const spanAt = highlight && first != null && highlight[1] > first ? [clamped(highlight[0]), clamped(highlight[1])] : null

  // Contiguous runs of readings; a missing reading breaks the line.
  const segments = useMemo(() => {
    const runs: number[][] = []
    let run: number[] = []
    points.forEach((point, index) => { if (point.temperature == null) { if (run.length) runs.push(run); run = [] } else run.push(index) })
    if (run.length) runs.push(run)
    return runs
  }, [points])
  const nights = useMemo(() => {
    const bands: [number, number][] = []
    points.forEach((point, index) => {
      if (point.daytime !== false) return
      const last = bands.at(-1)
      if (last && last[1] === index) last[1] = index + 1
      else bands.push([index, index + 1])
    })
    return bands
  }, [points])

  if (!values.length) return <p className="ui-empty-inline">Temperature readings unavailable. Use the official source or refresh the report.</p>

  const line = (run: number[]) => run.map((index, order) => `${order ? 'L' : 'M'}${x(index).toFixed(1)} ${y(points[index].temperature!).toFixed(1)}`).join(' ')
  const area = (run: number[]) => `${line(run)} L${x(run.at(-1)!).toFixed(1)} ${TEMP_BOTTOM} L${x(run[0]).toFixed(1)} ${TEMP_BOTTOM} Z`
  const ticks = [0, 1, 2, 3].map((tick) => low + ((high - low) * tick) / 3)
  const windEvery = hourly ? 3 : 1

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const svgX = ((event.clientX - box.left) / box.width) * W
    const index = Math.floor((svgX - LEFT) / slot)
    if (index < 0 || index >= points.length) { setHover(null); return }
    setHover({ index, left: (x(index) / W) * box.width, flip: x(index) > W * 0.62 })
  }
  const hovered = hover ? points[hover.index] : null

  return (
    <div className={styles.scroller} tabIndex={0} role="region" aria-label={label}>
      <div className={styles.plot} onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)} data-ui="hourly-chart" data-mode={hourly ? 'hourly' : 'periods'}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: temperatures from ${Math.min(...values)} to ${Math.max(...values)} degrees`}>
          <defs>
            <linearGradient id="forecast-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--stage-cobalt)" stopOpacity="0.34" /><stop offset="100%" stopColor="var(--stage-cobalt)" stopOpacity="0" /></linearGradient>
            <filter id="forecast-glow" x="-5%" y="-30%" width="110%" height="160%"><feGaussianBlur stdDeviation="4" /></filter>
          </defs>
          {nights.map(([from, to]) => <g key={from}><rect x={LEFT + slot * from} y={TEMP_TOP - 12} width={slot * (to - from)} height={RAIN_BOTTOM - TEMP_TOP + 12} className={styles.night} />{to - from >= (hourly ? 4 : 1) && <text x={LEFT + slot * from + 6} y={TEMP_TOP - 2} className={styles.nightLabel}>Night</text>}</g>)}
          {spanAt && spanAt[0] != null && spanAt[1] != null && <rect x={LEFT + slot * spanAt[0]} y={TEMP_TOP - 12} width={Math.max(2, slot * (spanAt[1] - spanAt[0]))} height={RAIN_BOTTOM - TEMP_TOP + 12} className={styles.span} />}
          {ticks.map((value) => <g key={value}><line x1={LEFT} x2={RIGHT} y1={y(value)} y2={y(value)} className={styles.grid} /><text x={LEFT - 8} y={y(value) + 4} textAnchor="end" className={styles.axis}>{Math.round(value)}°</text></g>)}
          <line x1={LEFT} x2={RIGHT} y1={RAIN_BOTTOM} y2={RAIN_BOTTOM} className={styles.grid} />
          <line x1={LEFT} x2={RIGHT} y1={AXIS_Y - 13} y2={AXIS_Y - 13} className={styles.gridFaint} />
          <line x1={LEFT} x2={RIGHT} y1={RAIN_TOP} y2={RAIN_TOP} className={styles.gridFaint} />
          <text x={LEFT - 8} y={RAIN_TOP + 4} textAnchor="end" className={styles.axis}>100%</text>
          <text x={LEFT - 8} y={RAIN_BOTTOM} textAnchor="end" className={styles.axis}>0%</text>
          {points.map((point, index) => point.precipitation != null && point.precipitation > 0 && <rect key={index} x={x(index) - slot * 0.34} width={slot * 0.68} y={RAIN_BOTTOM - (point.precipitation / 100) * (RAIN_BOTTOM - RAIN_TOP)} height={(point.precipitation / 100) * (RAIN_BOTTOM - RAIN_TOP)} rx="1" className={styles.rain} data-hover={hover?.index === index || undefined} />)}
          {segments.map((run) => <path key={`a${run[0]}`} d={area(run)} fill="url(#forecast-area)" />)}
          {segments.map((run) => <path key={`g${run[0]}`} d={line(run)} className={styles.glow} filter="url(#forecast-glow)" />)}
          {segments.map((run) => <path key={`l${run[0]}`} d={line(run)} className={styles.line} />)}
          {segments.filter((run) => run.length === 1).map((run) => <circle key={`p${run[0]}`} cx={x(run[0])} cy={y(points[run[0]].temperature!)} r="3" className={styles.dot} />)}
          {points.map((point, index) => {
            const angle = windAngle(point.windDirection)
            if (index % windEvery || angle === null) return null
            return <g key={index} transform={`translate(${x(index)} ${WIND_Y})`}><path d="M0 -7 L4 3 L0 1 L-4 3 Z" transform={`rotate(${angle + 180})`} className={styles.arrow} /><text y="16" textAnchor="middle" className={styles.windText}>{windNumber(point.windSpeed) ?? ''}</text></g>
          })}
          {points.map((point, index) => point.label && <text key={index} x={x(index)} y={AXIS_Y} textAnchor="middle" className={styles.tick} data-day={point.label.length > 3 || undefined}>{point.label}</text>)}
          {nowAt != null && <g className={styles.now}><line x1={LEFT + slot * nowAt} x2={LEFT + slot * nowAt} y1={TEMP_TOP - 14} y2={RAIN_BOTTOM} /><rect x={LEFT + slot * nowAt - 15} y={TEMP_TOP - 22} width="30" height="13" rx="2" /><text x={LEFT + slot * nowAt} y={TEMP_TOP - 12.5} textAnchor="middle">NOW</text></g>}
          {hovered?.temperature != null && <circle cx={x(hover!.index)} cy={y(hovered.temperature)} r="5" className={styles.hoverDot} />}
        </svg>
        {hover && hovered && (
          <div className={crosshair.crosshair} style={{ left: hover.left }} aria-hidden="true">
            <b style={hover.flip ? { transform: 'translateX(calc(-100% - 10px))' } : undefined}>{hovered.start ? clock(hovered.start) : hovered.label} · {hovered.temperature == null ? '—' : `${Math.round(hovered.temperature)}°${hovered.unit}`} · {hovered.precipitation == null ? '— precip.' : `${hovered.precipitation}% precip.`} · {hovered.windDirection || '—'} {hovered.windSpeed || ''}</b>
          </div>
        )}
      </div>
    </div>
  )
}
