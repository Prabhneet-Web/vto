import { expect, test } from '@playwright/test';

// QA 11 Dec 2026 (d04855e): a lenses-only client's consent screen should say "about 7 MB". The text is the page's
// built-in "9 MB" until catalog.json has arrived and main.ts rewrites it; Start is enabled before that. On live
// PRIMZEE (slow 4G, files already fetched by the head start) Start was clickable 0.5 s after the tap with the screen
// still saying 9 MB (and the glasses tip, in the default blue). Per-client text belongs in dist/c/<id>/index.html
// (tools/build-clients.mjs writes one per client). Failed before it was there from the first paint.
test('a lenses-only client says about 7 MB before its catalogue arrives', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/c/primzee/catalog.json', async (r) => {
    await held; // a slow catalogue: the screen is already up, Start already enabled
    await r.continue();
  });
  await page.goto('/c/primzee/');
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeEnabled();
  try {
    await expect(page.locator('#size')).toHaveText('The first try-on downloads about 7 MB.', { timeout: 2000 });
  } finally {
    release();
  }
});
