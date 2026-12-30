import { test, expect, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { extname } from 'node:path'
import { execFileSync } from 'node:child_process'

const requests: string[] = []
const types: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
  '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml',
}
const server = createServer((req, res) => {
  const path = req.url!
  requests.push(req.method + ' ' + path)
  const file = path.split('?')[0].replace(/^\/(?:maps\/city\/)?/, '') || 'index.html'
  if (req.method === 'GET' && /^(?:(?:assets|fixture)\/)?[\w-]+\.[\w]+$/.test(file)) {
    try {
      const bytes = readFileSync('dist-demo/' + file)
      res.setHeader('Content-Type', types[extname(file)])
      res.end(bytes)
      return
    } catch { /* Treat missing paths as real static 404s. */ }
  }
  res.writeHead(404).end()
})
let origin: string
test.beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('No local port')
  origin = 'http://127.0.0.1:' + addr.port
})
test.afterAll(() => { server.close() })

for (const width of [1440, 390]) {
  test('first-time tour reaches the actual predicate and impact chain at ' + width + 'px', async ({ browser }) => {
    test.setTimeout(120000)
    const record = !!process.env.CODECITY_RECORD && width === 1440
    const viewport = { width, height: width === 1440 ? 900 : 844 }
    const page = await browser.newPage({ viewport, reducedMotion: record ? 'no-preference' : 'reduce',
      recordVideo: record ? { dir: 'test-results/tour', size: viewport } : undefined })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const pause = () => record ? page.waitForTimeout(2000) : Promise.resolve()
    const start = Date.now()
    try {
      await page.goto(origin + '/maps/city/')
      await expect(page.locator('[data-building]')).toHaveCount(4)
      await pause()
      await page.getByRole('button', { name: 'Take a 2-minute tour' }).click()
      const tour = page.getByLabel('StoreApi walkthrough')
      for (let i = 1; i <= 4; i++) {
        await expect(tour).toContainText(i + ' / 5')
        await expect(page.locator('[data-building]')).toHaveCount(i)
        await expect(page.getByTestId('city')).toBeVisible()
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        if (i === 3 && process.env.CODECITY_TOUR_SHOTS)
          await page.screenshot({ path: '../docs/tour-' + width + '.png' })
        await pause()
        await tour.getByText(i === 4 ? 'Review the change' : 'Next call').click()
      }
      await expect(tour).toContainText('5 / 5')
      await expect(page.getByLabel('Impact explanation')).toContainText('/api/orders/{id}')
      await pause()
      await tour.getByText('Inspect SQL change').click()
      await expect(page.getByLabel('Source comparison').locator('.edited')).toContainText('AND quantity > 0')
      console.log('Tour to diff at ' + width + 'px took ' + (Date.now() - start) + 'ms with automated input')
      await pause()
      await page.getByLabel('Close diff').click()
      await pause()
      await page.getByLabel('Exit review').click()
      await expect(page.getByText('Take a 2-minute tour')).toHaveCount(0)
      await page.getByLabel('City guide').click()
      await page.getByText('Start StoreApi tour').click()
      await tour.getByLabel('End tour').click()
      expect(errors).toEqual([])
    } finally {
      await page.close()
      if (record) await page.video()!.saveAs('../docs/storeapi-tour.webm')
    }
  })
}

test('only the approved StoreApi source and the three known snapshots are published', () => {
  expect(readdirSync('dist-demo').sort()).toEqual(['analysis.json', 'assets', 'fixture', 'index.html', 'licenses.txt', 'mark.svg'])
  expect(readFileSync('dist-demo/licenses.txt', 'utf8')).toContain('Poimandres')
  expect(readdirSync('dist-demo/fixture').sort()).toEqual([
    '370a94c87dd9161180b61630973ce08cd23e1a4a.json',
    '62b395e0e8900886932aa4c40da7858fc725c2b3.json',
    'c2937fc540baec93a5d3d1427fc2382ffdca700e.json', 'history.json',
  ])
  const sample = JSON.parse(readFileSync('dist-demo/analysis.json', 'utf8'))
  expect(sample.repository).toBeNull()
  expect(sample.classes).toHaveLength(17)
  for (const [file, text] of Object.entries(sample.sources)) {
    const clean = execFileSync('git', ['cat-file', 'blob', 'HEAD:samples/StoreApi/' + file], { encoding: 'utf8' })
    expect(String(text).replaceAll('\r\n', '\n')).toBe(clean.replaceAll('\r\n', '\n'))
  }
})

async function checkOrder(page: Page) {
  const dashboard = page.getByLabel('Review dashboard')
  await expect(dashboard.locator('.endpoint')).toHaveCount(1)
  await expect(dashboard.locator('.endpoint')).toContainText('GET/api/orders/{id}')
  await expect(page.locator('.review [data-building="OrderRepository"]')).toBeVisible()
  await expect(page.locator('.impact .step')).toHaveText([
    '1OrdersControllerGetById()', '2OrderServiceGetById()', '3OrderRepositoryFindById()',
  ])
  await expect(page.locator('.impact .witness')).toHaveText(['verified', 'inferred'])
}

for (const path of ['/', '/maps/city/']) {
  test('static StoreApi oldest-to-middle selection survives a new browser at ' + path, async ({ page, browser }) => {
    test.setTimeout(100000)
    requests.length = 0
    await page.goto(origin + path + '?ignored=local-private-value')
    await expect(page.getByText('Static demo')).toBeVisible()
    await expect(page.getByLabel('Import repository')).toHaveCount(0)
    await page.getByLabel('Git Time Machine').click()
    await page.locator('.commit-row').nth(1).getByText('After').click()
    await page.getByText('Compare revisions').click()
    await checkOrder(page)
    await page.getByText(/Changed methods/).click()
    await page.getByLabel('Inspect method OrderRepository.FindById').click()
    await expect(page.getByLabel('Source comparison').locator('.cited')).toContainText('FindById')
    const edit = page.getByLabel('Source comparison').locator('.edited')
    await expect(edit).toHaveCount(1)
    await expect(edit.locator('div').first()).not.toContainText('AND quantity > 0')
    await expect(edit.locator('div').last()).toContainText('AND quantity > 0')
    if (process.env.CODECITY_SCREENSHOT && path !== '/') await page.screenshot({ path: '../docs/order-predicate.png' })
    await page.getByLabel('Close diff').click()
    await page.getByLabel('Show buildings').selectOption('related')
    await page.locator('.views').getByText('after').click()
    await page.getByLabel('Share Review').click()
    const url = await page.getByLabel('Review link').inputValue()
    expect(url).toContain(origin + path + '#review=1&repo=store')
    expect(url).toContain('from=62b395e')
    expect(url).toContain('to=c2937fc')
    expect(url).toContain('building=')
    expect(url).toContain('endpoint=')
    expect(url).not.toMatch(/private|\.cs|SQL|orders|token/i)
    if (process.env.CODECITY_SCREENSHOT && path !== '/') await page.screenshot({ path: '../docs/share-review.png' })
    const fresh = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    try {
      await fresh.goto(url)
      await checkOrder(fresh)
      await expect(fresh.locator('.views [aria-pressed=true]')).toHaveText('after')
      await expect(fresh.getByLabel('Show buildings')).toHaveValue('related')
      await expect(fresh.locator('.review-group').first().locator('[aria-pressed=true]')).toContainText('OrderRepository')
      await fresh.getByLabel('Ask CodeCity').click()
      await fresh.getByText('Which endpoints should I retest?').click()
      await expect(fresh.getByText(/Consider retesting GET/)).toContainText('/api/orders/{id}')
      if (process.env.CODECITY_SCREENSHOT && path !== '/') await fresh.screenshot({ path: '../docs/retest.png' })
    } finally { await fresh.close() }
    const assets = requests.filter(r => !r.includes('?ignored='))
    expect(assets.every(r => r.startsWith('GET ' + path) && !r.includes('__codecity'))).toBe(true)
  })
}

test('stale links, invalid IDs and public GitHub links display recoverable errors in the static demo', async ({ page }) => {
  const base = origin + '/#review=1&repo=store&from=62b395e0e8900886932aa4c40da7858fc725c2b3' +
    '&to=c2937fc540baec93a5d3d1427fc2382ffdca700e&view=changes&filter=all'
  for (const [link, error] of [
    [base.replace('62b395e', 'fffffff'), 'unavailable'],
    [base + '&building=0000000000000000', 'no longer matches'],
    [base.replace('store', 'org%2Frepo') + '&pr=1', 'require the local analyzer'],
    [base + '&credential=invalid', 'invalid'],
  ]) {
    await page.goto(link)
    await expect(page.getByRole('alert')).toContainText(error)
  }
  await page.getByText('Open sample').click()
  await expect(page.locator('[data-building="OrdersController"]')).toBeVisible()
})
