import { expect, test } from '@playwright/test'

test('a county watch retains Fair Oaks attendance in both views', async ({ page }) => {
  await page.goto('/shifts')
  await expect(page.locator('[data-ui="duty-row"]').first()).toBeVisible()
  await page.getByLabel('Station scope').selectOption('fs-21')
  await expect(page.locator('[data-ui="duty-row"]')).toHaveCount(2)
  await expect(page.getByLabel('Coverage summary')).toContainText('5 clocked in · 6 required')
  await page.goto('/analytics?view=coverage')
  await expect(page.getByText('5 clocked in against 6 required.', { exact: false })).toBeVisible()
})

test('station trend retains the selected station across reload', async ({ page }) => {
  await page.goto('/analytics')
  await page.locator('[data-ui="station-comparison"]').first().click()
  const link = page.getByRole('link', { name: 'Station trend' })
  const scope = new URL((await link.getAttribute('href'))!, page.url()).searchParams.get('scope')
  expect(scope).toMatch(/^fs-/)
  await link.click()
  await expect(page.getByLabel('Station scope')).toHaveValue(scope!)
  await page.reload()
  await expect(page.getByLabel('Station scope')).toHaveValue(scope!)
  await expect(page.getByRole('tab', { name: 'Readiness', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('selecting a different alert filter clears hidden actions', async ({ page }) => {
  await page.goto('/readiness?view=alerts')
  await page.locator('[data-ui="alert-queue"] th button').first().click()
  await expect(page).toHaveURL(/alert=/)
  await page.getByRole('button', { name: 'Resolved', exact: true }).click()
  await expect(page).not.toHaveURL(/alert=/)
  await expect(page.getByRole('button', { name: 'Acknowledge', exact: true })).toHaveCount(0)
})

test('invalid links cannot substitute another record', async ({ page }) => {
  for (const [url, type, selector] of [
    ['/personnel?person=bad', 'person', '#person-heading'],
    ['/readiness?view=units&unit=bad', 'unit', '#unit-record-heading'],
    ['/readiness?view=alerts&alert=bad', 'alert', '[aria-label="Alert record"] .ui-inspector-actions'],
    ['/readiness?view=incidents&incident=bad', 'incident', '[data-ui="incident-location"]'],
  ]) {
    await page.goto(url)
    await expect(page.getByText(new RegExp('Requested ' + type + ' unavailable'))).toBeVisible()
    await expect(page.locator(selector)).toHaveCount(0)
  }
})

test('empty analysis disables export and explains why', async ({ page }) => {
  await page.route('**/api/analytics/certification-risk*', route => route.fulfill({ json: [] }))
  await page.goto('/analytics?view=credentials')
  await expect(page.getByText('No rows to export in this view.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export current view' })).toBeDisabled()
})

test('station drawer closes without reopening on reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?layer=stations&station=fs-21')
  const drawer = page.getByRole('dialog', { name: 'Station details' })
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/station=/)
  await page.reload()
  await expect(page.locator('[aria-label="Station directory"] tbody tr')).toHaveCount(39)
  await expect(drawer).toHaveCount(0)
})

test('SVG fallback preserves the desktop attention queue and inspector', async ({ page }) => {
  await page.setViewportSize({ width: 1536, height: 1024 })
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
      return kind.includes('webgl') ? null : Reflect.apply(original, this, [kind, options])
    } as typeof original
  })
  await page.goto('/')
  const station = page.locator('svg [data-map-station="fs-21"]')
  await expect(station).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible()
  await station.press('Enter')
  await expect(page.getByRole('complementary', { name: 'Station details' })).toContainText('Fair Oaks')
})

test('the roster drawer returns focus and pagination selects a visible person', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/personnel')
  const trigger = page.locator('[data-ui="person-row"] th button').nth(1)
  await trigger.focus()
  await trigger.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Personnel profile' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page).not.toHaveURL(/person=/)
  await expect(page.locator('[data-ui="person-row"][aria-selected="true"]')).toHaveCount(1)
})

test('a pending snapshot cannot label stations offline', async ({ page }) => {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/operations/snapshot', async route => {
    await wait
    await route.continue()
  })
  try {
    await page.goto('/?layer=stations', { waitUntil: 'domcontentloaded' })
    await expect(page.getByLabel('Loading Stations', { exact: true })).toBeVisible()
    await expect(page.getByText('No active resources', { exact: true })).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.locator('[aria-label="Station directory"] tbody tr')).toHaveCount(39)
})

test('reconnecting keeps the roster search and restores live updates', async ({ page }) => {
  let disconnect!: () => Promise<void>
  let resume!: () => void
  const hold = new Promise<void>(resolve => { resume = resolve })
  let connections = 0
  await page.routeWebSocket('**/ws/operations?*', async socket => {
    if (++connections === 1) {
      disconnect = () => socket.close({ code: 1000 })
    } else {
      await hold
    }
    socket.connectToServer()
  })
  await page.goto('/personnel')
  const live = page.getByText('Operations connected')
  await expect(live).toBeVisible({ timeout: 15_000 })
  const search = page.getByPlaceholder('Search name, role, or rank')
  await search.fill('Adams')
  try {
    await disconnect()
    await expect(page.getByText(/Live updates interrupted/)).toBeVisible()
    await expect(page.locator('[data-ui="person-row"]').first()).toBeVisible()
  } finally {
    resume()
  }
  await expect(live).toBeVisible({ timeout: 15_000 })
  await expect(search).toHaveValue('Adams')
  await expect(search).toBeFocused()
})
