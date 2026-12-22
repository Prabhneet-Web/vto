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
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const streams: MediaStream[] = ((window as unknown as { streams: MediaStream[] }).streams = []);
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c).then((s) => (streams.push(s), s));
    (window as unknown as { VTOAndroid: unknown }).VTOAndroid = { postMessage() {} }; // look like an app, so Close shows
  });
  const cdp = await context.newCDPSession(page);
  // Tracking on the page's own thread (?track=main): with it in the worker, a page 20× slower still shows every frame
  // the camera gives (its own work ~5 ms; the throttled fake camera 20 fps, none skipped), so nothing is there to drop.
  // The worker path drops on skipped camera frames, read in ?stats on a slow phone.
  await page.goto('/?stats&delegate=CPU&track=main');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('fps', { timeout: 60_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 }); // a very slow phone
  await expect(page.locator('#stats')).toContainText('level 3', { timeout: 90_000 }); // (1 and 2 cost no pixels of the picture)
  await expect(page.locator('#stats')).toContainText(/\d+×\d+ → \d+×\d+/); // the same stream, tracked at half size
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  // Climbs back after 10 good s a level, to the whole picture at least: levels 1 and 2 cost no pixels of it, and a
  // machine whose own work there is over the climb's bar (25 ms) stays there: GitHub's runs 26–27 ms a frame at level 2
  // with tracking on this thread, and stayed at 2 on 4 of 4 tries on 22 Dec 2026.
  await expect(page.locator('#stats')).toContainText(/ · level [012] · /, { timeout: 90_000 });
  await expect(page.locator('#stats')).not.toContainText(/\d+×\d+ → \d+×\d+/);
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

// QA (Dec 2026): put in the background while the camera was starting (the model still loading), the camera came on in
// the hidden page: visibilitychange had fired before there was a camera to stop. The start now checks.
test('hidden while starting: the camera stops; shown again: it starts', async ({ page }) => {
  await page.addInitScript(() => {
    const streams: MediaStream[] = ((window as unknown as { streams: MediaStream[] }).streams = []);
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c).then((s) => (streams.push(s), s));
  });
  await page.goto('/?stats&delegate=CPU');
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await setHidden(true);
  await page.getByRole('button', { name: 'Start camera' }).click();
  const states = () => page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams.map((s) => s.getTracks()[0].readyState));
  await expect.poll(states, { timeout: 60_000 }).toEqual(['ended']); // opened, then stopped: nothing runs unseen
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode), { timeout: 60_000 }).toBe('off');
  await setHidden(false);
  await expect(page.locator('#stats')).toContainText('fps', { timeout: 60_000 });
});

test('hidden while the face model loads: the camera stops at once; shown again, it comes back', async ({ page }) => {
  await page.addInitScript(() => {
    const streams: MediaStream[] = ((window as unknown as { streams: MediaStream[] }).streams = []);
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c).then((s) => (streams.push(s), s));
  });
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/face_landmarker.task', async (route) => (await held, route.continue())); // a slow connection
  await page.goto('/?stats&delegate=CPU');
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  const states = () => page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams.map((s) => s.getTracks()[0].readyState));
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(states, { timeout: 30_000 }).toEqual(['live']); // the camera is on, the model still coming
  await setHidden(true);
  await expect.poll(states, { timeout: 5_000 }).toEqual(['ended']); // off now, not when the model arrives
  await setHidden(false);
  release();
  await expect(page.locator('#stats')).toContainText('fps', { timeout: 60_000 });
  expect((await states()).at(-1)).toBe('live');
});
