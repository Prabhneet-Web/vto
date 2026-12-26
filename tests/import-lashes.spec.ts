import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// The importer makes the picture src/lashes.ts wears (tools/import-lashes.mjs), whole: what it gets wrong shows on every face.
// A drawn cut-out: an arched band, a hair every 1/60 of it, twice as long at the outer end as at the inner one, its upper half
// see-through by half; and as the shop's cut-outs have it, the studio's light paper left between the hairs and past their tips
// (taken for hair, 22 Dec 2026, every strip was a fog). Imported twice, as it is and as a light style ("0.4").
test("a strip lash imported: a solid band, every place's hairs equally tall, their cover a share of the light, a light style thinned", async ({ page }) => {
  const dir = resolve('test-results/import-lashes'), config = `${dir}/data/clients/t.json`;
  mkdirSync(`${dir}/data/clients`, { recursive: true });
  writeFileSync(config, '{"lashes":[]}');
  const strip = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 600 }), g = c.getContext('2d')!;
    const [x, y, r, from, to] = [600, 1000, 800, -2.1, -1.04], line = (a: number, n0: number, n1: number) => {
      g.beginPath();
      g.moveTo(x + (r + n0) * Math.cos(a), y + (r + n0) * Math.sin(a));
      g.lineTo(x + (r + n1) * Math.cos(a), y + (r + n1) * Math.sin(a));
      g.stroke();
    };
    g.strokeStyle = '#e6e0d880';
    for (const [n, wide] of [[24, 28], [185, 30]]) g.lineWidth = wide, g.beginPath(), g.arc(x, y, r + n, from, to), g.stroke(); // paper
    g.strokeStyle = '#111', g.lineWidth = 10;
    g.beginPath(), g.arc(x, y, r + 5, from, to), g.stroke(); // the band
    g.lineWidth = 7;
    for (let i = 1; i < 60; i++) {
      const a = from + ((to - from) * i) / 60, long = 80 + (80 * i) / 60;
      line(a, 5, long / 2);
      g.strokeStyle = '#1118', line(a, long / 2, long), g.strokeStyle = '#111';
    }
    return c.toDataURL().split(',')[1];
  });
  writeFileSync(`${dir}/strip.png`, Buffer.from(strip, 'base64'));
  writeFileSync(`${dir}/l.csv`, 'sku,name,image,layers,ratio\nWHOLE,Whole,strip.png,,\nLIGHT,Light,strip.png,0.4,0.3\n');
  console.log(execFileSync('node', [resolve('tools/import-lashes.mjs'), 't', 'l.csv'], { cwd: dir, encoding: 'utf8' }).trim());
  const { lashes } = JSON.parse(readFileSync(config, 'utf8')) as { lashes: { sku: string; texture: string; ratio: number }[] };
  expect(lashes.map((l) => l.sku)).toEqual(['WHOLE', 'LIGHT']);
  expect(lashes[1].ratio).toBe(0.3); // as given; without one, by the photo: its longest hairs 0.17–0.19 of the band
  expect(lashes[0].ratio).toBeGreaterThan(0.42), expect(lashes[0].ratio).toBeLessThan(0.51);

  const seen = await page.evaluate(async (files) => Promise.all(files.map(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/webp;base64,${b64}`)).blob()), [w, h] = [bmp.width, bmp.height];
    const g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, w, h).data, at = (b: number, v: number) => { // round place b of the band, v up the picture: the cover's most and mean
      const row = Array.from({ length: 41 }, (_, i) => d[4 * (Math.round((1 - v) * (h - 1)) * w + Math.round(((0.15 + b) / 1.35) * w) + i - 20) + 3] / 255);
      return { most: Math.max(...row), least: Math.min(...row), mean: row.reduce((t, a) => t + a, 0) / 41 };
    };
    const top = (b: number) => Array.from({ length: 100 }, (_, i) => 1 - i / 100).find((v) => at(b, v).most > 0.3)!;
    return { size: [w, h], band: [0.1, 0.5, 0.9].map((b) => at(b, 0.03).least), tops: [0.1, 0.5, 0.9].map(top), upper: at(0.5, 0.65).most, lower: at(0.5, 0.2), high: at(0.5, 0.7).mean, past: at(1.17, 0.3).most };
  })), lashes.map((l) => readFileSync(`${dir}/public${l.texture}`).toString('base64')));
  console.log(JSON.stringify(seen));
  const [whole, light] = seen;
  expect(whole.size).toEqual([1024, 256]);
  for (const s of seen) for (const b of s.band) expect(b).toBeGreaterThan(0.95); // no gaps down at the band
  expect(Math.max(...whole.tops) - Math.min(...whole.tops)).toBeLessThan(0.06); // drawn 1:2, all alike here: how long each is worn is src/lashes.ts WORN
  expect(whole.lower.most).toBeGreaterThan(0.95); // hairs…
  expect(whole.lower.least).toBeLessThan(0.05); // …and clear gaps, the paper gone
  expect(whole.upper).toBeGreaterThan(0.7), expect(whole.upper).toBeLessThan(0.9); // half see-through takes 1 − 0.47^2.2 of the light
  expect(light.high / whole.high).toBeLessThan(0.75); // a light style's are thinner
  expect(whole.past).toBe(0);
});
