import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Serve only dist-demo files in the test itself. No Vite server or analyzer.
export default defineConfig({ ...base, webServer: undefined, testMatch: '**/demo.static.ts' })
