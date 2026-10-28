'use client'

import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { frameLabel, LATEST_FRAME, RADAR_OFFSETS } from '@/lib/map/radar'
import { cn } from '@/lib/utils'
import styles from './scrubber.module.css'
import weather from './weather.module.css'

const STEP_MS = 650
const HOLD_MS = 1600

/**
 * The radar loop: one cell per 5-minute composite with the glowing playhead on the frame the map shows.
 * Plays through once on arrival and stops on the latest frame; the play button loops it. Arrow keys step, Home and End jump.
 */
export default function RadarScrubber({ frame, onChange, className }: { frame: number; onChange: (frame: number) => void; className?: string }) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState<'once' | 'loop' | false>(false)
  const frameRef = useRef(frame)
  useEffect(() => { frameRef.current = frame }, [frame])

  // Play through once on arrival, unless the viewer prefers reduced motion.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    onChange(0)
    setPlaying('once')
    // Runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!playing) return
    const current = frameRef.current
    if (current >= LATEST_FRAME && playing === 'once') { setPlaying(false); return }
    const timer = window.setTimeout(() => onChange(current >= LATEST_FRAME ? 0 : current + 1), current >= LATEST_FRAME ? HOLD_MS : STEP_MS)
    return () => window.clearTimeout(timer)
  }, [playing, frame, onChange])

  const pick = (index: number) => { setPlaying(false); onChange(Math.min(LATEST_FRAME, Math.max(0, index))) }
  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointermove' && !event.buttons) return
    const box = trackRef.current!.getBoundingClientRect()
    pick(Math.round(((event.clientX - box.left) / box.width) * LATEST_FRAME))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = { ArrowLeft: frame - 1, ArrowDown: frame - 1, ArrowRight: frame + 1, ArrowUp: frame + 1, Home: 0, End: LATEST_FRAME }[event.key]
    if (next === undefined) return
    event.preventDefault()
    pick(next)
  }
  const pct = (index: number) => (index / LATEST_FRAME) * 100

  return (
    <section className={cn('ui-stage', styles.scrubber, className)} aria-labelledby="radar-loop-heading" data-ui="radar-scrubber">
      <header className={styles.head}>
        <h2 id="radar-loop-heading" className="ui-label">Radar loop · 5-minute composites</h2>
        <span className={styles.spacer} />
        <span className={weather.frameChip} data-latest={frame === LATEST_FRAME || undefined} data-ui="radar-frame">{frameLabel(RADAR_OFFSETS[frame])}</span>
        <button type="button" className={cn('ui-stage-button', weather.play)} aria-pressed={playing === 'loop'} onClick={() => setPlaying(playing ? false : 'loop')}>
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{playing ? 'Pause' : 'Play loop'}
        </button>
      </header>
      <div
        ref={trackRef} className={cn(styles.track, weather.radarTrack)} tabIndex={0} role="slider" data-ui="radar-track"
        aria-label="Radar frame" aria-valuemin={0} aria-valuemax={LATEST_FRAME} aria-valuenow={frame} aria-valuetext={frameLabel(RADAR_OFFSETS[frame])}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); onPointer(event) }} onPointerMove={onPointer} onKeyDown={onKeyDown}
      >
        <div className={weather.frames} aria-hidden="true">
          {RADAR_OFFSETS.map((offset, index) => <span key={offset} data-state={index === frame ? 'current' : index < frame ? 'past' : undefined} />)}
        </div>
        <div className={styles.playhead} style={{ left: `${pct(frame)}%` }} data-flip={frame < 3 || undefined} aria-hidden="true"><b>{frame === LATEST_FRAME ? 'Now' : frameLabel(RADAR_OFFSETS[frame])}</b></div>
        <div className={styles.axis} aria-hidden="true">
          {RADAR_OFFSETS.map((offset, index) => index % 2 === 0 && <span key={offset} style={{ left: `${pct(index)}%` }} data-edge={index === 0 ? 'start' : index === LATEST_FRAME ? 'end' : undefined}>{offset ? `−${offset}m` : 'Latest'}</span>)}
        </div>
      </div>
    </section>
  )
}
