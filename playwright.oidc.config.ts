import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e/tests',
  testMatch: 'oidc-login.spec.ts',
  timeout: 150000,
  workers: 1,
  use: { baseURL: 'https://localhost', ignoreHTTPSErrors: true },
})
