const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './e2e',
  outputDir: 'test-results/e2e',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: true,
  use: { browserName: 'chromium', actionTimeout: 10_000, navigationTimeout: 15_000,
    screenshot: 'only-on-failure', trace: 'retain-on-failure' },
});
