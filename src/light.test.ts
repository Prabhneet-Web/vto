import { expect, test } from 'vitest';
import { backlit, fitLight, FIRST, LASTING, shadeFresh, shadeLook, SKIN } from './light';

test('fitLight: recovers a key light from shading on a face-like cap of normals, despite glare and noise', () => {
  const key = [0.5, 0.45, 0.74].map((v) => v / Math.hypot(0.5, 0.45, 0.74));
  const normals: number[][] = [];
  for (let yaw = -60; yaw <= 60; yaw += 15) for (let pitch = -35; pitch <= 45; pitch += 10) {
    const [a, b] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
    normals.push([Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)]);
  }
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
  const luma = normals.map((n) => 0.15 + 0.25 * (n[0] * key[0] + n[1] * key[1] + n[2] * key[2]) + noise());
  luma[3] = 0.95; // a specular glint on the nose
  luma[17] = 0.02; // a strand of dark hair

  const fit = fitLight(normals, luma)!;
  const cos = fit.dir.reduce((s, v, i) => s + v * key[i], 0);
  expect(Math.acos(cos) * (180 / Math.PI)).toBeLessThan(4);
  expect(fit.directional).toBeCloseTo(0.25 / 0.4, 1);
  expect(fitLight(normals, normals.map(() => 0.3))).toBeUndefined(); // flat light: no direction to find
});

test('backlit: only a face much darker than the picture behind it, never dark skin in good light', () => {
  // A face a third of the picture wide, its skin points inside its outline's box.
  const face = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }));
  [face[127], face[356], face[10], face[152]] = [{ x: 0.35, y: 0.5 }, { x: 0.65, y: 0.5 }, { x: 0.5, y: 0.25 }, { x: 0.5, y: 0.8 }];
  // Skin with its own light and shade (±20%), the hand or shirt below the chin as dark as the face.
  const at = (skin: number, behind: number, window = behind) => backlit(face, (x) => skin * (1 + ((x * 1000) % 5 - 2) / 10), (x, y) => (y + 0.5 > 7.2 ? skin : x < 5 ? window : behind));
  SKIN.forEach((i, j) => (face[i] = i === 10 ? face[i] : { x: 0.4 + 0.2 * (j / SKIN.length), y: 0.3 + 0.4 * ((j * 7) % 11) / 11 }));
  expect(at(60 / 255, 120 / 255, 1)).toBe(1); // a window behind (the photos of 24 Dec 2026)
  expect(at(85 / 255, 125 / 255)).toBe(0); // dark skin in good light,
  expect(at(85 / 255, 90 / 255, 1)).toBe(0); // with a window beside,
  expect(at(75 / 255, 225 / 255)).toBe(0); // before a white wall
  expect(at(165 / 255, 1)).toBe(0); // light skin before a studio's white
  expect(at(60 / 255, 60 / 255)).toBe(0); // a dark room
  expect(at(60 / 255, 20 / 255)).toBe(0); // lit by the screen alone
  const some = at(80 / 255, 120 / 255, 1);
  expect(some).toBeGreaterThan(0);
  expect(some).toBeLessThan(1);
  // Its chin below the picture: only what is in it counts (an unread cell turned the glasses black for good).
  expect(backlit(face.map((p) => ({ x: p.x, y: p.y + 0.3 })), () => 60 / 255, (_, y) => (y < 9 ? 1 : NaN))).toBe(1);
  // It fills the picture: nothing beside it to judge by.
  expect(backlit(face.map((p) => ({ x: (p.x - 0.5) * 3 + 0.5, y: (p.y - 0.5) * 2 + 0.5 })), () => 0.2, () => 1)).toBe(0);
});

// Review, Dec 2026: a window partly in the picture came in and out of what was judged with every sway of the head, and the
// glasses pulsed darker and lighter for as long as the shopper stood there.
test('shadeLook: a head swaying beside a window keeps the light it has; what lasts, and a new face, change it', () => {
  // A white window over the last quarter of the picture, on a dark wall; a face half as wide as it, ±2% of the width in 5 s.
  const cell = (x: number, y: number) => 0.3 + 0.7 * Math.min(1, Math.max(0, x + 1 - 12)) * Math.min(1, Math.max(0, 0.8 * 9 - y));
  const seen = Array.from({ length: 60 }, (_, i) => {
    const cx = 0.5 + 0.02 * Math.sin((2 * Math.PI * i) / 10);
    const face = Array.from({ length: 468 }, () => ({ x: cx, y: 0.48 }));
    [face[127], face[356], face[10], face[152]] = [{ x: cx - 0.25, y: 0.48 }, { x: cx + 0.25, y: 0.48 }, { x: cx, y: 0.25 }, { x: cx, y: 0.71 }];
    return 1 - 0.7 * backlit(face, () => 0.3, cell);
  });
  const changes = (shares: number[]) => shares.filter((v, i) => i && Math.abs(v - shares[i - 1]) > 0.15).length;
  expect(changes(seen)).toBeGreaterThan(5); // (one look alone: it goes to and fro)
  let shade = shadeFresh();
  expect(changes(seen.map((v) => (shade = shadeLook(shade, v)).share).slice(FIRST - 1))).toBe(0);

  shade = shadeLook(shadeFresh(), 0.3);
  expect(shade.share).toBe(0.3); // a new face before a window: at the first look
  expect(shadeLook(shade, 1).share).toBe(1); // (it was the camera's first picture, dark until its exposure settled)
  for (let i = 1; i < FIRST; i++) shade = shadeLook(shade, 0.3);
  for (let i = 1; i < LASTING; i++) expect((shade = shadeLook(shade, 1)).share).toBe(0.3);
  expect(shadeLook(shade, 1).share).toBe(1); // the window has gone for 5 s
});
