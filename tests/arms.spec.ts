import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The owner's iPhone in the shop (Dec 2026: full beard and sideburns, a patka down to the ear's top, phone held low,
// head turned): the near arm stopped a third of the way to the ear with a torn end. A head seen from below shows its
// ear lower than the face outline's ear height says (3.5–4.6 cm on a near-profile clip), and that ear was skipped as
// not seen, so a "covered" from an earlier look held for good while the ear was in plain view; and the covering's
// start was its path's first point, 1.4 cm behind the hinge. Here the synthetic head turned 45° (tools/make-clips.mjs)
// is painted with hair, a dark beard and sideburn along the arm's way back, and an ear low beside the face, and played
// as the camera (as webkit.spec.ts does): first with long hair down over the ear (a covering), then pushed back.
test('an ear seen brings the arm back from a covering, which takes it no nearer than 2 cm behind the hinge', async ({ page }) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/angle_45_0_0.jpg') }));
  await page.addInitScript(() => {
    const paint = (img: HTMLImageElement, ear: boolean) => {
      const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
      [c.width, c.height] = [img.width, img.height];
      g.drawImage(img, 0, 0);
      const head = document.createElement('canvas'), h = head.getContext('2d', { willReadFrequently: true })!;
      [head.width, head.height] = [c.width, c.height];
      const fill = (colour: string, ...e: number[][]) => ((h.fillStyle = colour), e.forEach(([x, y, rx, ry, a = 0]) => (h.beginPath(), h.ellipse(x, y, rx, ry, a, 0, 7), h.fill())));
      h.fillStyle = 'rgb(200,206,212)'; // a pale wall
      h.fillRect(0, 0, c.width, c.height);
      fill('rgb(70,90,120)', [330, 1240, 330, 300]); // shoulders
      h.fillStyle = 'rgb(196,146,112)'; // neck
      h.fillRect(230, 700, 190, 400);
      fill('rgb(46,33,26)', [300, 430, 260, 250], ...(ear ? [] : [[120, 640, 75, 170]])); // hair; long, down over the ear
      if (ear) fill('rgb(212,160,126)', [118, 610, 30, 78, 0.12]), fill('rgb(176,124,96)', [122, 615, 14, 50, 0.12]); // the ear, low
      // all that around the face, which is drawn on a plain dark ground (58, 54, 51)
      const px = g.getImageData(0, 0, c.width, c.height), around = h.getImageData(0, 0, c.width, c.height).data, d = px.data;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set(around.subarray(i, i + 3), i);
      g.putImageData(px, 0, 0);
      g.fillStyle = 'rgb(46,33,26)'; // a dark sideburn and beard on the face's near edge, which the arm crosses
      g.beginPath();
      [[150, 440], [185, 440], [190, 640], [240, 760], [330, 830], [300, 860], [190, 780], [150, 650]].forEach(([x, y]) => g.lineTo(x, y));
      g.fill();
      return c;
    };
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = new Image();
      img.src = '/camera/head.jpg';
      await img.decode();
      const shown = [paint(img, false), paint(img, true)], canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
      [canvas.width, canvas.height] = [img.width, img.height];
      const draw = () => pen.drawImage(shown[Number((window as unknown as { earShown?: boolean }).earShown ?? false)], 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const info = () => page.evaluate(() => (window as unknown as { vtoView?: { coverInfo: string } }).vtoView?.coverInfo ?? '');
  // the hair over the ear: the near arm (the wearer's right) goes inside it, from 2 cm behind the hinge at the nearest
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right inside a covering from [\d.]+ cm/);
  expect(Number((await info()).match(/right inside a covering from ([\d.]+) cm/)![1])).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: 'test-results/arms-covered.png' });
  // the hair pushed back: the ear seen brings the whole arm back (before: "inside a covering" for good)
  await page.evaluate(() => ((window as unknown as { earShown: boolean }).earShown = true));
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right on the ear/);
  await page.screenshot({ path: 'test-results/arms-ear.png' });
});
