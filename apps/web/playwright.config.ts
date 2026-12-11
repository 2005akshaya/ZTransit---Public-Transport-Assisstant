import { defineConfig } from '@playwright/test';

const TEST_DB_URL =
  process.env.E2E_DATABASE_URL ||
  'postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit_phase3m_e2e';
const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:5174';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000, // per test
  globalTimeout: 300_000, // whole diagnostic suite: hard 5 minute ceiling
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    headless: true,
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    launchOptions: {
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      args: ['--no-sandbox', '--disable-gpu'],
    },
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  ...(process.env.E2E_MANAGED_SERVERS === '1'
    ? {}
    : {
        webServer: [
          {
            command: 'node ../api/dist/server.js',
            url: 'http://127.0.0.1:3100/api/health',
            reuseExistingServer: false,
            timeout: 60_000,
            env: { ...process.env, NODE_ENV: 'test', PORT: '3100', DATABASE_URL: TEST_DB_URL },
          },
          {
            command: 'npm run dev -- --port 5174 --host 127.0.0.1',
            url: 'http://127.0.0.1:5174',
            reuseExistingServer: false,
            timeout: 60_000,
            env: { ...process.env, VITE_API_PROXY_TARGET: 'http://127.0.0.1:3100' },
          },
        ],
      }),
});
