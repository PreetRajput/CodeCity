import { expect, test, type Page } from '@playwright/test'

const orderRoute = /GET\s*\/api\/orders\/\{id\}/i
const orderPin = '[data-building="OrdersController"]'

async function expectPath(page: Page, steps: RegExp[], confidence: string[]) {
  const path = page.getByTestId('request-path')
  const buttons = path.locator('button.step')
  await expect(buttons).toHaveCount(steps.length)
  await expect(buttons).toContainText(steps)
  const connectors = path.locator('[data-confidence]')
  await expect(connectors).toHaveCount(confidence.length)
  for (const [index, value] of confidence.entries()) {
    await expect(connectors.nth(index)).toHaveAttribute('data-confidence', value)
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('city').locator('canvas')).toBeVisible()
  await expect(page.locator(orderPin)).toBeVisible()
})

test('shows the order lookup and marks only its interface dispatch as inferred', async ({ page }) => {
  await expect(page.getByRole('button', { name: orderRoute })).toBeVisible()
  await expectPath(page, [
    /OrdersController.*GetById/s,
    /OrderService.*GetById/s,
    /OrderRepository.*FindById/s,
    /StoreDatabase.*Query/s,
  ], ['verified', 'inferred', 'verified'])

  if (process.env.CODECITY_SCREENSHOT === '1') {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '../docs/codecity.png', animations: 'disabled' })
  }
  await page.getByRole('button', { name: 'Inferred call details' }).click()
  await expect(page.getByText(/AddScoped<IOrderRepository, OrderRepository> in Program.cs:/)).toBeVisible()
  await page.getByRole('button', { name: 'Close evidence' }).click()
})

test('filters endpoints, follows a different path and clears the filter', async ({ page }) => {
  const search = page.getByPlaceholder(/Search endpoints/i)
  const order = page.getByRole('button', { name: orderRoute })
  await search.fill('customers')
  await expect(order).toBeHidden()
  await page.getByRole('button', { name: /GET\s*\/api\/customers\/\{id\}/i }).click()
  await expectPath(page, [
    /CustomersController.*GetById/s,
    /CustomerService.*GetById/s,
    /CustomerRepository.*FindById/s,
    /StoreDatabase.*Query/s,
  ], ['verified', 'verified', 'verified'])
  await search.clear()
  await expect(order).toBeVisible()
})

test('finds a class, inspects its source, methods and dependencies, then returns to the city', async ({ page }) => {
  await page.getByRole('button', { name: /Classes/i }).click()
  await page.getByPlaceholder(/Search classes/i).fill('ProductsController')
  await page.getByRole('button', { name: /ProductsController/ }).click()
  const details = page.getByRole('complementary', { name: 'Class details' })
  await expect(details).toContainText(/ProductsController\.cs:\d+/)
  await expect(details).toContainText('GetById')
  await expect(details).toContainText('Search')
  await expect(details.getByRole('button', { name: /ProductService/ })).toBeVisible()
  await details.getByRole('button', { name: 'Close inspector' }).click()
  await expect(details).toBeHidden()
  await page.getByRole('button', { name: /Endpoints/i }).click()
  await expect(page.getByRole('button', { name: orderRoute })).toBeVisible()
})

test('clicking the 3D OrdersController building opens the matching inspector', async ({ page }) => {
  // Aim just below the projected label so the canvas handles the hit test.
  const label = await page.locator(orderPin).boundingBox()
  const canvas = page.getByTestId('city').locator('canvas')
  const bounds = await canvas.boundingBox()
  if (!label || !bounds) throw new Error('The city has not been laid out')
  await canvas.click({ position: {
    x: label.x + label.width / 2 - bounds.x,
    y: label.y + label.height / 2 + 60 - bounds.y,
  } })
  const details = page.getByRole('complementary', { name: 'Class details' })
  await expect(details).toContainText(/OrdersController\.cs:\d+/)
  await expect(details).toContainText('ListForCustomer')
})

test('shows the three Create branches separately and clears all highlighted calls', async ({ page }) => {
  await page.getByRole('button', { name: /POST\s*\/api\/orders/ }).click()
  const path = page.getByTestId('request-path')
  await expect(path).toContainText('CustomerService')
  await expect(path).not.toContainText('ProductService')
  await page.getByRole('button', { name: 'Next branch' }).click()
  await expect(path).toContainText('ProductService')
  await expect(path).not.toContainText('CustomerService')
  await page.getByRole('button', { name: 'Next branch' }).click()
  await expect(path).toContainText('OrderRepository')
  await expect(path).toContainText('Insert')
  await page.getByRole('button', { name: 'Clear request path' }).click()
  await expect(path).toBeHidden()
  await expect(page.locator('[data-building]')).toHaveCount(0)
})

test('reprojects labels on zoom and restores the original framing', async ({ page }) => {
  const pin = page.locator(orderPin)
  const x = async () => (await pin.boundingBox())!.x
  const before = await x()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(x).toBeLessThan(before - 50)
  await page.getByRole('button', { name: 'Reset camera' }).click()
  await expect.poll(async () => Math.abs((await x()) - before)).toBeLessThan(1)
  await page.getByRole('button', { name: 'Districts' }).click()
  await expect(page.getByText('Services', { exact: true })).toBeHidden()
})

test('steps through an endpoint journey and can pause, resume and replay', async ({ page }) => {
  await page.getByRole('button', { name: 'Play journey' }).click()
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.locator('.step[aria-current=step]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible()
  await expect(page.locator('.step[aria-current=step]')).toContainText('StoreDatabase')
  await expect(page.locator('[data-building]')).toHaveCount(4)
})

test('searches by method and shows source and both dependency directions', async ({ page }) => {
  await page.getByRole('button', { name: 'Methods', exact: true }).click()
  await page.getByPlaceholder('Search methods...').fill('OrderService GetById')
  await page.locator('.method-result').first().click()
  const inspector = page.getByLabel('Class details')
  await expect(inspector.locator('.focused')).toContainText('OrderService.GetById')
  await expect(inspector.getByRole('button', { name: /OrderRepository.*inferred/i })).toBeVisible()
  await expect(inspector.getByRole('button', { name: /OrdersController.*verified/i })).toBeVisible()
  await expect(page.locator('.dependency-key')).toBeVisible()
  await inspector.getByText('View source').click()
  await expect(inspector.locator('mark')).toContainText('orders.FindById(id)')
  await expect(inspector.getByRole('link')).toHaveCount(0)
})

test('filters the city, resets it and keeps the previous snapshot after an invalid import', async ({ page }) => {
  await page.getByRole('button', { name: 'Open overview and filters' }).click()
  await page.getByLabel('Class type').selectOption('controller')
  await expect(page.locator('.totals')).toContainText('4Classes')
  await page.getByRole('combobox', { name: 'Namespace' }).selectOption('StoreApi.Services')
  await expect(page.locator('.totals')).toContainText('0Classes')
  await page.getByRole('dialog').getByRole('button', { name: 'Reset filters', exact: true }).click()
  await page.getByText('Show city').click()
  await page.getByRole('button', { name: 'Import repository' }).click()
  await page.getByLabel('GitHub repository URL').fill('https://example.com/not/github')
  await page.getByRole('button', { name: 'Load branches' }).click()
  await expect(page.getByRole('alert')).toContainText('public repository URL')
  await page.getByRole('button', { name: 'Close import' }).click()
  await expect(page.locator('.metrics')).toContainText('17Classes')
})
