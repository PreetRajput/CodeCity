import { expect, test } from '@playwright/test'

test('production bundle serves the city, static assets, local assistant and fixture review', async ({ page, request }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  for (const url of ['/healthz', '/readyz']) expect(await (await request.get(url)).json()).toEqual({ ok: true })
  const response = await page.goto('/')
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  await expect(page.locator('[data-building="OrdersController"]')).toBeVisible()
  await page.getByLabel('Ask CodeCity').click()
  await page.getByText('How is this project organized?').click()
  await expect(page.getByRole('log')).toContainText('17 indexed classes')
  await page.getByLabel('Git Time Machine').click()
  await page.getByText('Compare revisions').click()
  await expect(page.getByLabel('Review dashboard')).toBeVisible()
  for (const script of await page.locator('script[src]').evaluateAll(tags => tags.map(t => t.getAttribute('src')!))) {
    const js = await request.get(script)
    expect(js.headers()['cache-control']).toContain('immutable')
    expect(await js.text()).not.toContain('server-only-test-canary')
  }
  expect(errors).toEqual([])
})

test('production only exposes allowed assets and runs the real isolated analyzer with bounded requests', async ({ request, baseURL }) => {
  for (const file of ['/.env', '/server.mjs', '/server-dist/analyzer/CodeCity.Analyzer.dll', '/public/analysis.json',
    '/assets/%2e%2e%2fserver.mjs', '/src/App.tsx', '/fixture/unknown.json'])
    expect((await request.get(file)).status()).toBe(404)
  const data = { action: 'pull', url: 'https://example.invalid/repo/pull/12' }
  const url = '/__codecity/import'
  const foreign = await request.post(url, { data, headers: { Origin: 'https://elsewhere.invalid' } })
  expect(foreign.status()).toBe(403)
  const headers = { Origin: baseURL! }
  const rejected = await request.post(url, { data, headers })
  expect(await rejected.text()).toContain('public URL')
  expect(rejected.headers()['cache-control']).toBe('no-store')
  expect((await request.post(url, { data: { ...data, url: 'x'.repeat(5000) }, headers })).status()).toBe(413)
  expect((await request.post(url, { data, headers })).status()).toBe(429)
  expect((await request.get('/readyz')).ok()).toBe(true)
})
