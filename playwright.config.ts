import { defineConfig } from '@playwright/test';

// Serves dist/ through wrangler, so _headers (the CSP and frame-ancestors) apply exactly as in production.
// BASE_URL=https://vto.….workers.dev npx playwright test runs the same tests against the deployed site.
const base = process.env.BASE_URL ?? 'http://localhost:8787';
export default defineConfig({
  testDir: 'tests',
  // Tests wait up to 60 s for the camera and MediaPipe (CPU, several browsers at once); the default 30 s test limit
  // cut them short under load and failed the suite for nothing.
  timeout: process.env.CI ? 240_000 : 90_000,
  // Two browsers at a time: with four, MediaPipe on the CPU sometimes didn't start within 60 s (3 runs in 5 failed);
  // with two, every run passed.
  workers: process.env.CI ? 1 : 2, // GitHub's machines draw in software at ~2 fps with two browsers: one at a time, one retry
  retries: process.env.CI ? 1 : 0,
  reporter: 'list', // GitHub's own choice, dots, never named the tests it skipped: those that need a quick machine (shaking)
  // Everyone has been here before, so the camera opens without the first visit's guided measuring (main.ts setScan);
  // tests/scan.spec.ts comes as a first visitor.
  use: { baseURL: base, storageState: { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: 'vto-scanned', value: '1' }] }] } },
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
    // After Chrome's tests, not beside them: its live-camera test beside worker.spec's frame-rate tests made those fail
    // on both the new and the old build (a deploy stopped, 21 Dec 2026; 3 in 4 failed when run together, none alone).
    { name: 'webkit', testMatch: /webkit\.spec/, use: { browserName: 'webkit' }, dependencies: ['chrome'] },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    command: 'WRANGLER_SEND_METRICS=false npx wrangler dev --port 8787',
    url: 'http://localhost:8787',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
