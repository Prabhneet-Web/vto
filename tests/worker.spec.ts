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
