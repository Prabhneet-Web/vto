import { expect, test } from '@playwright/test';

// The try-on must only ever talk to its own origin, and the CSP must not block anything it needs
// (MediaPipe wasm + model, the meshopt + WebP frame). Chrome's fake camera shows no face, so this
// covers loading and the render loop; tracking quality is for the real-phone test.
test('loads only from our origin, uploads nothing, no CSP violations', async ({ page, baseURL }) => {
  const outbound: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    const local = url.protocol === 'blob:' || url.protocol === 'data:' || url.origin === baseURL;
    if (!local || r.method() !== 'GET') outbound.push(`${r.method()} ${r.url()}`);
  });
  // MediaPipe writes its normal start-up logs ("INFO: Created TensorFlow Lite XNNPACK delegate…") to console.error.
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));

  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('fps', { timeout: 60_000 });
  await page.waitForTimeout(3000); // let the frame GLB finish loading
  // MediaPipe's own usage statistics (sent to Google every minute) are refused before any request is made.
  const telemetry = await page.evaluate(() => fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' }).then(() => 'sent', (e) => String(e)));
  expect(telemetry).toContain('usage statistics are not sent');

  expect(errors).toEqual([]);
  expect(outbound).toEqual([]);
});

// Every camera stream ever opened must be stopped when the shopper closes the try-on. A quality change opens none: a
// slow phone tracks a half-size copy (re-opening the camera froze an iPhone's picture, then showed it without glasses).
test('quality drops when slow and recovers; closing releases every camera stream', async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const streams: MediaStream[] = ((window as unknown as { streams: MediaStream[] }).streams = []);
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c).then((s) => (streams.push(s), s));
    (window as unknown as { VTOAndroid: unknown }).VTOAndroid = { postMessage() {} }; // look like an app, so Close shows
  });
  const cdp = await context.newCDPSession(page);
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('fps', { timeout: 60_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 }); // a very slow phone
  await expect(page.locator('#stats')).toContainText('level 1', { timeout: 60_000 });
  await expect(page.locator('#stats')).toContainText(/\d+×\d+ → \d+×\d+/); // the same stream, tracked at half size
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(page.locator('#stats')).toContainText('level 0', { timeout: 60_000 }); // climbs back after 10 good s
  await page.getByRole('button', { name: 'Close the try-on' }).click();

  const states = await page.evaluate(() =>
    (window as unknown as { streams: MediaStream[] }).streams.flatMap((s) => s.getTracks().map((t) => t.readyState)),
  );
  expect(states).toEqual(['ended']); // one stream for the whole session, stopped
});

// Hiding the page turns the camera off; showing it again must resume with exactly one frame loop.
test('page hidden: camera off; shown again: resumes with a single loop', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('fps', { timeout: 60_000 });
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);

  await setHidden(true);
  expect(await page.evaluate(() => (document.getElementById('video') as HTMLVideoElement).srcObject)).toBeNull();
  await setHidden(false);
  await page.waitForTimeout(4500); // two stats windows on the new stream
  const fps = Number(((await stats.textContent()) ?? '').match(/^([\d.]+) fps/)?.[1]);
  expect(fps).toBeGreaterThan(5);
  expect(fps).toBeLessThanOrEqual(31); // a second loop would count every camera frame twice
});
