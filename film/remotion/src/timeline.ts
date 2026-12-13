// The film's beat sheet: every cut, move, line of copy and its timing lives here, in frames at 30 fps.
// The Blender plates (film/blender/build_scene.py) keep the same frame numbers for Acts I–II and the coda.
import { Easing } from 'remotion'

export const FPS = 30
export const DURATION = 750 // 25 s

// Motion language: one curve per kind of attention.
export const ease = {
  snap: Easing.bezier(0.2, 0, 0, 1),      // something matters
  settle: Easing.bezier(0.3, 0, 0.1, 1),  // a move lands, then holds
  drift: Easing.bezier(0.45, 0, 0.55, 1), // attention wandering
  pen: Easing.bezier(0.25, 0.1, 0.25, 1), // lines drawing
}

export const beats = {
  // Act I · Quiet (Blender)
  quiet: { from: 0, to: 180 },
  // Act II · The pull (Blender), then the match cut onto the live map
  fire: 180,
  matchCut: { from: 322, to: 345 },  // plate → real map inside the canvas, then the chrome
  ring: { from: 352, to: 380 },      // the thread finds the station that needs crew
  push: { from: 372, to: 402 },      // attention closes in
  // Act III · The fix (real panels on a 2.5D stage)
  stage: { from: 396, to: 630 },
  inspectorIn: 400,
  rosterFocus: { from: 420, to: 462 },
  dialog: { from: 466, to: 528 },
  filled: 520,
  fan: { from: 548, to: 606 },
  after: { from: 600, to: 636 },
  // Coda (Blender)
  coda: { from: 630, to: 750 },
  mark: { from: 662, to: 728 },
  black: { from: 734, to: 750 },
}

// Four sentences, in the product's voice. Nothing here that the data does not support.
export const lines = [
  { from: 100, to: 172, text: 'Thirty-nine stations on one watch.' },
  { from: 204, to: 258, text: 'The fire gets the trucks.' },
  { from: 266, to: 326, text: 'Somebody still has to watch the rest of the county.' },
  { from: 574, to: 606, text: 'Filled, and on the record.' },
]

export const color = {
  stage: '#0e1115', stage2: '#161a20', rule: '#29303a', ink: '#e7ebf0', ink2: '#a3adba', quiet: '#5c6674',
  cobalt: '#6f97ff', ok: '#3fcf8e', warn: '#f2a93b', bad: '#f2605f',
}
export const font = {
  sans: "'IBM Plex Sans Variable', 'IBM Plex Sans', system-ui, sans-serif",
  mono: "'IBM Plex Mono', ui-monospace, monospace",
}
// Captures are 1600×900 CSS pixels at 2×; the film frame is the same viewport at 1.2×.
export const CSS_TO_FILM = 1.2
export const CAPTURE_TO_FILM = 0.6
