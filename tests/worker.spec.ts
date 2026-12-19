import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Face tracking runs in a worker (src/track.worker.ts): the page spawns it, ?stats says so, and the clip plays no
// slower than with MediaPipe on the page's own thread (?track=main, the fallback path, measured first).
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/clip.mjpeg')}`],
  },
});

/** The worker's script with a line put before it: a slow phone's round trip, a worker that fails. */
const patchWorker = (page: Page, js: string) =>
  page.route(/track\.worker.*\.js/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: `${js}\n${await r.text()}` });
  });

async function fpsOn(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(4500); // two full 2 s windows after measuring
  const text = (await stats.textContent()) ?? '';
  return [Number(text.match(/([\d.]+) fps/)?.[1]), text] as const;
}

test('tracking runs in a worker, and the clip plays no slower than on the main thread', async ({ page }) => {
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  const [main, mainText] = await fpsOn(page, '/?stats&delegate=CPU&track=main');
  expect(mainText).toContain(' · main');
  const [worker, text] = await fpsOn(page, '/?stats&delegate=CPU');
  console.log(`main thread ${main} fps · worker ${worker} fps\n${text}`);
  expect(workers.some((u) => /track/.test(u))).toBe(true);
  expect(text).toContain(' · worker');
  expect(text).toMatch(/latency \d+ ms/);
  // GitHub's machines draw in software at ~2 fps: there the numbers say nothing (dim.spec.ts does the same).
  test.skip(main < 15, `${main} fps on the main thread: too slow to compare`);
  expect(worker).toBeGreaterThanOrEqual(main * 0.9); // a tenth of noise between two runs under the suite's load
});

// The hair and person models load in the worker when a shopper who began on lenses picks glasses (~1 MB, then their
// start-up): frames keep coming back meanwhile. Answered in turn, they froze the picture until both were in (review,
// Dec 2026); here their download is held for 6 s, and the picture must go on.
test('picking glasses after lenses: the picture goes on while the hair models load', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let asked = 0;
  await page.route('**/hair_segmenter.tflite', async (route) => {
    asked++;
    await held;
    await route.continue();
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-CL-HAZEL');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  expect(await stats.textContent()).toContain(' · worker');
  await page.getByRole('button', { name: 'Glasses', exact: true }).click();
  await expect.poll(() => asked, { timeout: 10_000 }).toBeGreaterThan(0); // the worker asked for them, and waits
  const clock = async () => (await stats.textContent())?.match(/ · (\d+:\d\d)/)?.[1];
  const before = await clock();
  await page.waitForTimeout(4500); // two stats windows: each is written by a frame drawn
  const after = await clock();
  release();
  expect(after).not.toBe(before); // (frozen, no frame is drawn, and the stats are not written again)
});

// A phone whose round trip (picture out, points back) is a little over one camera frame. The next picture goes the
// moment the worker is free: waiting for the camera's next frame showed every other one (15 fps at 46 ms, where 22 fit)
// and walked the quality down to level 3, "your phone is struggling" (review, Dec 2026). Then a slow spell lowers the
// quality, and it comes back once round trips are quick again, though every 12th (with the hair and person masks)
// stays slow: frames passed over behind that one are no sign the phone can't keep up, and counted, kept it down.
test('a slow round trip shows every picture the worker can take, and the quality comes back after a slow spell', async ({ page }) => {
  test.setTimeout(150_000);
  // Replies held [each, one with masks] ms; the test changes them over a BroadcastChannel.
  await patchWorker(page, `{let d=[20,20];new BroadcastChannel('late').onmessage=(e)=>(d=e.data);const p=self.postMessage.bind(self);self.postMessage=(m,o)=>setTimeout(()=>p(m,o),d[m.hair?1:0]);}`);
  const hold = (d: [number, number]) => page.evaluate((d) => new BroadcastChannel('late').postMessage(d), d);
  const [fps, text] = await fpsOn(page, '/?stats&delegate=CPU');
  const [trip, work, tracking] = [/latency (\d+) ms/, /work ([\d.]+) ms/, /tracking ([\d.]+) ms/].map((re) => Number(text.match(re)?.[1]));
  console.log(`${fps} fps at a ${trip} ms round trip\n${text}`);
  expect(text).toContain(' · worker');
  // GitHub's machines track in software at ~330 ms a frame: the quality is down before the first reading.
  test.skip(work > 20 || tracking > 33, `tracking ${tracking} ms, work ${work} ms a frame: too slow a machine to judge the worker's round trip`);
  expect(trip).toBeGreaterThan(33); // (the replies were held)
  expect(fps).toBeGreaterThanOrEqual(0.85 * Math.min(30, 1000 / trip));
  expect(text).toContain('level 0');
  const stats = page.locator('#stats');
  await hold([50, 50]); // a slow spell: under 20 fps, over a third of the camera's frames passed over
  await expect(stats).toContainText('level 1', { timeout: 30_000 });
  await hold([0, 70]); // quick again, but for the frames with masks (two camera frames pass behind each)
  await expect(stats).toContainText('level 0', { timeout: 60_000 }); // 10 good s for each level it went down
});

// A worker that fails on every picture (its WebGL context lost while the page was in the background): after a second
// of it the page tracks on its own thread, not a picture that stays still for the rest of the visit.
test('a worker that stops answering with a face goes back to the page\'s own thread', async ({ page }) => {
  await patchWorker(page, `{const p=self.postMessage.bind(self);self.postMessage=(m,o)=>m.image?p({id:m.id,error:'context lost'}):p(m,o);}`);
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  expect(await stats.textContent()).toContain(' · main');
});
