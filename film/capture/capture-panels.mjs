// Captures the real interface the film cuts to, and performs the one action the story turns on.
//   node film/capture/capture-panels.mjs
// Expects the dashboard at FILM_APP (default http://127.0.0.1:3010) and a throwaway seeded API with demo
// writes enabled at FILM_API (default http://127.0.0.1:8011), trusting film/capture/dev_issuer.py, whose
// token file is FILM_TOKEN. The dashboard's API calls (to FILM_APP_API, default FILM_API) are routed to
// FILM_API with that token, so the crew assignment lands in the throwaway database and nowhere else.
//
// Writes film/stage/ui/*.png (real screenshots at 2x), film/data/camera.json (the live map camera and
// where every station lands on screen, for the Blender match cut) and film/data/capture.json (panel
// rectangles and the recorded times the film's clock shows).
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const { chromium } = createRequire(resolve(root, 'dashboard/package.json'))('@playwright/test')
const app = process.env.FILM_APP || 'http://127.0.0.1:3010'
const api = process.env.FILM_API || 'http://127.0.0.1:8011'
const appApi = process.env.FILM_APP_API || api
const token = readFileSync(process.env.FILM_TOKEN || '', 'utf8').trim()
const out = resolve(root, 'film/stage/ui')
mkdirSync(out, { recursive: true })
const story = JSON.parse(readFileSync(resolve(root, 'film/data/story.json'), 'utf8'))
const match = JSON.parse(readFileSync(resolve(root, 'film/data/match.json'), 'utf8'))
const size = { width: 1600, height: 900 }
const get = async (path) => (await fetch(api + path)).json()

// Refuse to run twice against the same database: the "before" shots must really be before.
const gapUnit = (await get('/api/readiness/units')).find((unit) => unit.unit_id === story.gap.unit_id)
if (!gapUnit?.is_understaffed) throw new Error(`${story.gap.call_sign} is not understaffed in ${api}; restart the throwaway API for a fresh seed`)
// The crew member export_story.py chose: available, unassigned, and holding every credential the unit requires.
const recruit = story.gap.recruit

const fireStation = story.stations.find((station) => station.station_id === story.fire.station_id)
const gapStation = story.stations.find((station) => station.station_id === story.gap.station_id)
// The match frame looks at the gap: by the cut, attention has left the fire for the unit that needs crew.
const center = [gapStation.lon + match.offset[0], gapStation.lat + match.offset[1]]

const browser = await chromium.launch({ channel: 'chromium' })
const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2 })
await context.addInitScript(() => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync('nextjs-portal { display: none !important; } *, *::before, *::after { caret-color: transparent !important; }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
})
await context.route(`${appApi}/**`, async (route) => {
  const headers = { ...route.request().headers(), authorization: `Bearer ${token}` }
  const response = await route.fetch({ url: route.request().url().replace(appApi, api), headers })
  await route.fulfill({ response })
})
if (appApi !== api) {
  await context.routeWebSocket((url) => url.href.startsWith(appApi.replace('http', 'ws')), (socket) => {
    socket.connectToServer(socket.url().replace(appApi.replace('http', 'ws'), api.replace('http', 'ws')))
  })
}
const page = await context.newPage()
const capture = { recruit: { personnel_id: recruit.personnel_id, name: recruit.name, role: recruit.role }, rects: {}, clock: {} }

const idle = async () => { await page.waitForTimeout(250); await page.locator('[data-map-idle]').first().waitFor({ timeout: 30_000 }) }
const rect = async (locator) => { const box = await locator.boundingBox(); return box && { x: box.x, y: box.y, width: box.width, height: box.height } }
const shot = async (name, locator) => {
  const file = resolve(out, `${name}.png`)
  if (locator) { capture.rects[name] = await rect(locator); await locator.screenshot({ path: file, animations: 'disabled' }) }
  else await page.screenshot({ path: file, animations: 'disabled' })
  console.log('  captured', name)
}
// GeoMap keeps its MapLibre instance in a ref; find it through React's fiber tree rather than adding a hook to the app.
const holdMap = () => page.evaluate(() => {
  const host = document.querySelector('.maplibregl-map')
  for (const node of [host, ...host.querySelectorAll('*')].slice(0, 80)) {
    const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'))
    for (let fiber = key && node[key]; fiber; fiber = fiber.return) {
      for (let state = fiber.memoizedState; state; state = state.next) {
        const value = state.memoizedState
        if (value && value.current && typeof value.current.getCenter === 'function') { window.__filmMap = value.current; return true }
      }
    }
  }
  return false
})
const frameMap = async () => {
  await page.evaluate(([lng, lat, zoom, pitch, bearing]) => window.__filmMap.jumpTo({ center: [lng, lat], zoom, pitch, bearing, padding: { top: 0, bottom: 0, left: 0, right: 0 } }), [...center, match.zoom, match.pitch, match.bearing])
  await idle()
  await page.mouse.move(2, 2)
  await page.waitForTimeout(500)
}
const openMap = async () => {
  await page.goto(app + '/', { waitUntil: 'networkidle' })
  await idle()
  const toggle = page.locator('[data-map] [aria-controls="map-layer-panel"]').first()
  if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click()
  await page.getByRole('button', { name: '3D view' }).click()
  await idle()
  if (!(await holdMap())) throw new Error('could not reach the MapLibre instance')
  await frameMap()
}

console.log(`fix: ${story.gap.call_sign} at ${gapStation.name}; recruit ${recruit.name} (${recruit.role})`)

// 1. The match frame: the live county map at the camera Blender lands on, with the queue docked beside it.
await openMap()
const camera = await page.evaluate((stations) => {
  const map = window.__filmMap
  const canvas = map.getCanvas().getBoundingClientRect()
  const projected = Object.fromEntries(stations.map((s) => { const p = map.project([s.lon, s.lat]); return [s.station_id, [p.x + canvas.x, p.y + canvas.y]] }))
  return { center: [map.getCenter().lng, map.getCenter().lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), fov: map.transform?.fov ?? (map.getVerticalFieldOfView ? map.getVerticalFieldOfView() : null),
    canvas: { x: canvas.x, y: canvas.y, width: canvas.width, height: canvas.height }, projected, terrain: Boolean(map.getTerrain && map.getTerrain()) }
}, story.stations)
writeFileSync(resolve(root, 'film/data/camera.json'), JSON.stringify(camera, null, 1) + '\n')
await shot('match')
const alertRow = page.getByText(story.gap.message, { exact: false }).first()
if (await alertRow.isVisible().catch(() => false)) capture.rects.alert = await rect(alertRow)

// 2. The record: the understaffed unit, its crew, and the alert that names it.
await page.goto(`${app}/readiness?view=units&unit=${story.gap.unit_id}`, { waitUntil: 'networkidle' })
await page.locator('[data-ui="crew"]').waitFor()
await page.waitForTimeout(600)
await shot('units-before')
await shot('inspector-before', page.locator('aside.ui-inspector').first())
await shot('row-before', page.locator('[data-ui="unit-row"][aria-pressed="true"]').first())

// 3. The action, performed for real: assign the crew member through the app's own dialog.
await page.getByRole('button', { name: 'Assign crew' }).click()
const dialog = page.getByRole('dialog')
await dialog.waitFor()
const local = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const now = new Date()
await dialog.locator('select[name="personnel_id"]').selectOption(recruit.personnel_id)
await dialog.locator('input[name="shift_start"]').fill(local(now))
await dialog.locator('input[name="shift_end"]').fill(local(new Date(now.getTime() + 10 * 3600_000)))
await page.waitForTimeout(300)
await shot('dialog', dialog)
capture.clock.assigned_at = new Date().toISOString()
await dialog.getByRole('button', { name: 'Assign personnel' }).click()
await dialog.waitFor({ state: 'hidden', timeout: 15_000 })
await page.waitForTimeout(1500)
await shot('units-after')
await shot('inspector-after', page.locator('aside.ui-inspector').first())
await shot('row-after', page.locator('[data-ui="unit-row"][aria-pressed="true"]').first())

// 4. The history pane and the audit trail now carry the change.
await page.goto(`${app}/readiness?view=units&pane=history&unit=${story.gap.unit_id}`, { waitUntil: 'networkidle' })
await page.locator('[data-ui="unit-timeline"]').waitFor()
await page.waitForTimeout(800)
await shot('history-after', page.locator('[data-ui="unit-timeline"]').first())
await page.goto(`${app}/admin`, { waitUntil: 'networkidle' })
await page.getByRole('tab', { name: /Audit log/ }).click()
await page.waitForTimeout(900)
await shot('audit-after', page.locator('[role="tabpanel"]').first())
const audit = (await get('/api/audit-events?limit=20').catch(() => null)) || null
if (Array.isArray(audit)) capture.audit = audit.slice(0, 5)

// 5. Back to the map at the same camera: the gap station's condition after the fix.
await openMap()
await shot('match-after')

const readiness = (await get('/api/readiness/units')).find((unit) => unit.unit_id === story.gap.unit_id)
capture.after = { staff_present: readiness.staff_present, staff_required: readiness.staff_required, is_understaffed: readiness.is_understaffed, readiness_score: readiness.readiness_score }
const fire = (await get('/api/incidents?active_only=false')).find((incident) => incident.incident_id === story.fire.incident_id)
capture.clock.fire_opened = fire.created_at
capture.clock.captured_at = new Date().toISOString()
writeFileSync(resolve(root, 'film/data/capture.json'), JSON.stringify(capture, null, 1) + '\n')
console.log('after:', capture.after)
await browser.close()
