import React from 'react'
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion'
import { color, ease, font } from './timeline'
import capture from '../../data/capture.json'

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
export const tween = (frame: number, [f0, f1]: [number, number], [v0, v1]: [number, number], curve = ease.settle) =>
  interpolate(frame, [f0, f1], [v0, v1], { ...clamp, easing: curve })

/** One Blender plate per film frame. */
export const Plate: React.FC<{ opacity?: number }> = ({ opacity = 1 }) => {
  const frame = useCurrentFrame()
  return <Img src={staticFile(`plates/f${String(frame).padStart(4, '0')}.png`)} style={{ position: 'absolute', inset: 0, width: 1920, height: 1080, opacity }} />
}

/** A real capture from film/stage/ui. */
export const Ui: React.FC<{ name: string; style?: React.CSSProperties }> = ({ name, style }) => (
  <Img src={staticFile(`ui/${name}.png`)} style={{ position: 'absolute', display: 'block', ...style }} />
)

/** A line of copy: rises a few pixels as it arrives, holds, and leaves without fuss. */
export const Line: React.FC<{ from: number; to: number; text: string }> = ({ from, to, text }) => {
  const frame = useCurrentFrame()
  const shown = tween(frame, [from, from + 16], [0, 1]) * tween(frame, [to - 12, to], [1, 0], ease.drift)
  if (shown <= 0) return null
  return (
    <div style={{ position: 'absolute', left: 96, bottom: 132, maxWidth: 1100, fontFamily: font.sans, fontSize: 42, fontWeight: 420, lineHeight: 1.2, letterSpacing: '-0.012em', color: color.ink,
      opacity: shown, transform: `translateY(${(1 - tween(frame, [from, from + 22], [0, 1])) * 10}px)`, textShadow: '0 1px 24px rgba(4, 6, 9, 0.7)' }}>
      {text}
    </div>
  )
}

// The watch clock shows recorded times: when the fire was opened, then when the crew was assigned. Where the film
// skips time, the digits visibly roll forward instead of pretending the cut was continuous.
const zone = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
const fireOpened = Date.parse(capture.clock.fire_opened)
const assigned = Date.parse(capture.clock.assigned_at)
const segments: Array<[number, number]> = [
  [0, fireOpened - (180 / 30) * 1000],                  // Act I runs into the moment the fire was opened
  [330, assigned - ((520 - 330) / 30) * 1000],          // the cut to the live map: the present
]
export const clockAt = (frame: number) => {
  const [start, base] = [...segments].reverse().find(([from]) => frame >= from)!
  return base + ((frame - start) / 30) * 1000
}
export const WatchClock: React.FC = () => {
  const frame = useCurrentFrame()
  const jump = 330
  const rolling = frame >= jump - 4 && frame < jump + 8
  const before = zone.format(clockAt(jump - 1))
  const now = zone.format(clockAt(frame))
  const fade = tween(frame, [8, 30], [0, 1]) * tween(frame, [736, 748], [1, 0], ease.drift)
  const style: React.CSSProperties = { position: 'absolute', left: 96, bottom: 72, fontFamily: font.mono, fontSize: 22, letterSpacing: '0.06em', color: color.ink2, opacity: fade, fontVariantNumeric: 'tabular-nums' }
  if (!rolling) return <div style={style}>{now}<span style={{ color: color.quiet, marginLeft: 16 }}>EST</span></div>
  const t = tween(frame, [jump - 4, jump + 8], [0, 1], ease.snap)
  return (
    <div style={{ ...style, height: 28, overflow: 'hidden' }}>
      <div style={{ transform: `translateY(${-t * 28}px)` }}>
        <div style={{ height: 28 }}>{before}<span style={{ color: color.quiet, marginLeft: 16 }}>EST</span></div>
        <div style={{ height: 28 }}>{zone.format(clockAt(jump))}<span style={{ color: color.quiet, marginLeft: 16 }}>EST</span></div>
      </div>
    </div>
  )
}

/** The cobalt thread: one continuous line that the eye follows across cuts. */
export const Thread: React.FC<{ d: string; from: number; length: number; draw?: number; fadeAt?: number; width?: number }> = ({ d, from, length, draw = 24, fadeAt, width = 2.5 }) => {
  const frame = useCurrentFrame()
  const drawn = tween(frame, [from, from + draw], [0, 1], ease.pen)
  const opacity = fadeAt ? tween(frame, [fadeAt, fadeAt + 10], [1, 0], ease.drift) : 1
  if (drawn <= 0 || opacity <= 0) return null
  return (
    <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
      <path d={d} fill="none" stroke={color.cobalt} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={length} strokeDashoffset={length * (1 - drawn)} opacity={opacity}
        style={{ filter: 'drop-shadow(0 0 6px rgba(111, 151, 255, 0.45))' }} />
    </svg>
  )
}

export const Black: React.FC<{ opacity: number }> = ({ opacity }) => <AbsoluteFill style={{ background: '#000', opacity }} />
