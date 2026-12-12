import { expect, test } from '@playwright/test';

// QA 11 Dec 2026 (d04855e): a client's start screen was the page's built-in one ("about 9 MB", the glasses tip, the
// default blue) until catalog.json had arrived and main.ts rewrote it; Start was enabled before that. Per-client text
// now belongs in dist/c/<id>/index.html (tools/build-clients.mjs writes one per client). Since 12 Dec PRIMZEE has its
// own start screen (no size line): it must be there from the first paint, with its catalogue still on the way.
test("PRIMZEE's start screen is right before its catalogue arrives", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/c/primzee/catalog.json', async (r) => {
    await held; // a slow catalogue: the screen is already up, its buttons already enabled
    await r.continue();
  });
  await page.goto('/c/primzee/');
  try {
    await expect(page.getByRole('button', { name: 'Agree & Try On' })).toBeEnabled();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('Discover Your Perfect Look');
    await expect(page.locator('#size')).toBeHidden();
    await expect(page.locator('#tip-glasses')).toBeHidden();
  } finally {
    release();
  }
});
