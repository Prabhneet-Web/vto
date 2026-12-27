import { resolve } from 'node:path';
import { expect, test, type Page, type Request } from '@playwright/test';

// Face tracking runs in a worker (src/track.worker.ts): the page spawns it, ?stats says so, and the clip plays no
// slower than with MediaPipe on the page's own thread (?track=main, the fallback path, measured first).
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/clip.mjpeg')}`],
  },
});

/** The worker's script with a line put before it: a slow phone's round trip, a worker that fails. `second`: the line for
 * the second one started (main.ts getHair, for the hair and person models), when it differs. */
const patchWorker = (page: Page, js: string, second = js) => {
  let n = 0;
  return page.route(/track\.worker.*\.js/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: `${++n === 2 ? second : js}\n${await r.text()}` });
  });
};

/** The quality is down to where no masks are made (levels 2 to 4: GitHub's machines draw in software at ~2 fps). */
const noMasks = async (page: Page) => /level [234]/.test((await page.locator('#stats').textContent()) ?? '');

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
// and walked the quality down to "your phone is struggling" (then level 3) (review, Dec 2026). Then a slow spell lowers the
// quality, and it comes back once round trips are quick again, though the hair and person masks stay slow. Here the
// second worker can't start, so the tracking worker makes them, and every 12th frame or so waits behind their run: frames
// passed over behind it are no sign the phone can't keep up, and counted, kept it down.
test('a slow round trip shows every picture the worker can take, and the quality comes back after a slow spell', async ({ page }) => {
  test.setTimeout(150_000);
  // Replies held [each, the masks' run] ms (the run keeps the worker busy, as a slow phone's does); the test changes them
  // over a BroadcastChannel.
  await patchWorker(page, `{let d=[20,20];new BroadcastChannel('late').onmessage=(e)=>(d=e.data);const p=self.postMessage.bind(self);self.postMessage=(m,o)=>{if(m.hair){const t=Date.now();while(Date.now()-t<d[1]);}d[0]&&!m.hair?setTimeout(()=>p(m,o),d[0]):p(m,o);};}`, `throw new Error('no second worker')`);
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
  await hold([120, 120]); // a slow spell: under 20 fps even two at a time, over a third of the camera's frames passed over
  await expect(stats).toContainText('level 1', { timeout: 30_000 });
  await hold([0, 70]); // quick again, but for the masks (two camera frames pass behind each run)
  await expect(stats).toContainText('level 0', { timeout: 60_000 }); // 10 good s for each level it went down
});

// The owner's iPhone: 23.5 ms a picture in the worker, 39 there and back, a camera frame every 33. One picture out at a
// time showed 25 of the camera's 30 a second. Here the answers are held 40 ms after the worker's work (a busy page, a
// slow hand-over): with two out at once, as many as the camera gives.
test('a round trip longer than a camera frame: two pictures out at once, every one the camera gives', async ({ page }) => {
  await patchWorker(page, `{const p=self.postMessage.bind(self);self.postMessage=(m,o)=>m.image?setTimeout(()=>p(m,o),40):p(m,o);}`);
  const [fps, text] = await fpsOn(page, '/?stats&delegate=CPU');
  const [trip, work, tracking, move, camera] = [/latency (\d+) ms/, /work ([\d.]+) ms/, /tracking ([\d.]+) ms/, /move ([\d.]+)/, /of (\d+) camera fps/].map((re) => Number(text.match(re)?.[1]));
  console.log(`${fps} fps at a ${trip} ms round trip\n${text}`);
  expect(text).toContain(' · worker');
  // Two go out at once only where the worker is quicker than the camera (main.ts room); GitHub's machines track in
  // software at ~330 ms a frame.
  test.skip(work > 20 || tracking + move > 0.85 * (1000 / camera), `tracking ${tracking} + move ${move} ms, work ${work} ms a frame: the worker is not quicker than the camera here`);
  expect(trip).toBeGreaterThan(40); // (the answers were held)
  expect(fps).toBeGreaterThanOrEqual(0.85 * Math.min(camera, 2000 / trip)); // one at a time: 1000 / trip
});

// The hair and person masks are made in a second worker, so their run holds no tracked picture back. In the tracking
// worker it did: 70–100 ms on the owner's iPhone, and every 12th picture stood 117–150 ms where the others stood 50
// (their screen recording, Dec 2026: "still a little shaky"). Here whichever worker made the masks stays busy for
// 300 ms before it answers with them, and says when: across a run no picture stands much longer than pictures do, and
// the masks are still used. (Held behind the masks, one stood ~370 ms; with a fix that left one held 150 ms, ~190.)
// The hair model's first download is lost, as on a weak connection: asked once more, it stays in the second worker.
test('a slow hair and person run holds no picture back, and its masks are still used', async ({ page }) => {
  let fetched = 0;
  await page.route('**/hair_segmenter.tflite', (route) => (fetched++ ? route.continue() : route.abort()));
  await patchWorker(page, `{const p=self.postMessage.bind(self),said=new BroadcastChannel('held');self.postMessage=(m,o)=>{if(m.hair){const from=Date.now();while(Date.now()-from<300);said.postMessage([from,Date.now()]);}p(m,o);};}`);
  // When each picture is shown: the page draws the one its worker sends back (an ImageBitmap) into a canvas.
  type Seen = { shown: number[]; held: [from: number, to: number][] };
  await page.addInitScript(() => {
    const seen: Seen = ((window as unknown as { seen: Seen }).seen = { shown: [], held: [] });
    new BroadcastChannel('held').onmessage = (e) => seen.held.push(e.data);
    const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) {
      if (a[0] instanceof ImageBitmap) seen.shown.push(Date.now());
      draw.apply(this, a);
    };
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: Seen }).seen);
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(async () => (await seen()).held.length > 0 || (await noMasks(page)), { timeout: 60_000 }).toBe(true); // the models are in: masks are made
  // Two stats windows (ten runs or so on a phone), and at least three runs with a window that has masks in it (a run
  // every 12th picture: 0.4 s on a phone, 3 s on CI's machine at 4 pictures a second)
  const from = Date.now();
  let text = '';
  await expect.poll(async () => {
    text = (await page.locator('#stats').textContent()) ?? '';
    const runs = (await seen()).held.length > 2 && Date.now() - from > 4500;
    return (runs && Number(text.match(/hair ([\d.]+)\)/)?.[1]) > 0) || /level [234]/.test(text);
  }, { timeout: 30_000 }).toBe(true);
  test.skip(/level [234]/.test(text), 'too slow a machine: the quality is down, and no masks are made');
  const { shown, held } = await seen();
  const since = shown.filter((t) => t > held[0][0]);
  const pace = (since.length - 1) / (since.at(-1)! - since[0]); // pictures a ms, since the first run
  const stood = shown.slice(1).map((t, i) => [shown[i], t]); // [shown, the next shown]
  const longest = held.map(([from, to]) => Math.max(...stood.map(([a, b]) => (b > from && a < to ? b - a : 0)))); // across each run
  const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const usual = mid(stood.map(([a, b]) => b - a));
  console.log(`${(1000 * pace).toFixed(1)} pictures a second; a picture stood ${usual} ms (median); the longest across each of ${held.length} mask runs of 300 ms: ${longest.join(' ')} ms\n${text}`);
  expect(text).toContain(' · worker');
  expect(held.length).toBeGreaterThan(2);
  expect(fetched).toBe(2); // (lost, then had)
  expect(Number(text.match(/hair ([\d.]+)\)/)?.[1])).toBeGreaterThan(0); // (masks came in the window read, and went onto the scene)
  // The median run, so one noisy run on a loaded machine is not the change's.
  expect(mid(longest)).toBeLessThan(2.5 * usual);
});

// An iPhone shopper switches apps while a mask run is out: the phone suspends the page and its workers, and the run's
// answer comes once the page is back, over 5 s after it was asked. Given up as a hung worker, the tracking worker made
// the masks again, and a picture stood behind each run (review, Dec 2026). Here the second worker's first masks come
// 6 s late, the page hidden for half a second meanwhile: it keeps making them.
test('masks late across a hidden page: the second worker keeps making them', async ({ page }) => {
  await patchWorker(page, '', `{let n=0;const p=self.postMessage.bind(self),said=new BroadcastChannel('masks');self.postMessage=(m,o)=>'ms' in m?(said.postMessage(++n),n===1?setTimeout(()=>p(m,o),6000):p(m,o)):p(m,o);}`);
  await page.addInitScript(() => {
    let hidden = false;
    Object.defineProperty(Document.prototype, 'hidden', { get: () => hidden });
    const hide = (h: boolean) => ((hidden = h), document.dispatchEvent(new Event('visibilitychange')));
    const w = window as unknown as { masks: number };
    w.masks = 0;
    new BroadcastChannel('masks').onmessage = ({ data }) => {
      w.masks = data;
      if (data === 1) (hide(true), setTimeout(() => hide(false), 500));
    };
  });
  const masks = () => page.evaluate(() => (window as unknown as { masks: number }).masks);
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(async () => (await masks()) > 0 || (await noMasks(page)), { timeout: 60_000 }).toBe(true);
  test.skip(await noMasks(page), 'too slow a machine: the quality is down, and no masks are made');
  // (given up at 5 s, it made none again; on CI's machine, at 4 pictures a second, the quality can go down meanwhile)
  await expect.poll(async () => (await masks()) > 1 || (await noMasks(page)), { timeout: 15_000 }).toBe(true);
  test.skip((await masks()) === 1, 'too slow a machine: the quality went down, and no masks are made');
});

// The second worker can't start (here its script fails): the camera still starts, and the tracking worker makes the
// masks, as it did before there was a second. (Told the mode while it was starting, its failure failed the camera's.)
test('without the second worker the tracking worker makes the masks', async ({ page }) => {
  let asked = 0;
  await page.route(/track\.worker.*\.js/, (route) => (++asked === 2 ? route.fulfill({ contentType: 'text/javascript', body: `throw new Error('no second worker')` }) : route.continue()));
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect.poll(async () => Number((await stats.textContent())?.match(/hair ([\d.]+)\)/)?.[1]) > 0 || (await noMasks(page)), { timeout: 60_000 }).toBe(true);
  test.skip(await noMasks(page), 'too slow a machine: the quality is down, and no masks are made');
  expect(await stats.textContent()).toContain(' · worker');
  expect(asked).toBe(2);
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

/** As in Safari, which doesn't know the media query of index.html's early start (main.ts getRuntime): here one that no browser knows. */
const asSafari = (page: Page) =>
  page.route((u) => u.pathname === '/', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()).replace(/media="[^"]*transparency[^"]*"/g, 'media="(unknown)"') });
  });
/** The page's own first fetch of such a file is lost: nothing began it earlier. */
const loseFetch = async (page: Page, file: string) => {
  await asSafari(page);
  await page.addInitScript((file) => {
    const get = window.fetch;
    let n = 0;
    window.fetch = (a, b) => (String(a).endsWith(file) && !n++ ? Promise.reject(new TypeError('Failed to fetch')) : get(a, b));
  }, file);
};
/** The first request for it is lost. */
const once = (page: Page, url: string | RegExp, counts = (_: Request) => true) => {
  let n = 0;
  return page.route(url, (route) => (!counts(route.request()) || n++ ? route.fallback() : route.abort()));
};

// One download lost at the start is no worker that can't track: it was taken for one, and the whole visit then tracked on
// the page's own thread (15 pictures a second on the owner's iPhone, not 25: review, Dec 2026). Only that thread asks for
// MediaPipe's page copy (main.ts tasks); the hair models are asked for once the tracker is in, wherever it runs.
for (const [what, lose] of [
  ['the face model', (page: Page) => loseFetch(page, '.task')],
  ['the runtime', (page: Page) => loseFetch(page, '.wasm')],
  ["the runtime's loader", (page: Page) => once(page, '**/vision_wasm_internal.js', (r) => r.resourceType() !== 'fetch')], // (the worker's: the page fetches it ahead, main.ts)
  ["the worker's script", (page: Page) => once(page, /track\.worker.*\.js/)],
] as [string, (page: Page) => Promise<unknown>][])
  test(`${what} lost once at the start: asked for again, and tracking stays in the worker`, async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    await lose(page);
    await page.goto('/?delegate=CPU');
    await expect.poll(() => asked.some((u) => u.includes('hair_segmenter')), { timeout: 60_000 }).toBe(true);
    expect(asked.filter((u) => /vision_bundle/.test(u))).toEqual([]);
  });

// Glasses need three models, each on a runtime of its own: compiled for each, they held some 65 MB more than one that is compiled
// once and all start from (src/runtime.ts; review, Dec 2026). Where that can't be, each has its own way, as before.
for (const [how, runtime, hook, start] of [
  ['all start from one runtime', 'shared', 'instantiateWasm', 'f(a,b)'],
  ['a loader without the hook fetches its own', 'own', 'gone', 'f(a,b)'],
  ["one that doesn't start is fetched again", 'own', 'instantiateWasm', "(how==='shared'?Promise.reject(new Error('no memory')):f(a,b))"],
  // The whole page stopped there as the second model started from the first's (iOS 17.4, 27 Dec 2026); one download still does for all.
  ['Safari before 18: each its own', 'own', 'instantiateWasm', 'f(a,b)'],
] as const)
  test(`the tracker and the hair models: ${how}`, async ({ page }) => {
    await patchWorker(page, `{const said=new BroadcastChannel('runtime');for(const k of ['compileStreaming','instantiate','instantiateStreaming']){const f=WebAssembly[k];WebAssembly[k]=(a,b)=>{const how=k==='compileStreaming'?'compiled':a instanceof WebAssembly.Module?'shared':'own';said.postMessage(how);return ${start};};}}`);
    const loader = (await (await page.request.get('/mediapipe/1.2.2/vision_wasm_internal.js')).text()).replaceAll('"instantiateWasm"', `"${hook}"`);
    await page.route('**/vision_wasm_internal.js', (route) => route.fulfill({ contentType: 'text/javascript', body: loader }));
    const asked: string[] = [], old = how.startsWith('Safari');
    page.on('request', (r) => asked.push(r.url()));
    if (old) await asSafari(page), await page.addInitScript(() => void delete (URL as { parse?: unknown }).parse);
    await page.addInitScript(() => {
      const made: string[] = ((window as unknown as { made: string[] }).made = []);
      new BroadcastChannel('runtime').onmessage = (e) => made.push(e.data);
    });
    await page.goto('/?delegate=CPU'); // opens on glasses
    const made = () => page.evaluate(() => (window as unknown as { made: string[] }).made);
    await expect.poll(async () => (await made()).filter((m) => m === runtime).length, { timeout: 60_000 }).toBeGreaterThan(2);
    if (runtime === 'shared') expect(await made()).toEqual(['compiled', 'shared', 'shared', 'shared']);
    if (old) expect([await made(), asked.filter((u) => u.startsWith('http') && u.endsWith('.wasm')).length]).toEqual([['own', 'own', 'own'], 1]);
    expect(asked.filter((u) => /vision_bundle/.test(u))).toEqual([]); // (in the workers, not on the page's own thread)
  });

// Graphics made in software (a laptop with hardware acceleration off): the face model on them gave its first picture after 14
// to 33 s, on the processor after 5 (review, Dec 2026).
test('with software graphics the tracker starts on the processor', async ({ page }) => {
  await patchWorker(page, `{const get=WebGL2RenderingContext.prototype.getParameter;WebGL2RenderingContext.prototype.getParameter=function(p){return p===0x9246?'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)':get.call(this,p);};
const said=new BroadcastChannel('delegate'),p=self.postMessage.bind(self);self.postMessage=(m,o)=>('delegate' in m&&said.postMessage(m.delegate),p(m,o));}`);
  await page.addInitScript(() => (new BroadcastChannel('delegate').onmessage = (e) => ((window as unknown as { on: string }).on = e.data)));
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => (window as unknown as { on?: string }).on), { timeout: 60_000 }).toBe('CPU');
});

// A tracking worker that stops answering: the last picture stood for good, with nothing said (review, Dec 2026). Here its
// first picture takes 13 s, as a slow phone's first look at a face may (left alone), it goes on for a few seconds, then
// says no more: the page's own thread takes over.
test('a tracking worker that falls silent is given up, and one that is slow to begin is not', async ({ page }) => {
  test.setTimeout(240_000);
  await patchWorker(page, `{let first=0;const p=self.postMessage.bind(self);self.postMessage=(m,o)=>{if(!m.image)return p(m,o);const now=Date.now();if(!first)return(first=now),setTimeout(()=>p(m,o),13000);if(now-first<21000)p(m,o);};}`);
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText(' · worker', { timeout: 90_000 });
  await expect(stats).toContainText(' · main', { timeout: 90_000 });
  await expect(page.locator('#message')).toBeHidden();
  await expect(stats).toContainText('PD ', { timeout: 60_000 }); // and it goes on
});

/** The page's one-second clock (main.ts), five times as fast. */
const quickClock = (page: Page) =>
  page.addInitScript(() => {
    const every = window.setInterval as (f: () => void, ms: number) => number;
    window.setInterval = ((f: () => void, ms: number) => every(f, ms === 1000 ? 200 : ms)) as typeof setInterval;
  });

test('a worker that never gets ready is given up too, but not while its runtime is still coming down', async ({ page }) => {
  const own: string[] = []; // the page's own copy of MediaPipe, asked for
  page.on('request', (r) => /vision_bundle/.test(r.url()) && own.push(r.url()));
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/vision_wasm_internal.wasm', async (route) => (await held, route.continue()));
  await patchWorker(page, `{const p=self.postMessage.bind(self);self.postMessage=(m,o)=>'delegate' in m||p(m,o);}`);
  await quickClock(page);
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await page.waitForTimeout(12_000); // a minute, by that clock
  expect(own).toEqual([]);
  await expect(page.locator('#prompt')).toContainText('Getting the try-on ready');
  release();
  await expect(page.locator('#frames')).toBeVisible({ timeout: 90_000 }); // live, on the page's own thread
  expect(own).toHaveLength(1);
});

test('a photo whose worker falls silent is looked at again on the page\'s own thread', async ({ page }) => {
  await patchWorker(page, `{const p=self.postMessage.bind(self);self.postMessage=(m,o)=>m.image||p(m,o);}`);
  await quickClock(page);
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#prompt')).toHaveText('Finding your face…', { timeout: 60_000 });
  await expect(page.locator('#fit')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#prompt')).toBeHidden();
  await expect(page.locator('#message')).toBeHidden();
});
