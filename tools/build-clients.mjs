// After `vite build`: one page, catalogue and embedding rule per client, from data/clients/<id>.json.
//   dist/c/<id>/index.html     the try-on (same app; it reads the client id from the path)
//   dist/c/<id>/catalog.json   public catalogue, fetched by the page and by sdk.js on the client's site
//   dist/_headers              + `frame-ancestors <client origins>` for /c/<id>/*, so only their sites can embed it
// ponytail: static _headers allow 100 rules (~95 clients); past that, a ~20-line Worker sets the header instead.
import { execSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const TINTS = ['clear', 'grey', 'brown', 'green', 'mirror'];
const CSP = (ancestors) =>
  `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; ` +
  `media-src 'self' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; ` +
  `frame-ancestors ${ancestors}`;

const problems = [];
const check = (ok, msg) => ok || problems.push(msg);
const luminance = (hex) => // WCAG relative luminance of #rrggbb
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .reduce((l, c, k) => l + [0.2126, 0.7152, 0.0722][k] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), 0);
const origin = /^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/; // https only (localhost for dev)

// Which build a shopper or client is on (shown in ?stats, asked for in support): commit and build date.
let version = 'dev';
try {
  version = `${execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()}${execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+' : ''} ${new Date().toISOString().slice(0, 10)}`;
} catch {} // no git (a tarball): 'dev'
writeFileSync('dist/index.html', readFileSync('dist/index.html', 'utf8').replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta name="vto-version" content="${version}" />`));

let rules = `\n/\n  Content-Security-Policy: ${CSP("'self'")}\n`;
for (const file of readdirSync('data/clients').filter((f) => f.endsWith('.json'))) {
  const id = file.slice(0, -5);
  const c = JSON.parse(readFileSync(`data/clients/${file}`, 'utf8'));
  const at = `data/clients/${file}`;
  check(/^[a-z0-9-]+$/.test(id), `${at}: file name must be lowercase letters, digits and dashes`);
  check(typeof c.name === 'string' && c.name, `${at}: name is required`);
  check(Array.isArray(c.origins) && c.origins.length && c.origins.every((o) => origin.test(o)), `${at}: origins must be https:// origins without paths`);
  check(/^#[0-9a-f]{6}$/i.test(c.brandColor ?? ''), `${at}: brandColor must look like #1a73e8`);
  // It fills "Add to cart" behind white text: WCAG AA needs 4.5:1. For a light brand colour, use a darker shade.
  const contrast = 1.05 / (luminance(c.brandColor ?? '#ffffff') + 0.05);
  check(contrast >= 4.5, `${at}: brandColor ${c.brandColor} is too light for white text (${contrast.toFixed(2)}:1, needs 4.5:1)`);
  const skus = new Set();
  for (const f of c.frames ?? []) {
    const where = `${at} frame ${f.sku}`;
    check(f.sku && !skus.has(f.sku), `${where}: sku missing or duplicated`);
    skus.add(f.sku);
    check(existsSync(`dist${f.glb}`) && /\/v\d+\.glb$/.test(f.glb), `${where}: glb must exist and be versioned (…/v1.glb)`);
    check(!f.poster || existsSync(`dist${f.poster}`), `${where}: poster file not found`);
    check(['lens', 'bridge', 'temple', 'total'].every((k) => Number.isFinite(f.size?.[k])), `${where}: size needs lens, bridge, temple, total (mm)`);
    check(f.lenses?.length && f.lenses.every((l) => TINTS.includes(l)), `${where}: lenses must be from ${TINTS}`);
    check(f.fit?.offsetCm?.length === 3 && Number.isFinite(f.fit?.tiltDeg), `${where}: fit needs offsetCm [x,y,z] and tiltDeg`);
  }
  for (const l of c.contacts ?? []) {
    const where = `${at} contact ${l.sku}`;
    check(l.sku && !skus.has(l.sku), `${where}: sku missing or duplicated`);
    skus.add(l.sku);
    check(existsSync(`dist${l.texture}`) && /\/v\d+\.(png|webp)$/.test(l.texture), `${where}: texture must exist and be versioned (…/v1.png)`);
    check(l.opacity > 0 && l.opacity <= 1, `${where}: opacity must be in (0, 1]`);
  }
  check(skus.size, `${at}: at least one frame or contact lens`);

  mkdirSync(`dist/c/${id}`, { recursive: true });
  copyFileSync('dist/index.html', `dist/c/${id}/index.html`);
  writeFileSync(`dist/c/${id}/catalog.json`, JSON.stringify({ id, ...c }));
  rules += `\n/c/${id}/*\n  Content-Security-Policy: ${CSP(["'self'", ...c.origins].join(' '))}\n  Access-Control-Allow-Origin: *\n`;
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
appendFileSync('dist/_headers', rules);
console.log(`clients: ${readdirSync('dist/c').join(', ')}`);
