import { defineConfig, devices } from '@playwright/test';

// Ensure loopback dev server checks bypass corporate/sandbox HTTP proxies.
process.env.NO_PROXY = process.env.NO_PROXY || '127.0.0.1,localhost';
process.env.no_proxy = process.env.no_proxy || '127.0.0.1,localhost';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    ...devices['Desktop Chrome'],
    permissions: ['geolocation', 'camera'],
    launchOptions: {
      args: [
        '--proxy-bypass-list=<-loopback>',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    },
  },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 60_000,
    env: {
      ...(process.env as Record<string, string>),
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
      VITE_SUPABASE_URL: 'https://e2e-mock.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'e2e-mock-anon-key',
      VITE_ADMIN_EMAIL: 'hsg.admin@telangana.gov.in',
    },
  },
});
