import { defineConfig } from '@playwright/test';
import { browserOrigin } from './tests/browser-setup.ts';

const installedBrowser = process.env.BANKLAB_BROWSER ?? 'chrome';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  globalSetup: './tests/browser-setup.ts',
  workers: 1,
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/playwright-results.json' }],
  ],
  use: {
    baseURL: browserOrigin,
    browserName: 'chromium',
    ...(installedBrowser === 'chromium' ? {} : { channel: installedBrowser }),
    viewport: { width: 1440, height: 900 },
    locale: 'vi-VN',
    screenshot: 'only-on-failure',
  },
});
