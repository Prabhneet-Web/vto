import { defineConfig } from '@playwright/test';

// Serves dist/ through wrangler, so _headers (the CSP and frame-ancestors) apply exactly as in production.
export default defineConfig({
  testDir: 'tests',
  use: { baseURL: 'http://localhost:8787' },
  projects: [
    {
      name: 'chrome',
      testIgnore: /webkit\.spec/,
      use: {
        channel: 'chrome',
        permissions: ['camera'],
        launchOptions: {
          args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'],
        },
      },
    },
    // Safari's engine (what every iPhone browser and WKWebView uses). No fake camera there, so it drives photo mode.
    { name: 'webkit', testMatch: /webkit\.spec/, use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'WRANGLER_SEND_METRICS=false npx wrangler dev --port 8787',
    url: 'http://localhost:8787',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
