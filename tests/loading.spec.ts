import { expect, test } from '@playwright/test';

/** Holds every request for url until the returned function is called. */
async function hold(page: import('@playwright/test').Page, url: string) {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route(url, async (r) => {
    await held;
    await r.continue();
  });
  return release;
}

// QA Dec 2026: the start screen's product picture waited for the product's 3D model: a blank circle for 5–8 s.
test("the start screen's picture doesn't wait for the 3D model", async ({ page }) => {
  const release = await hold(page, '**/frames/**/*.glb');
  await page.goto('/c/demo/');
  try {
    await expect(page.locator('#hero img')).toHaveAttribute('src', /poster|\.png|\.webp/);
  } finally {
    release();
  }
});

// QA Dec 2026: on a slow network the frame worn before stayed on the face ~3 s under the new one's name.
test('a frame still downloading: the old one comes off and the shopper is told', async ({ page }) => {
  await page.goto('/c/demo/?delegate=CPU&sku=DEMO-OVAL-52'); // its neighbour Rectangle black gets preloaded; Round gold doesn't
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  const release = await hold(page, '**/frames/round-gold/**');
  await page.getByRole('button', { name: 'Round gold' }).click();
  try {
    await expect(page.locator('#prompt')).toHaveText('Loading…'); // shown with the old frame taken off (main.ts selectProduct)
  } finally {
    release();
  }
  await expect(page.locator('#prompt')).toBeHidden();
});
