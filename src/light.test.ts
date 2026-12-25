import { expect, test } from 'vitest';
import { backlit, fitLight, SKIN } from './light';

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
