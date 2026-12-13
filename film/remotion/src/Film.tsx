import React from 'react'
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion'
import camera from '../../data/camera.json'
import capture from '../../data/capture.json'
import story from '../../data/story.json'
import { Black, Line, Plate, Thread, tween, Ui, WatchClock } from './parts'
import { beats as B, CAPTURE_TO_FILM as K, CSS_TO_FILM, color, ease, font, lines } from './timeline'

// Where things are, in film pixels: the live map canvas, and the station that needs crew on it.
const canvas = { x: camera.canvas.x * CSS_TO_FILM, y: camera.canvas.y * CSS_TO_FILM, w: camera.canvas.width * CSS_TO_FILM, h: camera.canvas.height * CSS_TO_FILM }
const gapPoint = (camera.projected as Record<string, number[]>)[story.gap.station_id].map((v) => v * CSS_TO_FILM)
const RING = { rx: 50, ry: 50 * Math.cos((camera.pitch * Math.PI) / 180) }
const ellipse = (cx: number, cy: number, rx: number, ry: number) => `M ${cx - rx} ${cy} a ${rx} ${ry} 0 1 0 ${rx * 2} 0 a ${rx} ${ry} 0 1 0 ${-rx * 2} 0`
const ringLength = Math.PI * (3 * (RING.rx + RING.ry) - Math.sqrt((3 * RING.rx + RING.ry) * (RING.rx + 3 * RING.ry)))

// Panel sizes on the Act III stage (captures are 2×; K maps a capture pixel to a film pixel at 1:1).
const INSPECTOR = { w: 800 * K, h: 1610 * K }
const DIALOG = { w: 1120 * K, h: 632 * K }
const HISTORY = { w: 1768 * K, crop: 1290 * K }
const ROW = { w: 1764 * K, h: 90 * K }

export const Film: React.FC = () => {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: color.stage, fontFamily: font.sans }}>
      {frame < B.matchCut.to + 1 && <Plate />}
      {frame >= B.matchCut.from && frame < B.stage.from + 8 && <MatchFrame />}
      {frame >= B.stage.from && frame < B.after.to && <Stage />}
      {frame >= B.after.from && frame < B.coda.from + 24 && <After />}
      {frame >= B.coda.from && <Coda />}
      {lines.map((line) => <Line key={line.text} {...line} />)}
      <WatchClock />
      <Black opacity={tween(frame, [0, 14], [1, 0], ease.drift) + tween(frame, [B.black.from, B.black.to], [0, 1], ease.drift)} />
    </AbsoluteFill>
  )
}

/** The match cut: the plate becomes the real map inside the canvas, then the product appears around it. */
const MatchFrame: React.FC = () => {
  const frame = useCurrentFrame()
  const inside = tween(frame, [B.matchCut.from, B.matchCut.from + 10], [0, 1], ease.drift)
  const chrome = tween(frame, [B.matchCut.from + 8, B.matchCut.to + 10], [0, 1], ease.settle)
  // Attention closes in on the station that needs crew, then hands over to the record itself.
  const push = tween(frame, [B.push.from, B.push.to], [1, 2.6], ease.snap)
  const leave = tween(frame, [B.push.to - 10, B.push.to + 4], [1, 0], ease.drift)
  const [px, py] = gapPoint
  return (
    <AbsoluteFill style={{ opacity: leave, transformOrigin: `${px}px ${py}px`, transform: `scale(${push})` }}>
      <AbsoluteFill style={{ opacity: chrome }}><Ui name="match" style={{ left: 0, top: 0, width: 1920, height: 1080 }} /></AbsoluteFill>
      <div style={{ position: 'absolute', left: canvas.x, top: canvas.y, width: canvas.w, height: canvas.h, overflow: 'hidden', opacity: inside * (1 - chrome) }}>
        <Ui name="match" style={{ left: -canvas.x, top: -canvas.y, width: 1920, height: 1080 }} />
      </div>
      <Thread d={ellipse(px, py - 6, RING.rx, RING.ry)} from={B.ring.from} length={ringLength} draw={20} />
      <Thread d={`M ${px + RING.rx} ${py - 6} L ${px + 150} ${py - 70}`} from={B.ring.from + 14} length={160} draw={10} width={1.5} fadeAt={B.push.from + 2} />
      <Label x={px + 160} y={py - 84} from={B.ring.from + 20} until={B.push.from + 2} text={`${story.gap.call_sign} · ${story.gap.staff_present} / ${story.gap.staff_required} crew`} />
    </AbsoluteFill>
  )
}

const Label: React.FC<{ x: number; y: number; from: number; text: string; until?: number }> = ({ x, y, from, text, until = 100000 }) => {
  const frame = useCurrentFrame()
  const shown = tween(frame, [from, from + 10], [0, 1]) * tween(frame, [until, until + 8], [1, 0], ease.drift)
  return <div style={{ position: 'absolute', left: x, top: y, fontFamily: font.mono, fontSize: 19, letterSpacing: '0.04em', color: color.cobalt, opacity: shown, whiteSpace: 'nowrap', textShadow: '0 1px 10px rgba(4,6,9,0.9)' }}>{text}</div>
}

/**
 * Act III. The real record on a 2.5D stage: the inspector with its short roster, the assignment dialog,
 * the filled roster, then the same change fanned out across the history pane and the register row.
 */
const Stage: React.FC = () => {
  const frame = useCurrentFrame()
  const enter = tween(frame, [B.stage.from, B.stage.from + 20], [0, 1])
  // Camera: focus point and scale, keyed by beat.
  const keys: Array<[number, number, number, number]> = [
    [B.stage.from, 760, 540, 1.0],
    [B.rosterFocus.from, 760, 540, 1.0],
    [B.rosterFocus.to, 600, 620, 1.55],
    [B.dialog.from + 8, 1010, 560, 1.0],
    [B.filled + 10, 1010, 560, 1.0],
    [B.filled + 26, 600, 640, 1.5],
    [B.fan.from, 600, 640, 1.5],
    [B.fan.to, 960, 640, 0.86],
    [B.after.to, 960, 640, 0.8],
  ]
  let [fx, fy, s] = [keys[0][1], keys[0][2], keys[0][3]]
  for (let i = 0; i < keys.length - 1; i++) {
    const [f0, x0, y0, s0] = keys[i], [f1, x1, y1, s1] = keys[i + 1]
    if (frame >= f0) {
      const curve = i === 1 || i === 4 ? ease.snap : ease.settle
      fx = tween(frame, [f0, f1], [x0, x1], curve); fy = tween(frame, [f0, f1], [y0, y1], curve); s = tween(frame, [f0, f1], [s0, s1], curve)
    }
  }
  const fan = tween(frame, [B.fan.from, B.fan.to], [0, 1], ease.settle)
  const filled = tween(frame, [B.filled, B.filled + 14], [0, 1], ease.drift)
  const dialogIn = tween(frame, [B.dialog.from, B.dialog.from + 16], [0, 1], ease.snap)
  const dialogOut = tween(frame, [B.dialog.to - 8, B.dialog.to + 6], [0, 1], ease.drift)
  const exit = tween(frame, [B.after.from, B.after.from + 18], [1, 0], ease.drift)
  const inspector = { x: 360 - fan * 160, y: 57 }
  const history = { x: 860, y: 190 }
  // Rows inside the captures, in film pixels from each panel's top-left (read off the 2× captures).
  const vacant = { x: inspector.x + 30, y: inspector.y + 1052 * K }
  const recruitRow = { x: inspector.x + 30, y: inspector.y + 960 * K }
  const dialog = { x: 1000, y: 300 }
  const assignButton = { x: dialog.x + 820 * K, y: dialog.y + 570 * K } // left edge of 'Assign personnel'
  return (
    <AbsoluteFill style={{ opacity: enter * exit, background: color.stage }}>
      <AbsoluteFill style={{ transformOrigin: '0 0', transform: `translate(${960 - fx * s}px, ${540 - fy * s}px) scale(${s})`, perspective: 1800 }}>
        {/* The record: before, then filled. */}
        <div style={{ position: 'absolute', left: inspector.x, top: inspector.y, width: INSPECTOR.w, height: INSPECTOR.h, transform: `rotateY(${fan * 14}deg)`, transformOrigin: '100% 50%', boxShadow: '0 30px 80px rgba(0,0,0,0.5)', opacity: tween(frame, [B.inspectorIn, B.inspectorIn + 18], [0, 1]) }}>
          <Ui name="inspector-before" style={{ left: 0, top: 0, width: INSPECTOR.w, height: INSPECTOR.h, opacity: 1 - filled }} />
          <Ui name="inspector-after" style={{ left: 0, top: 0, width: INSPECTOR.w, height: INSPECTOR.h, opacity: filled }} />
        </div>
        {/* The same change, in the deployment history the app rebuilds from recorded events. */}
        <div style={{ position: 'absolute', left: history.x, top: history.y, width: HISTORY.w, height: HISTORY.crop, overflow: 'hidden', opacity: fan, transform: `translateX(${(1 - fan) * 120}px) rotateY(${-10 * fan}deg) translateZ(${-60 * fan}px)`, transformOrigin: '0 50%', boxShadow: '0 30px 80px rgba(0,0,0,0.5)' }}>
          <Ui name="history-after" style={{ left: 0, top: 0, width: HISTORY.w }} />
        </div>
        <div style={{ position: 'absolute', left: 700, top: 70, width: ROW.w, height: ROW.h, opacity: fan, transform: `translateY(${(fan - 1) * 60}px) translateZ(${70 * fan}px)`, boxShadow: '0 16px 40px rgba(0,0,0,0.6)' }}>
          <Ui name="row-after" style={{ left: 0, top: 0, width: ROW.w, height: ROW.h }} />
        </div>
        {/* The assignment, made through the app's own dialog. */}
        <div style={{ position: 'absolute', left: dialog.x, top: dialog.y, width: DIALOG.w, height: DIALOG.h, opacity: dialogIn * (1 - dialogOut), transform: `translateY(${(1 - dialogIn) * 40 + dialogOut * 30}px) scale(${1 - dialogOut * 0.04})`, boxShadow: '0 40px 120px rgba(0,0,0,0.65)' }}>
          <Ui name="dialog" style={{ left: 0, top: 0, width: DIALOG.w, height: DIALOG.h }} />
        </div>
        <Thread d={`M ${vacant.x} ${vacant.y + 22} L ${inspector.x + INSPECTOR.w - 30} ${vacant.y + 22}`} from={B.rosterFocus.from + 18} length={460} draw={18} fadeAt={B.dialog.from + 2} />
        <Thread d={`M ${inspector.x + INSPECTOR.w - 30} ${vacant.y + 22} C ${inspector.x + INSPECTOR.w + 140} ${vacant.y + 22}, ${assignButton.x - 160} ${assignButton.y}, ${assignButton.x - 6} ${assignButton.y}`} from={B.dialog.from + 10} length={700} draw={22} fadeAt={B.filled - 4} />
        <Thread d={`M ${recruitRow.x} ${recruitRow.y + 70} L ${inspector.x + INSPECTOR.w - 30} ${recruitRow.y + 70}`} from={B.filled + 14} length={460} draw={16} fadeAt={B.fan.from + 4} />
        <Thread d={`M ${inspector.x + INSPECTOR.w - 20} ${inspector.y + 200} C ${history.x - 60} ${inspector.y + 200}, ${history.x - 80} ${history.y + 50}, ${history.x + 6} ${history.y + 56}`} from={B.fan.from + 26} length={500} draw={20} />
      </AbsoluteFill>
    </AbsoluteFill>
  )
}

/** Back on the map at the same camera: the station's condition after the fix. */
const After: React.FC = () => {
  const frame = useCurrentFrame()
  const shown = tween(frame, [B.after.from, B.after.from + 16], [0, 1], ease.drift) * tween(frame, [B.coda.from, B.coda.from + 22], [1, 0], ease.drift)
  const pull = tween(frame, [B.after.from, B.after.to], [1.12, 1], ease.settle)
  const [px, py] = gapPoint
  return (
    <AbsoluteFill style={{ opacity: shown, transformOrigin: `${px}px ${py}px`, transform: `scale(${pull})` }}>
      <Ui name="match-after" style={{ left: 0, top: 0, width: 1920, height: 1080 }} />
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
        <path d={ellipse(px, py - 6, RING.rx, RING.ry)} fill="none" stroke={color.ok} strokeWidth={2.5} opacity={tween(frame, [B.after.from + 6, B.after.from + 16], [0, 0.9]) * tween(frame, [B.after.to - 8, B.after.to + 4], [1, 0])} />
      </svg>
      <Label x={px + 160} y={py - 84} from={B.after.from + 8} text={`${story.gap.call_sign} · ${capture.after.staff_present} / ${capture.after.staff_required} crew`} />
    </AbsoluteFill>
  )
}

/** Coda: the county again, the watch carries on, and the mark. */
const Coda: React.FC = () => {
  const frame = useCurrentFrame()
  const dim = tween(frame, [B.mark.from - 10, B.mark.from + 20], [0, 0.8], ease.drift)
  const mark = tween(frame, [B.mark.from, B.mark.from + 22], [0, 1]) * tween(frame, [B.mark.to, B.mark.to + 14], [1, 0], ease.drift)
  return (
    <AbsoluteFill>
      <Plate />
      <AbsoluteFill style={{ background: color.stage, opacity: dim }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: mark, transform: `translateY(${(1 - mark) * 8}px)` }}>
        <Img src={staticFile('brand/aegis-mark-on-dark.png')} style={{ height: 84, marginBottom: 28 }} />
        <div style={{ fontSize: 52, fontWeight: 500, letterSpacing: '-0.015em', color: color.ink }}>Aegis Command</div>
        <div style={{ marginTop: 18, fontFamily: font.mono, fontSize: 18, letterSpacing: '0.06em', color: color.ink2 }}>
          READINESS COORDINATION · FASTAPI · POSTGRESQL · KAFKA · REDIS · NEXT.JS
        </div>
        <div style={{ marginTop: 10, fontFamily: font.mono, fontSize: 15, letterSpacing: '0.06em', color: color.quiet }}>SYNTHETIC DATA · NOT FOR DISPATCH</div>
      </AbsoluteFill>
    </AbsoluteFill>
  )
}
