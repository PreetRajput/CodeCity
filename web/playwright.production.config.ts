import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const baseURL = 'http://127.0.0.1:5181'
export default defineConfig({ ...base, testMatch: '**/production.smoke.ts',
  use: { ...base.use, baseURL },
  webServer: {
    command: 'npm start',
    env: { PORT: '5181', CODECITY_BIND: '127.0.0.1', CODECITY_ORIGIN: baseURL, CODECITY_AI_PROVIDER: 'mock',
      CODECITY_AI_KEY: 'server-only-test-canary', CODECITY_IMPORTS_PER_MINUTE: '2' },
    url: baseURL + '/readyz',
    reuseExistingServer: false,
  },
})
