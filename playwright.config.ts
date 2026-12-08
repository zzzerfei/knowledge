import { defineConfig } from '@playwright/test';

const WEB_URL = process.env.KH_WEB_URL ?? 'http://127.0.0.1:5175';
const API_URL = process.env.KH_API_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './tests/e2e',
  // 环境里的 safe-delete shim 会拦 Playwright 清理 test-results；输出到 /tmp 的唯一目录
  outputDir: `/tmp/kh-playwright-${Date.now()}`,
  reporter: [['list']],
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: WEB_URL,
    headless: true,
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --dir apps/api start:bot',
      url: `${API_URL}/health`,
      reuseExistingServer: true,
      timeout: 300_000,
    },
    {
      command: 'pnpm --dir apps/web dev:bot',
      url: WEB_URL,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
