// Demo coloured-contact textures until clients supply scans of their lens designs. Layout every lens texture
// must follow: the square spans the iris diameter; transparent pupil (centre) and transparent outside the
// limbal ring, so the wearer's own pupil and white of the eye always show. 256 px is plenty (an iris is
// ~20–40 px on screen).
import { mkdirSync, writeFileSync } from 'node:fs';
import { png } from './png.mjs';

const LENSES = {
  hazel: { inner: [196, 138, 58], outer: [112, 132, 64] },
  blue: { inner: [120, 170, 220], outer: [44, 92, 170] },
  green: { inner: [150, 180, 90], outer: [40, 120, 80] },
  grey: { inner: [190, 196, 204], outer: [104, 114, 128] },
  honey: { inner: [226, 170, 70], outer: [160, 100, 34] },
};
const smooth = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a))) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (x - a) / (b - a))));
const hash = (n) => ((Math.sin(n * 127.1) * 43758.5453) % 1 + 1) % 1;

for (const [name, { inner, outer }] of Object.entries(LENSES)) {
  const image = png(256, 256, 4, (u, v) => {
    const dx = u - 0.5, dy = v - 0.5;
    const r = Math.hypot(dx, dy) * 2; // 0 centre … 1 iris edge
    const a = Math.atan2(dy, dx);
    // An iris is ~30–60 px on a phone screen, so fine fibres alone blur into one flat colour (a costume look on real
    // faces): coarse radial streaks (~26 around) carry the structure, fine fibres the texture, and a dark limbal ring
    // the edge. Printed as dots, like real tinted lenses, so the wearer's own iris shows between them.
    const fibre = 0.5 + 0.5 * Math.sin(a * 90 + Math.sin(a * 7) * 3 + r * 6) * Math.sin(a * 37 + hash(Math.floor(a * 40)) * 6);
    const streak = 0.5 + 0.5 * Math.sin(a * 26 + Math.sin(a * 5) * 2 + hash(Math.floor(((a + Math.PI) * 26) / (2 * Math.PI))) * 3);
    const ring = smooth(0.42, 0.62, r); // collarette near the pupil fading to the main colour
    const limbal = smooth(0.8, 0.97, r);
    const shade = (0.68 + 0.16 * fibre + 0.32 * streak) * (1 - 0.6 * limbal);
    const dots = 0.5 + 0.5 * Math.cos(r * Math.PI * 36) * Math.cos(a * 64);
    const rgb = inner.map((c, i) => Math.round(Math.min(255, (c * (1 - ring) + outer[i] * ring) * shade)));
    const alpha = smooth(0.34, 0.44, r) * (1 - smooth(0.97, 1.0, r)) * (0.55 + 0.2 * fibre + 0.25 * dots);
    return [...rgb, Math.round(255 * alpha)];
  });
  mkdirSync(`public/contacts/${name}`, { recursive: true });
  writeFileSync(`public/contacts/${name}/v2.png`, image);
  console.log(`public/contacts/${name}/v2.png ${(image.length / 1024).toFixed(0)} KB`);
}
