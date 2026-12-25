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

// Asked on the page only, the test above never noticed that MediaPipe's two workers, each with a fetch of its own, sent
// Google its statistics a minute after opening (review, Dec 2026). Here that minute passes in half a second: it tries,
// and nothing leaves the browser. Nor could any other message: the workers' own policy (public/_headers) allows our
// address alone.
test('no message leaves the workers: usage statistics are refused, and so is any other address', async ({ page, baseURL }) => {
  const left: string[] = [];
  await page.route((u) => /^http/.test(u.protocol) && u.origin !== new URL(baseURL!).origin, (r) => (left.push(r.request().url()), r.abort()));
  const spy = `{const every=self.setInterval,said=new BroadcastChannel('asked');self.setInterval=(f,ms)=>every(f,ms===6e4?500:ms);let f=self.fetch;
Object.defineProperty(self,'fetch',{set:(v)=>(f=v),get:()=>((g)=>(a,b)=>(said.postMessage(String(a)),g.call(self,a,b)))(f)});}`;
  await page.route(/track\.worker.*\.js/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: `${spy}\n${await r.text()}` });
  });
  await page.addInitScript(() => {
    const asked: string[] = ((window as unknown as { asked: string[] }).asked = []);
    new BroadcastChannel('asked').onmessage = (e) => asked.push(e.data);
  });
  await page.goto('/?delegate=CPU'); // opens on glasses: the hair and person models' worker too
  const asked = () => page.evaluate(() => (window as unknown as { asked: string[] }).asked.filter((u) => u.includes('odml')).length);
  await expect.poll(asked, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(left).toEqual([]);
  const workers = () => page.workers().filter((w) => /track\.worker/.test(w.url()));
  await expect.poll(() => workers().length, { timeout: 30_000 }).toBe(2);
  for (const w of workers()) {
    const answers = await w.evaluate(() => Promise.all(['https://odml.pa.googleapis.com/v1/log', 'https://elsewhere.example/'].map((u) => fetch(u, { method: 'POST' }).then(() => 'sent', (e) => String(e)))));
    expect(answers[0]).toContain('usage statistics are not sent');
    expect(answers[1]).toContain('Failed to fetch');
  }
  expect(left).toEqual([]);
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

// Review (Dec 2026): an app may keep the page after a close. Closed while the try-on was still starting, the camera came on
// after it (and once more, with the page hidden meanwhile, when it was shown again).
test("closed while the runtime loads: the camera stays off, also when the app shows the page again", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { streams: MediaStream[]; VTO: object };
    w.streams = [];
    w.VTO = { postMessage() {} }; // an app's window
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c).then((s) => (w.streams.push(s), s));
  });
  const states = () => page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams.map((s) => s.getTracks()[0].readyState));
  const mode = () => page.evaluate(() => document.body.dataset.mode);
  const close = async () => {
    await page.waitForFunction(() => 'vto' in window); // (the product list is in, on the live site a moment after the camera)
    await page.evaluate(() => (window as unknown as { vto: { receive(m: object): void } }).vto.receive({ type: 'vto:close' }));
  };
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  let release = () => {}, held: Promise<void> | undefined;
  await page.route('**/vision_wasm_internal.wasm', async (route) => (await held, route.continue()));
  const start = async () => {
    held = new Promise((r) => (release = r));
    await page.goto('/?delegate=CPU');
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect.poll(states, { timeout: 30_000 }).toEqual(['live']); // the camera is on, the runtime still coming
  };
  await start();
  await close();
  release();
  await page.waitForTimeout(4000);
  expect(await states()).toEqual(['ended']);
  await expect(page.locator('#prompt')).toBeHidden(); // no "Getting the try-on ready…" for good

  await start();
  await setHidden(true);
  release();
  await expect.poll(mode, { timeout: 60_000 }).toBe('off'); // ready, and waiting to be shown
  await close();
  await setHidden(false);
  await page.waitForTimeout(1500);
  expect(await states()).toEqual(['ended']);

  // Closed while live, then hidden and shown: back at the start screen, where a tap starts it again.
  await start();
  release();
  await expect.poll(mode, { timeout: 60_000 }).toBe('live');
  await close();
  await setHidden(true);
  await setHidden(false);
  await page.waitForTimeout(1500);
  expect(await states()).toEqual(['ended']);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(mode, { timeout: 60_000 }).toBe('live');
  expect(await states()).toEqual(['ended', 'live']);
});

/** Every camera stream opened, in window.streams; asked for, the camera comes `late` ms after. */
const watchCamera = (page: import('@playwright/test').Page, late = 0) =>
  page.addInitScript((late) => {
    const w = window as unknown as { streams: MediaStream[]; asks: number; VTO: object };
    [w.streams, w.asks] = [[], 0];
    w.VTO = { postMessage() {} }; // an app's window: it may close the try-on and keep the page
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const mine = ++w.asks;
      await new Promise((done) => setTimeout(done, mine === 1 ? late : 0)); // (the question answered late)
      const s = await gum(c);
      w.streams.push(s);
      return s;
    };
  }, late);
const camera = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const { streams, asks } = window as unknown as { streams: MediaStream[]; asks: number };
    return { asks, on: streams.filter((s) => s.active).length, mode: document.body.dataset.mode };
  });

// Review (Dec 2026): each start had flags in common with the next one. Closed while the camera was asked for and started
// again, the first start's camera came in late, went live, and was then taken away by the second, which asked a third time.
test('closed while the camera is asked for, and started again: the late camera goes off, the second is the only one', async ({ page }) => {
  await watchCamera(page, 6000);
  await page.goto('/?delegate=CPU');
  const start = page.getByRole('button', { name: 'Start camera' });
  await expect.poll(() => page.evaluate(() => 'vto' in window), { timeout: 30_000 }).toBe(true);
  await start.click();
  await page.evaluate(() => (window as unknown as { vto: { receive(m: object): void } }).vto.receive({ type: 'vto:close' }));
  await start.click();
  await expect.poll(async () => (await camera(page)).mode, { timeout: 60_000 }).toBe('live');
  await page.waitForFunction(() => (window as unknown as { streams: unknown[] }).streams.length === 2, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await camera(page)).toEqual({ asks: 2, on: 1, mode: 'live' });
});

// Review (Dec 2026): on phones whose photos open over the whole screen (a camera app, a file manager), the page is hidden
// while one is chosen. Back, it started the camera again and read the photo at the same time: the photo was lost, or stayed
// on the screen with live glasses moving over it. The file may come before the page is shown again, or after.
for (const first of ['photo', 'page'])
  test(`a photo chosen with the page hidden (${first} back first) is the one shown, with no camera behind it`, async ({ page }) => {
    await watchCamera(page);
    await page.addInitScript(() => {
      const make = window.createImageBitmap as (...a: unknown[]) => Promise<ImageBitmap>;
      window.createImageBitmap = (async (...a: unknown[]) => {
        if (a[0] instanceof File) await new Promise((done) => setTimeout(done, 1500)); // a big one takes a while to open
        return make(...a);
      }) as typeof createImageBitmap;
    });
    await page.goto('/?delegate=CPU');
    const setHidden = (hidden: boolean) =>
      page.evaluate((h) => {
        Object.defineProperty(document, 'hidden', { value: h, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect.poll(async () => (await camera(page)).mode, { timeout: 60_000 }).toBe('live');
    await setHidden(true);
    const pick = () => page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
    if (first === 'photo') (await pick(), await setHidden(false));
    else (await setHidden(false), await pick());
    await expect(page.locator('#canvas')).not.toHaveClass(/mirror/, { timeout: 60_000 }); // a photo's picture
    await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
    await page.waitForTimeout(2000);
    expect(await camera(page)).toMatchObject({ on: 0, mode: 'photo' });
    await expect(page.locator('#canvas')).not.toHaveClass(/mirror/);
    // …and back to the camera from there
    await page.getByRole('button', { name: 'Back to camera' }).click();
    await expect.poll(() => camera(page), { timeout: 60_000 }).toMatchObject({ on: 1, mode: 'live' });
  });
