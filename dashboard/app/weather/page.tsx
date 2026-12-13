'use client'

import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, MapPin, RefreshCw } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useCallback, useMemo, useState } from 'react'
import ForecastChart, { windAngle, type ForecastPoint } from '@/components/ForecastChart'
import RadarScrubber from '@/components/RadarScrubber'
import { Button, ErrorState, LoadingState, PageHeader, Panel, StatusBadge, SummaryStrip, type StatusTone } from '@/components/ui'
import { useDockedInspector } from '@/hooks/useMediaQuery'
import { api, queryKeys } from '@/lib/api'
import { alertKey, alertTone, LATEST_FRAME, type AlertTone } from '@/lib/map/radar'
import type { FairfaxWeather } from '@/lib/schemas'
import { cn, formatDate } from '@/lib/utils'
import mapStyles from '@/components/map.module.css'
import styles from './weather.module.css'

const WeatherMap = dynamic(() => import('@/components/WeatherMap'), {
  ssr: false,
  loading: () => <section className={cn('ui-stage', mapStyles.map, mapStyles.geo, mapStyles.geoFill, styles.commandMap)} aria-hidden="true"><div className={mapStyles.canvas}><div className={mapStyles.geoLoading} /></div></section>,
})

function formatClock(value?: string | null) {
  if (!value) return 'Not reported'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not reported'
  return new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }).format(date)
}

const SEVERITY: Record<AlertTone, { label: string; tone: StatusTone }> = { critical: { label: 'Critical', tone: 'danger' }, attention: { label: 'Attention', tone: 'warning' }, advisory: { label: 'Advisory', tone: 'info' } }
const parse = (value?: string | null) => { const ms = value ? Date.parse(value) : NaN; return Number.isNaN(ms) ? null : ms }
const formatTemp = (value?: number | null, unit?: string | null) => (value == null ? '—' : `${Math.round(value)}°${unit || 'F'}`)

function chartPoints(data: FairfaxWeather): { points: ForecastPoint[]; hourly: boolean } {
  if (data.hourly_periods.length) {
    return {
      hourly: true,
      points: data.hourly_periods.map((hour) => {
        const start = parse(hour.start_time)
        const date = start == null ? null : new Date(start)
        return { start, temperature: hour.temperature ?? null, unit: hour.temperature_unit || 'F', precipitation: hour.probability_of_precipitation ?? null, windSpeed: hour.wind_speed ?? null, windDirection: hour.wind_direction ?? null, daytime: hour.is_daytime ?? null, label: !date || date.getHours() % 6 ? '' : date.getHours() === 0 ? formatDate(hour.start_time, 'EEE') : formatDate(hour.start_time, 'HH') }
      }),
    }
  }
  return {
    hourly: false,
    points: data.forecast_periods.map((period, index) => ({ start: parse(period.start_time), temperature: period.temperature ?? null, unit: period.temperature_unit || 'F', precipitation: period.probability_of_precipitation ?? null, windSpeed: period.wind_speed ?? null, windDirection: period.wind_direction ?? null, daytime: period.is_daytime ?? null, label: period.start_time ? `${formatDate(period.start_time, 'EEE')}${period.is_daytime === false ? ' nt' : ''}` : String(index + 1) })),
  }
}

/** Compass rose with a glowing arrow pointing downwind; the label names where the wind comes from. */
function WindDial({ direction, size = 104 }: { direction?: string | null; size?: number }) {
  const angle = windAngle(direction)
  return (
    <svg className={styles.dial} viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={angle === null ? 'Wind direction not reported' : `Wind from ${direction}`}>
      <circle cx="50" cy="50" r="38" className={styles.dialRing} />
      {Array.from({ length: 16 }, (_, index) => <line key={index} x1="50" y1="12" x2="50" y2={index % 4 ? 15 : 18} className={styles.dialTick} transform={`rotate(${index * 22.5} 50 50)`} />)}
      {([['N', 50, 29], ['E', 74, 53.5], ['S', 50, 78], ['W', 26, 53.5]] as const).map(([label, x, y]) => <text key={label} x={x} y={y} textAnchor="middle" className={styles.dialLabel}>{label}</text>)}
      {angle !== null && <g transform={`rotate(${angle + 180} 50 50)`} className={styles.dialArrow}><path d="M50 20 L44 36 L50 32 L56 36 Z" /><line x1="50" y1="32" x2="50" y2="74" /><circle cx="50" cy="50" r="3" /></g>}
    </svg>
  )
}

export default function WeatherPage() {
  const [selectedPeriod, setSelectedPeriod] = useState(0)
  const [selectedAlert, setSelectedAlert] = useState<string | null>(null)
  const [frame, setFrame] = useState(LATEST_FRAME)
  const onFrame = useCallback((next: number) => setFrame(next), [])
  const docked = useDockedInspector()
  const weather = useQuery({ queryKey: queryKeys.weather, queryFn: api.weatherFairfax, refetchInterval: 10 * 60 * 1000 })
  const [now] = useState(() => Date.now())

  const data = weather.data
  const periods = data?.forecast_periods || []
  const hours = data?.hourly_periods || []
  const selectedIndex = selectedPeriod < periods.length ? selectedPeriod : 0
  const selected = periods[selectedIndex]
  const thisHour = hours[0]
  const sourceTime = data?.source.source_updated_at || data?.source.retrieved_at
  const statusLabel = data?.status === 'unavailable' ? 'Unavailable' : data?.stale ? 'Stale report' : 'Current report'
  const chart = useMemo(() => (data ? chartPoints(data) : { points: [], hourly: false }), [data])
  const day = hours.slice(0, 24).map((hour) => hour.temperature).filter((value): value is number => value != null)
  const highlight = selected && parse(selected.start_time) != null && parse(selected.end_time) != null ? [parse(selected.start_time)!, parse(selected.end_time)!] as [number, number] : null
  const reportNote = data?.stale ? 'stale cached report' : data?.status === 'unavailable' ? 'unavailable' : 'current report'

  const unknownAlerts = !data?.available || data.stale
  const conditions = data && (
    <Panel title={thisHour ? 'This hour' : periods[0]?.name || 'Forecast'} description={thisHour ? 'NWS hourly forecast' : 'NWS period forecast'} data-ui="conditions">
      <div className={styles.now}>
        <div>
          <strong className="ui-num">{formatTemp(thisHour ? thisHour.temperature : periods[0]?.temperature, thisHour?.temperature_unit ?? periods[0]?.temperature_unit)}</strong>
          <p>{thisHour?.short_forecast || periods[0]?.short_forecast || 'Forecast not reported'}</p>
        </div>
        <WindDial direction={thisHour?.wind_direction ?? data.wind.direction} size={88} />
      </div>
      <dl className={cn('ui-facts', styles.nowFacts)}>
        <div><dt>Wind</dt><dd>{thisHour?.wind_speed || data.wind.speed || '—'}{(thisHour?.wind_direction || data.wind.direction) && <small> from {thisHour?.wind_direction || data.wind.direction}</small>}</dd></div>
        <div><dt>Precipitation</dt><dd>{thisHour?.probability_of_precipitation == null ? 'Not reported' : `${thisHour.probability_of_precipitation}% chance`}</dd></div>
        <div><dt>Next 24 h</dt><dd className="ui-num">{day.length ? `${Math.min(...day)}° – ${Math.max(...day)}°` : 'Not reported'}</dd></div>
        <div><dt>Report</dt><dd>{statusLabel}<small> · {formatClock(sourceTime)}</small></dd></div>
      </dl>
    </Panel>
  )

  const alertsPanel = data && (
    <Panel title="Active alerts" description="Public weather alerts for the forecast area" action={<StatusBadge tone={unknownAlerts ? 'warning' : data.active_alerts.length ? 'danger' : 'success'}>{unknownAlerts ? statusLabel : data.active_alerts.length ? 'Review' : 'Clear'}</StatusBadge>} flush>
      {data.active_alerts.length ? (
        <ul className={styles.hazards}>
          {data.active_alerts.map((alert, index) => {
            const key = alertKey(alert, index)
            const level = SEVERITY[alertTone(alert.severity)]
            return (
              <li key={key} data-selected={selectedAlert === key || undefined}>
                <div><StatusBadge tone={level.tone}>{level.label}</StatusBadge><time className="ui-mono" dateTime={alert.onset || undefined}>{formatClock(alert.onset)}</time></div>
                <h3>{alert.event || 'Weather alert'}</h3>
                <p>{alert.headline || alert.description || 'No public alert narrative returned.'}</p>
                <div>
                  {alert.ends ? <p>Expires {formatClock(alert.ends)}</p> : <span />}
                  {alert.geometry
                    ? <button type="button" className="ui-text-button" aria-pressed={selectedAlert === key} onClick={() => setSelectedAlert(selectedAlert === key ? null : key)}><MapPin aria-hidden="true" />{selectedAlert === key ? 'Shown on map' : 'Show area'}</button>
                    : <small>Zone alert · no drawn area</small>}
                </div>
              </li>
            )
          })}
        </ul>
      ) : <p className="ui-empty-inline">{unknownAlerts ? 'Current alerts unavailable. Check the official source.' : 'No active alerts were returned for the Fairfax County forecast area.'}</p>}
    </Panel>
  )

  return (
    <div className="ui-page" data-view="weather">
      <PageHeader title="Weather" description="Official National Weather Service forecast, NEXRAD radar, and active hazards for Fairfax County. Planning context only; it does not replace dispatch, public warning, or incident-command channels." actions={<Button onClick={() => weather.refetch()} busy={weather.isFetching}><RefreshCw aria-hidden="true" />Refresh report</Button>} />
      {weather.isError && <ErrorState message={weather.error.message} retry={() => weather.refetch()} />}

      {weather.isPending ? <Panel flush><LoadingState rows={8} label="Loading Fairfax weather" /></Panel> : data ? <>
        {(data.stale || data.status === 'unavailable') && (
          <div className="ui-notice" data-tone={data.status === 'unavailable' ? 'danger' : 'info'} role="status"><AlertTriangle aria-hidden="true" /><span>{data.status === 'unavailable' ? 'The weather source is unavailable. No forecast readings are shown; use the official source below.' : `Showing a stale cached report from ${formatClock(sourceTime)}. Refresh, or confirm conditions with the official source.`}{data.message ? ` ${data.message}` : ''}</span></div>
        )}
        <SummaryStrip label="Current weather readings" items={[
          { label: 'Active alerts', value: unknownAlerts ? '—' : data.active_alerts.length, detail: unknownAlerts ? 'current count unavailable' : data.active_alerts.length ? 'review below' : 'none returned', tone: data.active_alerts.length ? 'bad' : undefined },
          { label: 'Report state', value: statusLabel, detail: `as of ${formatClock(sourceTime)}`, tone: data.status === 'unavailable' ? 'bad' : data.stale ? 'warn' : undefined },
          { label: 'Next 24 hours', value: day.length ? `${Math.min(...day)}–${Math.max(...day)}°` : '—', detail: day.length ? 'forecast low to high' : `${periods.length} forecast periods` },
          { label: 'Current wind', value: data.wind.speed || '—', detail: data.wind.direction ? `from ${data.wind.direction}` : 'direction not reported' },
        ]} />

        <div className={styles.command}>
          <WeatherMap alerts={data.active_alerts} frame={frame} selectedAlertId={selectedAlert} onAlertSelect={setSelectedAlert}
            className={styles.commandMap} insetRight={docked ? 392 : 0} layersOpenDefault={docked}
            overlay={docked ? <div className={styles.dock}>{conditions}{alertsPanel}</div> : undefined} />
          <RadarScrubber className={styles.scrubber} frame={frame} onChange={onFrame} />
          {!docked && <div className={styles.dockFlow}>{conditions}{alertsPanel}</div>}
        </div>

        <section className={cn('ui-stage', styles.forecast)} aria-labelledby="temperature-heading" data-ui="forecast">
          <header className="ui-stage-header">
            <div><h2 id="temperature-heading">{chart.hourly ? 'Next 48 hours' : 'Temperature by forecast period'}</h2><p>{chart.hourly ? 'NWS hourly forecast' : 'NWS period forecast'} · {reportNote} · no interpolation between missing readings</p></div>
            <ul className={styles.key} aria-label="Chart key"><li><i data-kind="temp" />Temperature</li><li><i data-kind="rain" />Precip. chance</li><li><i data-kind="wind" />Wind, mph (arrow downwind)</li></ul>
          </header>
          <ForecastChart points={chart.points} now={now} hourly={chart.hourly} highlight={chart.hourly ? highlight : null} label={chart.hourly ? 'Hourly forecast plot' : 'Temperature plot'} />
          <div className={styles.periods} data-ui="forecast-periods" role="group" aria-label="Forecast periods" tabIndex={-1}>
            {periods.map((period, index) => <button type="button" key={index} aria-pressed={index === selectedIndex} onClick={() => setSelectedPeriod(index)}><span>{period.name || 'Period'}</span><strong className="ui-num">{period.temperature == null ? '—' : `${period.temperature}°${period.temperature_unit || 'F'}`}</strong><small>{period.short_forecast || 'Not reported'}</small>{period.probability_of_precipitation ? <em className="ui-mono">{period.probability_of_precipitation}%</em> : null}</button>)}
          </div>
          {periods.length > 0 && (
            <div className={styles.selection} data-ui="forecast-selection" aria-live="polite">
              <div className={styles.selectionText}>
                <p className="ui-label">Selected period · forecast, not observed</p>
                <div className={styles.selectionHead}><h3>{selected?.name || 'No forecast periods'}</h3><strong className="ui-num">{formatTemp(selected?.temperature, selected?.temperature_unit)}</strong></div>
                <p className={styles.short}>{selected?.short_forecast || 'Forecast not reported'}</p>
                <p className={styles.narrative}>{selected?.detailed_forecast || 'A detailed forecast was not returned.'}</p>
              </div>
              <div className={styles.wind} data-ui="wind">
                <WindDial direction={selected?.wind_direction} />
                <dl className="ui-facts">
                  <div><dt>Wind</dt><dd>{selected?.wind_speed || '—'}</dd></div>
                  <div><dt>Direction</dt><dd>Wind from {selected?.wind_direction || 'unreported'}</dd></div>
                  <div><dt>Precipitation</dt><dd>{selected?.probability_of_precipitation == null ? 'Not reported' : `${selected.probability_of_precipitation}% probability`}</dd></div>
                  <div><dt>Period starts</dt><dd>{formatDate(selected?.start_time, 'MMM d · HH:mm')}</dd></div>
                </dl>
              </div>
            </div>
          )}
        </section>

        <details className="ui-disclosure">
          <summary>Forecast ledger · {periods.length} periods<ChevronDown className="ui-chevron" aria-hidden="true" /></summary>
          <Panel flush className={styles.ledgerPanel}>
            {periods.length ? (
              <div className="ui-table-wrap" tabIndex={0} role="region" aria-label="Forecast ledger">
                <table className="ui-table">
                  <thead><tr><th scope="col">Period</th><th scope="col">Condition</th><th scope="col" className="ui-num">Temp.</th><th scope="col">Wind</th></tr></thead>
                  <tbody>{periods.map((period) => <tr key={`${period.start_time}-${period.number}`}><th scope="row">{period.name || 'Forecast period'}<small>{period.start_time ? formatDate(period.start_time, 'EEE, MMM d · h:mm a') : 'Time not reported'}</small></th><td>{period.short_forecast || 'Forecast unavailable'}<small>{period.detailed_forecast || 'No detailed narrative returned.'}</small></td><td className="ui-num">{formatTemp(period.temperature, period.temperature_unit)}</td><td>{period.wind_speed || 'Not reported'}<small>{period.wind_direction || 'Direction unavailable'}</small></td></tr>)}</tbody>
                </table>
              </div>
            ) : <p className="ui-empty-inline">No forecast periods were returned. Refresh the report or use the linked public weather source.</p>}
          </Panel>
        </details>

        <Panel title="Source and limitations" description="Where this report comes from and how it may be used">
          <dl className="ui-facts ui-facts-rows">
            <div><dt>Forecast and alerts</dt><dd><a href={data.source.url} target="_blank" rel="noreferrer">{data.source.name}</a></dd></div>
            <div><dt>Radar</dt><dd><a href="https://mesonet.agron.iastate.edu/ogc/" target="_blank" rel="noreferrer">NOAA NEXRAD composite via Iowa Environmental Mesonet</a> · 5-minute frames, relative to the latest composite</dd></div>
            <div><dt>Source time</dt><dd>{formatClock(sourceTime)}</dd></div>
            <div><dt>Freshness</dt><dd>{statusLabel}</dd></div>
            <div><dt>Operational use</dt><dd>Situational planning only. Confirm severe weather through official warning and command channels.</dd></div>
          </dl>
        </Panel>
      </> : null}
    </div>
  )
}
