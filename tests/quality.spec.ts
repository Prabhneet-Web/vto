import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// A phone that slows as it heats gives up the dearest, least seen work first (main.ts levels). The owner's iPhone
// (20 Dec 2026) walked from 26 to 15 fps within a minute, and its first step halved the picture while the canvas stayed
// at 1.5× and the contact shadow on. Now full quality draws at 1.25× the camera's pixels, and the first step draws at
// 1× without the shadow's pass, the picture whole.
test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3, // a phone's screen: the canvas is drawn past the camera's pixels
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/still.mjpeg')}`],
  },
});

/** WebGL draws per scene render, over a second. */
const drawsPerRender = (page: Page) =>
  page.evaluate(async () => {
    const view = (window as unknown as { vtoView: { render: (now?: number) => void } }).vtoView;
    const P = WebGL2RenderingContext.prototype;
    const [elements, arrays, render] = [P.drawElements, P.drawArrays, view.render];
    let [draws, renders] = [0, 0];
    P.drawElements = function (...a) { draws++; return elements.apply(this, a); };
    P.drawArrays = function (...a) { draws++; return arrays.apply(this, a); };
    view.render = (now) => (renders++, render(now));
    await new Promise((r) => setTimeout(r, 1000));
    [P.drawElements, P.drawArrays, view.render] = [elements, arrays, render];
    return draws / Math.max(renders, 1);
  });

test('a slow phone first draws fewer pixels and no contact shadow, the picture kept whole', async ({ page }) => {
  test.setTimeout(150_000);
  // Replies held this many ms (a slow phone's round trip), changed over a BroadcastChannel.
  const hold = `{let d=0;new BroadcastChannel('late').onmessage=(e)=>(d=e.data);const p=self.postMessage.bind(self);self.postMessage=(m,o)=>d&&m.image?setTimeout(()=>p(m,o),d):p(m,o);}`;
  await page.route(/track\.worker.*\.js/, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: `${hold}\n${await r.text()}` });
  });
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  const canvas = () => page.evaluate(() => { const c = document.querySelector('canvas')!; return `${c.width}×${c.height}`; });
  // GitHub's machines draw in software at ~2 fps: the quality is down before anything is measured.
  test.skip(!/level 0/.test((await stats.textContent()) ?? ''), 'too slow a machine: the quality is down already');
  expect(await stats.textContent()).toMatch(/720×1280 \(asked/); // (the picture whole)
  expect(await canvas()).toBe('900×1600'); // 1.25×; 1.5× (1080×1920) took 5.88 ms of an M1's GPU a picture, 1.25× 4.35
  const full = await drawsPerRender(page);

  await page.evaluate(() => new BroadcastChannel('late').postMessage(120));
  await expect(stats).toContainText('level 1', { timeout: 30_000 });
  await page.waitForTimeout(2500); // a window drawn at it (the step after waits 10 s)
  const text = (await stats.textContent()) ?? '';
  expect(text).toContain('level 1');
  expect(text).toMatch(/720×1280 \(asked/); // still whole: a half-size picture is level 3
  expect(await canvas()).toBe('720×1280'); // the camera's own pixels
  const lite = await drawsPerRender(page);
  console.log(`draws a render: ${full.toFixed(1)} at level 0, ${lite.toFixed(1)} at level 1`);
  expect(lite).toBeLessThan(full - 2); // the shadow map's pass and its two catchers are gone
  expect(await page.locator('#prompt').textContent()).not.toContain('struggling');
});
