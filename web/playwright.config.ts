import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5178'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  expect: { timeout: 12000 },
  use: {
    baseURL,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
    channel: process.platform === 'win32' ? 'chrome' : undefined,
    launchOptions: { args: ['--use-angle=swiftshader'], slowMo: process.env.CODECITY_DEMO ? 650 : 0 },
  },
  webServer: {
    env: { CODECITY_AI_PROVIDER: 'mock' },
    command: 'npm run dev -- --port 5178 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
