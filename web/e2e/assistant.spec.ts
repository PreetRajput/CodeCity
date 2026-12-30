import { test, expect } from '@playwright/test'

test('demo walks the order endpoint and compares the same lookup across commits', async ({ page }) => {
  test.setTimeout(process.env.CODECITY_DEMO ? 180000 : 80000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const panel = page.getByLabel('CodeCity assistant')
  await button('Ask CodeCity').click()
  await expect(panel.getByText('Demo', { exact: true })).toBeVisible()
  await panel.getByRole('button', { name: 'Walk me through GET /api/orders/{id}' }).click()
  await expect(panel.getByText(/AddScoped<IOrderRepository/)).toBeVisible()
  await expect(panel.getByText(/StoreDatabase.Query/).last()).toBeVisible()
  await expect(button('Stop response')).toBeHidden()
  await button('Show path').click()
  await expect(page.locator('[data-building]')).toHaveCount(4)
  await page.mouse.move(1, 1)
  if (process.env.CODECITY_SCREENSHOT) await page.screenshot({ path: '../docs/assistant-walkthrough.png' })
  const first = page.locator('[data-building="OrdersController"]')
  const before = await first.boundingBox()
  await button('Next method').click()
  await expect(page.locator('.hover-label')).toContainText('OrdersController.GetById')
  await expect.poll(() => first.boundingBox()).not.toEqual(before)
  await button('Next method').click()
  await button('Next method').click()
  await expect(panel.locator('.walk-controls small')).toContainText('OrderRepository.FindById() · inferred')
  await panel.getByRole('button', { name: /FindById · OrderRepository.cs:10/ }).click()
  await expect(page.getByLabel('Class details').locator('mark')).toContainText('FindById')
  await button('Close inspector').click()
  await button('Git Time Machine').click()
  await button('Compare revisions').click()
  await button('Ask CodeCity').click()
  await expect(panel.locator('article')).toHaveCount(0)
  await panel.getByText('What changed between these commits?').click()
  await expect(panel.getByText('Potential impact', { exact: true })).toBeVisible()
  await expect(button('Stop response')).toBeHidden()
  await expect(panel.getByText(/ProductService\.Search\(\) was modified/)).toBeVisible()
  await expect(panel.getByText(/GET \/api\/orders\/\{id\} may be affected/)).toBeVisible()
  await page.mouse.move(1, 1)
  await panel.getByRole('log').evaluate(log => { log.scrollTop = 0 })
  if (process.env.CODECITY_SCREENSHOT) await page.screenshot({ path: '../docs/assistant-comparison.png' })
  await panel.getByRole('button', { name: /OrderRepository.cs:11/ }).click()
  await expect(page.getByLabel('Source comparison').locator('.cited')).toContainText('AND quantity > 0')
  await button('Close diff').click()
  await panel.getByRole('button', { name: 'Show path' }).first().click()
  await expect(page.locator('[data-building]')).toHaveCount(3)
  await button('Exit review').click()
  await expect(panel.locator('article')).toHaveCount(1)
  await expect(panel.getByText(/Walk me through GET/)).toBeVisible()
  await button('Clear conversation').click()
  await expect(panel.locator('article')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('cancels a question and recovers without leaking previous replies', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Ask CodeCity').click()
  const panel = page.getByLabel('CodeCity assistant')
  await expect(panel.getByText('Demo', { exact: true })).toBeVisible()
  // Hold only this question in flight so a fast mock cannot finish before Stop.
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/__codecity/ask', async route => {
    await held
    await route.abort()
  }, { times: 1 })
  const pending = page.waitForRequest('**/__codecity/ask')
  await panel.getByText('How is this project organized?').click()
  try {
    await pending
    await panel.getByLabel('Stop response').click()
    await expect(panel.getByRole('alert')).toContainText('Stopped')
  } finally { release() }
  await panel.getByLabel('Ask about code').fill('Where is authentication configured?')
  await panel.getByLabel('Send question').click()
  await expect(panel.getByText(/no recognized authentication/i)).toBeVisible()
  await expect(panel.locator('.cite')).toHaveCount(0)
})

test('the local assistant rejects foreign origins, invalid context and arbitrary actions', async ({ request, baseURL }) => {
  const path = '/__codecity/ask'
  const status = await request.post(path, { data: { action: 'status' }, headers: { Origin: baseURL! } })
  expect(await status.json()).toEqual({ name: 'mock' })
  const external = await request.post(path, { data: { action: 'status' }, headers: { Origin: 'https://example.invalid' } })
  expect(external.status()).toBe(403)
  for (const data of [{ question: 'missing facts' }, { action: 'write' }]) {
    const response = await request.post(path, { data, headers: { Origin: baseURL! } })
    expect(response.status()).toBe(400)
  }
})
