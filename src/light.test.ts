import { expect, test } from 'vitest';
import { fitLight } from './light';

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
