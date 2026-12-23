import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  use: { baseURL: 'http://localhost:4320', channel: 'chrome', viewport: { width: 1280, height: 800 }, actionTimeout: 5000, serviceWorkers: 'block' },
  webServer: { command: 'npm run preview -- --port 4320 --strictPort', port: 4320, reuseExistingServer: true },
})
