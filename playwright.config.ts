import { defineConfig } from '@playwright/test';

const WEB_URL = process.env.KH_WEB_URL ?? 'http://127.0.0.1:5173';
const API_URL = process.env.KH_API_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: WEB_URL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --dir server start',
      url: `${API_URL}/health`,
      reuseExistingServer: true,
      timeout: 300_000,
    },
    {
      command: 'pnpm --dir client dev',
      url: WEB_URL,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
