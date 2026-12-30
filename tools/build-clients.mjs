// After `vite build`: one page, catalogue and embedding rule per client, from data/clients/<id>.json.
//   dist/c/<id>/index.html     the try-on (same app; it reads the client id from the path), its consent screen this client's,
//                              its colour in the page, there from the first paint
//   dist/c/<id>/<lang>/        the same page in another language: the client's start screen ("consent"), the try-on's own
//                              words (src/words/<lang>.json) and the shop's product names (data/clients/names/<id>.<lang>.json)
//   dist/c/<id>/catalog.json   public catalogue, fetched by the page and by sdk.js on the client's site
//   dist/c/<id>/textures.json  the client's own lens textures (newest version of each), lash strips and frames, listed in
//                              their shop's admin
//   dist/c/<id>/library.json   the same as a catalogue, for /c/<id>/?library: the shop's staff see each on a face before
//                              they publish it (src/catalog.ts)
// A shop that manages its own lenses ("contactsFrom" in its file, e.g. PRIMZEE Admin) sends {version, contacts, lashes?, frames?, makeup?}:
//   - a Publish run (publish.yml) carries the list in its request (VTO_PUBLISH_CLIENT/_VERSION/_CONTACTS/…);
//   - or the shop serves it at `contactsUrl`, read at every build (needs a public address);
//   - otherwise a deploy (VTO_DEPLOY=1) keeps the lenses the live try-on serves now, and other builds (CI, tests)
//     leave them out. A Publish run whose list is unusable fails, and the live try-on stays as it was. A new shop that has
//     not published yet has none: its page goes live empty, with the list its admin picks from (textures.json).
// data/clients/<id>.local.json (git-ignored) overrides fields for a shop on a laptop, e.g.
// {"origins": ["http://localhost:3000"], "contactsUrl": "http://127.0.0.1:8000/…"}; deploys ignore it.
//   dist/_redirects            a shop's older pictures, cleared away since, to the newest
//   dist/_headers              + `frame-ancestors <client origins>` for /c/<id>/*, so only their sites can embed it (and a
//                              page on the developer's own computer: src/bridge.ts, public/v1/sdk.js), and a rule for each
//                              script and stylesheet
// ponytail: static _headers allow 100 rules (~80 clients); past that, a ~20-line Worker sets the header instead.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getBounds, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { folder, onModel, onNewest, own as listed, unnamed } from './frame-library.mjs';
import { known, wrong, wrongLook } from './makeup-list.mjs';

const TINTS = ['clear', 'grey', 'brown', 'green', 'mirror'];
const CSP = (ancestors, style = '') =>
  `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'${style && ` 'sha256-${createHash('sha256').update(style).digest('base64')}'`}; img-src 'self' blob: data:; ` +
  `media-src 'self' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; ` +
  `frame-ancestors ${ancestors}`;

const problems = [], notes = []; // notes: said, but the build goes on
const check = (ok, msg) => ok || problems.push(msg);
const luminance = (hex) => // WCAG relative luminance of #rrggbb
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .reduce((l, c, k) => l + [0.2126, 0.7152, 0.0722][k] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), 0);
const origin = /^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/; // https only (localhost for dev)
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
const RTL = ['ar', 'fa', 'he', 'ur'];

// A client's own start screen in one language (its file's "consent"): title, lead, terms with a link to its privacy
// policy, and Agree / Maybe Later (closes the try-on), in place of the camera tips, "Use a photo instead" and the
// download size. Written into the page, so it is there from the first paint.
function startScreen(html, lang, t, where, words = {}) {
  check(/^[a-z]{2}$/.test(lang), `${where}: languages are two-letter codes (en, ar)`);
  for (const k of ['title', 'lead', 'agree', 'later']) check(typeof t?.[k] === 'string' && t[k], `${where}: ${k} is required`);
  check(/^[^{}]*\{[^{}]+\}[^{}]*$/.test(t?.terms ?? ''), `${where}: terms must mark the privacy link once, as {Privacy Policy}`);
  check(/^https:\/\/\S+$/.test(t?.privacy ?? ''), `${where}: privacy must be an https:// address`);
  if (problems.length) return html;
  const terms = esc(t.terms).replace(/\{(.+)\}/, `<a href="${esc(t.privacy)}" target="_blank" rel="noopener">$1</a>`);
  const w = (text) => esc(words[text] ?? text); // (as inLanguage left it)
  return [
    ['<section id="consent" class="screen">', `<section id="consent" class="screen" lang="${lang}" dir="${RTL.includes(lang) ? 'rtl' : 'ltr'}">`],
    [`<h2>${w('See it on you')}</h2>`, `<h2>${esc(t.title)}</h2>\n        <p class="lead">${esc(t.lead)}</p>`],
    ['<ul class="points">', '<ul class="points" hidden>'],
    ['</ul>', `</ul>\n        <p class="terms small">${terms}</p>`],
    [`>${w('Start camera')}</button>`, `>${esc(t.agree)}</button>`],
    ['<button id="photo-instead" class="ghost" disabled>', '<button id="photo-instead" class="ghost" disabled hidden>'],
    [`<button id="later" class="ghost" disabled hidden>${w('Maybe Later')}</button>`, `<label class="early"><input type="radio" name="early" value="later" autocomplete="off" hidden /><button id="later" class="ghost" disabled>${esc(t.later)}</button></label>`],
    ['<p id="size" class="small">', '<p id="size" class="small" hidden>'],
  ].reduce((page, [from, to]) => {
    check(page.split(from).length === 2, `dist/index.html: "${from}" not found once (${where})`);
    return page.replace(from, to);
  }, html);
}

// The page in another language: its own texts and labels from src/words/<lang>.json, and those the app says (src/words.ts)
// with the shop's product names as data beside it. A text of index.html without a translation fails the build.
function inLanguage(html, lang, words, names, where) {
  const said = (text) => {
    check(words[text], `${where}: "${text}" has no translation in src/words/${lang}.json`);
    return esc(words[text] ?? text);
  };
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>([^<>]*[A-Za-z][^<>]*)</g, (_, text) => `>${text.replace(/\S(.*\S)?/s, said)}<`)
    .replace(/ (aria-label|title|alt|placeholder)="([^"]+)"/g, (_, name, text) => ` ${name}="${said(text)}"`)
    .replace('<p id="name">', '<p id="name" dir="auto">') // (a name left in English is cut at its own end)
    .replace('<html lang="en">', `<html lang="${lang}" dir="${RTL.includes(lang) ? 'rtl' : 'ltr'}">`)
    .replace('</head>', () => `  <script type="application/json" id="words">${JSON.stringify({ words, names }).replace(/</g, '\\u003c')}</script>\n  </head>`);
}
// A link to the page itself: a chat shows whose it is and a sentence (it said "Virtual try-on" and nothing else). No picture:
// the link to send is one to the shop's page with ?tryon=SKU (public/v1/sdk.js), which has the shop's.
const linked = (html, title, text) =>
  html.replace('</head>', () => `  <meta property="og:title" content="${esc(title)}" />\n    <meta property="og:description" content="${esc(text)}" />\n  </head>`);
const readJson = (file) => existsSync(file) && JSON.parse(readFileSync(file, 'utf8'));

// Which build a shopper or client is on (shown in ?stats, asked for in support): commit and build date.
let version = 'dev';
try {
  version = `${execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()}${execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+' : ''} ${new Date().toISOString().slice(0, 10)}`;
} catch {} // no git (a tarball): 'dev'
writeFileSync('dist/index.html', readFileSync('dist/index.html', 'utf8').replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta name="vto-version" content="${version}" />`));

// catalog.json `warm`: what the try-on needs first, for sdk.js to fetch ahead on the shop's page (public/v1/sdk.js):
// the app script and stylesheet and the runtime, which index.html names, the face model, MediaPipe's loader; `warmFrames`, for clients
// with glasses, adds the hair and person models, fetched only on a page that shows a frame (main.ts loads them only for one).
const preloaded = [...readFileSync('dist/index.html', 'utf8').matchAll(/(?:src|href)="(\/(?:assets|mediapipe)\/[^"]+)"/g)].map((m) => m[1]);
const mp = preloaded.find((f) => f.endsWith('.wasm'))?.replace(/[^/]+$/, '');
const warm = [...preloaded, `${mp}face_landmarker.task`, `${mp}vision_wasm_internal.js`];
const warmFrames = [`${mp}hair_segmenter.tflite`, `${mp}selfie_segmenter.tflite`];
// A wrong address would put a 404 in shoppers' caches for a year (/assets/* and /mediapipe/* are immutable).
for (const f of [...warm, ...warmFrames]) check(mp && existsSync(`dist${f}`), `warm: ${f} is not in dist`);

// Each frame model's own shape, read from its file (Dec 2026: a lost rim, arms standing up as horns and a frame resting
// on its lens tops reached shoppers; tools/photo-to-frame.mjs now refuses those, this catches any model, made anywhere):
// its front within 3 mm of its printed width; at most 6.5 mm above the lenses ("tall": true for a cat-eye); its lens
// tops 6 mm or more above where it rests on the nose (the origin).
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const shaped = new Set();
async function checkShape(f, where) {
  if (shaped.has(f.glb) || !existsSync(`dist${f.glb}`)) return; // once each; a missing file is reported on its own
  shaped.add(f.glb);
  const nodes = (await io.read(`dist${f.glb}`)).getRoot().listNodes();
  const [front, L, R] = ['front', 'lens_L', 'lens_R'].map((n) => nodes.find((x) => x.getName() === n));
  if (!front || !L || !R) return void problems.push(`${where}: the model needs front, lens_L and lens_R`);
  const [box, lensTop] = [getBounds(front), 1000 * Math.max(getBounds(L).max[1], getBounds(R).max[1])];
  const width = 1000 * (box.max[0] - box.min[0]), above = 1000 * box.max[1] - lensTop;
  check(Math.abs(width - f.size?.total) <= 3, `${where}: the model is ${width.toFixed(1)} mm wide, not ${f.size?.total} mm (its rim lost?)`);
  check(f.tall || above <= 6.5, `${where}: the front stands ${above.toFixed(1)} mm above the lenses (arms showing above it? A cat-eye: "tall": true)`);
  check(lensTop >= 6, `${where}: the lens tops are ${lensTop.toFixed(1)} mm above where it rests on the nose (at least 6)`);
}

const deploying = Boolean(process.env.VTO_DEPLOY);
const publishing = process.env.VTO_PUBLISH_CLIENT; // the client whose shop pressed Publish (publish.yml)
const LIVE = process.env.VTO_LIVE_URL ?? 'https://vto.imailcode.workers.dev'; // the deployed try-on (as npm run smoke)
const lensList = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
};
/** Whether the try-on that is live answers at all: then a client it doesn't have is a new one, and nothing is being lost. */
const liveAnswers = () => fetch(`${LIVE}/`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.ok, () => false);
const shopUrl = (u) => { // https, or a shop on this machine
  try {
    const { protocol, hostname } = new URL(u);
    return protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname));
  } catch {
    return false;
  }
};

// Each client's page shows its consent screen right as its shoppers first see it, before catalog.json arrives (main.ts
// then sets the same): its colour, and for lenses only the 7 MB note and no glasses tip.
const app = readFileSync('dist/index.html', 'utf8');
const shelf = ['js', 'css'].map((type) => `/assets/${readdirSync('dist/assets').find((f) => f.startsWith('shelf-') && f.endsWith(type))}`);
for (const s of ['</head>', '<link rel="preload"', 'about 8 MB', '<li id="tip-glasses">']) check(app.includes(s), `dist/index.html: "${s}" not found (each client's page)`);

// noindex: a try-on is opened from a shop, never found by a search (every client's is under the same address).
let moved = '';
let rules = `\n/\n  Content-Security-Policy: ${CSP("'self'")}\n  X-Robots-Tag: noindex\n`;
// Scripts and stylesheets are kept for a year, by name: a rule for all of /assets/ kept its "not found" as long, and a
// phone that asked for a new release's script a moment too early had no try-on until the next release.
for (const f of readdirSync('dist/assets')) rules += `\n/assets/${f}\n  Cache-Control: public, max-age=31536000, immutable\n`;
for (const file of readdirSync('data/clients').filter((f) => f.endsWith('.json') && !f.endsWith('.local.json'))) {
  const id = file.slice(0, -5);
  const at = `data/clients/${file}`;
  const local = `data/clients/${id}.local.json`;
  // lashStrips and frameModels: a shop's imported strips and frames (tools/import-lashes.mjs, import-catalog.mjs), from
  // which its published lash styles and frame colours take theirs.
  const { contactsUrl, contactsFrom, consent, lashStrips = [], frameModels = [], ...c } = {
    ...JSON.parse(readFileSync(at, 'utf8')),
    ...(!deploying && existsSync(local) ? JSON.parse(readFileSync(local, 'utf8')) : {}),
  };
  const fetched = Boolean(contactsFrom || contactsUrl); // the shop's lenses: another system's data
  let unpublished = false; // a new shop's, which has sent no list yet
  const onLibrary = (f, glb) => {
    const frame = onModel(frameModels, f, glb);
    if (!frame) console.warn(`${at}: frame ${f.sku} left out: its model is withdrawn (tools/frame-library.mjs)`);
    return frame;
  };
  // Each lash style on one of the shop's imported strips, which brings its shape and its button's picture. Found by
  // folder, as a frame's model is (frame-library.mjs): a strip rebuilt since the shop published (v2) takes over.
  const onStrip = (l) => {
    const strip = lashStrips.find((s) => folder(s.texture) === folder(l.texture));
    return { ...strip, ...listed(l), texture: strip?.texture ?? l.texture };
  };
  // The client's own lens textures, the newest of each.
  const own = `dist/contacts/${id}`;
  const newest = (lens) =>
    readdirSync(`${own}/${lens}`).filter((f) => /^v\d+\.(png|webp)$/.test(f)).sort((a, b) => parseInt(b.slice(1)) - parseInt(a.slice(1)))[0];
  const lenses = (existsSync(own) ? readdirSync(own, { withFileTypes: true }) : []).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    .flatMap((l) => (newest(l) ? [`/contacts/${id}/${l}/${newest(l)}`] : []));
  if (fetched) {
    // Everything below is checked as strictly as a hand-written file, plus the shapes.
    try {
      let body;
      if (publishing === id)
        body = {
          version: Number(process.env.VTO_PUBLISH_VERSION),
          contacts: JSON.parse(process.env.VTO_PUBLISH_CONTACTS ?? 'null'),
          lashes: JSON.parse(process.env.VTO_PUBLISH_LASHES || '[]'),
          frames: JSON.parse(process.env.VTO_PUBLISH_FRAMES || '[]'),
          makeup: JSON.parse(process.env.VTO_PUBLISH_MAKEUP || '[]'),
        };
      else if (!contactsUrl) throw new Error('no list sent (a Publish run carries one)');
      else if (!shopUrl(contactsUrl)) throw new Error(`contactsUrl ${contactsUrl} must be an https:// address`);
      else body = await lensList(contactsUrl);
      const listOf = (items) => Array.isArray(items) && items.every((l) => l && typeof l === 'object');
      const shaped = Number.isInteger(body?.version) && listOf(body.contacts) && listOf(body.lashes ?? []) && listOf(body.frames ?? []) && listOf(body.makeup ?? []);
      if (!shaped) throw new Error('expected {version, contacts: [{sku, name, texture, opacity, group?}, …], lashes?: [{sku, name, texture}, …], frames?: [{sku, name, texture}, …], makeup?: [{sku, name, kind, color, finish, …}, …]}, each with names?: {ar: {name, group?}}');
      c.contacts = body.contacts.map((l) => onNewest(lenses, l));
      c.lashes = (body.lashes ?? []).map(onStrip);
      c.frames = (body.frames ?? []).map((f) => onLibrary(f, f.texture)).filter(Boolean); // texture: the frame's model
      if (body.makeup?.length) {
        if (c.makeup) notes.push(`${at}: the makeup the shop sent is not used: this file has a list of its own`); // (it wins: "makeup": [] there takes it off)
        c.makeup ??= body.makeup.map(known);
      }
      c.contactsVersion = body.version; // the shop's admin compares it with what it published, to say "live"
    } catch (e) {
      const why = `${at}: lenses from ${contactsFrom ?? contactsUrl}: ${e.message}`;
      if (publishing === id) problems.push(why);
      else if (deploying) {
        // A shop outage mustn't block a release, or empty its try-on: keep the lenses live now (checked below).
        try {
          const live = await lensList(`${LIVE}/c/${id}/catalog.json`).catch(async (e) => {
            if (e.status === 404 && (await liveAnswers())) return { id }; // not live yet
            throw e;
          });
          unpublished = live.id === id && live.contactsVersion === undefined;
          c.contacts = Array.isArray(live.contacts) ? live.contacts.map((l) => onNewest(lenses, l)) : [];
          c.lashes = Array.isArray(live.lashes) ? live.lashes.map(onStrip) : [];
          c.frames = Array.isArray(live.frames) ? live.frames.map((f) => onLibrary(f, f.glb)).filter(Boolean) : [];
          c.makeup ??= live.makeup;
          if (Number.isInteger(live.contactsVersion)) c.contactsVersion = live.contactsVersion;
          console.warn(`${why}. ${unpublished ? 'Nothing published yet: its page goes live without products' : `Keeping the ${c.contacts.length} lenses live at ${LIVE}`}.`);
        } catch (e2) {
          problems.push(`${why}; the live list at ${LIVE} couldn't be read either (${e2.message})`);
        }
      } else console.warn(`${why}. Building without its lenses.`);
    }
  }
  check(/^[a-z0-9-]+$/.test(id), `${at}: file name must be lowercase letters, digits and dashes`);
  check(typeof c.name === 'string' && c.name, `${at}: name is required`);
  check(Array.isArray(c.origins) && c.origins.length && c.origins.every((o) => origin.test(o)), `${at}: origins must be https:// origins without paths`);
  check(/^#[0-9a-f]{6}$/i.test(c.brandColor ?? ''), `${at}: brandColor must look like #1a73e8`);
  // It fills "Add to cart" behind white text: WCAG AA needs 4.5:1. For a light brand colour, use a darker shade.
  const contrast = 1.05 / (luminance(c.brandColor ?? '#ffffff') + 0.05);
  check(contrast >= 4.5, `${at}: brandColor ${c.brandColor} is too light for white text (${contrast.toFixed(2)}:1, needs 4.5:1)`);
  check([undefined, 0, 2, 4].includes(c.compare), `${at}: compare (how many pairs of glasses, lenses or lash styles at once at most) must be 0, 2 or 4; without it, 0`);
  // The page and sdk.js read it as a list: a missing one stops the try-on starting (a lenses-only client has []).
  check(Array.isArray(c.frames), `${at}: frames is required ([] for a client with lenses only)`);
  const skus = new Set(); // in small letters: the page finds a product in either case (main.ts sameSku), so of twins only the first
  const taken = (sku) => {
    const s = String(sku).toLowerCase(), was = skus.has(s);
    skus.add(s);
    return was;
  };
  for (const f of c.frames ?? []) {
    const where = `${at} frame ${f.sku}`;
    check(f.sku && !taken(f.sku), `${where}: sku missing or duplicated`);
    check(existsSync(`dist${f.glb}`) && /\/v\d+\.glb$/.test(f.glb), `${where}: glb must exist and be versioned (…/v1.glb)`);
    for (const k of ['poster', 'thumb']) check(!f[k] || existsSync(`dist${f[k]}`), `${where}: ${k} file not found`);
    check(['lens', 'bridge', 'temple', 'total'].every((k) => Number.isFinite(f.size?.[k])), `${where}: size needs lens, bridge, temple, total (mm)`);
    check(f.lenses?.length && f.lenses.every((l) => TINTS.includes(l)), `${where}: lenses must be from ${TINTS}`);
    check(f.fit?.offsetCm?.length === 3 && Number.isFinite(f.fit?.tiltDeg), `${where}: fit needs offsetCm [x,y,z] and tiltDeg`);
    if (fetched) {
      check(typeof f.sku === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(f.sku), `${where}: sku must be text: letters, digits and dashes`);
      check(typeof f.name === 'string' && f.name && f.name.length <= 120, `${where}: name must be text, up to 120 characters`);
      // Only this client's own imported frames: a shop can't show another client's glasses.
      check(frameModels.some((m) => m.glb === f.glb), `${where}: texture must be one of ${id}'s frameModels (tools/import-catalog.mjs)`);
    }
  }
  for (const m of frameModels) {
    const where = `${at} frameModels ${m.sku}`;
    check(new RegExp(`^/frames/${id}/[a-z0-9-]+/v\\d+\\.glb$`).test(m.glb) && existsSync(`dist${m.glb}`), `${where}: glb must exist under /frames/${id}/ and be versioned (…/v1.glb)`);
    for (const k of ['poster', 'thumb']) check(m[k] && existsSync(`dist${m[k]}`), `${where}: ${k} file not found (tools/make-posters.mjs)`);
    check(existsSync(`dist${m.glb.replace(/glb$/, 'png')}`), `${where}: no .png beside its .glb: ${c.name}'s admin shows it (tools/make-posters.mjs)`);
  }
  for (const l of c.contacts ?? []) {
    const where = `${at} contact ${l.sku}`;
    check(l.sku && !taken(l.sku), `${where}: sku missing or duplicated`);
    check(existsSync(`dist${l.texture}`) && /\/v\d+\.(png|webp)$/.test(l.texture), `${where}: texture must exist and be versioned (…/v1.png)`);
    check(l.opacity > 0 && l.opacity <= 1, `${where}: opacity must be in (0, 1]`);
    check(l.group === undefined || (typeof l.group === 'string' && l.group && l.group.length <= 120), `${where}: group must be text, up to 120 characters`);
    if (fetched) {
      check(typeof l.sku === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(l.sku), `${where}: sku must be text: letters, digits and dashes`);
      check(typeof l.name === 'string' && l.name.length <= 120, `${where}: name must be text, up to 120 characters`);
      // Only this client's own textures: a shop can't show another client's lenses.
      check(new RegExp(`^/contacts/${id}/[a-z0-9-]+/v\\d+\\.(png|webp)$`).test(l.texture), `${where}: texture must be one of /contacts/${id}/…`);
    }
  }
  for (const l of c.lashes ?? []) {
    const where = `${at} lash ${l.sku}`;
    check(l.sku && !taken(l.sku), `${where}: sku missing or duplicated`);
    check(typeof l.name === 'string' && l.name, `${where}: name is required`);
    check(existsSync(`dist${l.texture}`) && /^\/lashes\/.+\/v\d+\.(png|webp)$/.test(l.texture), `${where}: texture must exist under /lashes/ and be versioned (…/v1.webp)`);
    check(!l.thumb || existsSync(`dist${l.thumb}`), `${where}: thumb file not found`);
    check(l.ratio >= 0.1 && l.ratio <= 0.6, `${where}: ratio (longest worn hair ÷ band, tools/import-lashes.mjs) must be 0.1 to 0.6`);
    check(l.lengthMm === undefined || (l.lengthMm >= 6 && l.lengthMm <= 20), `${where}: lengthMm must be 6 to 20`);
    check(l.worn === undefined || (Array.isArray(l.worn) && l.worn.length > 1 && l.worn.every((v) => v >= 0.1 && v <= 1)), `${where}: worn must be two or more numbers, 0.1 to 1`);
    check(l.curl === undefined || ['J', 'C', 'D'].includes(l.curl), `${where}: curl must be J, C or D`);
    if (fetched) {
      check(typeof l.sku === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(l.sku), `${where}: sku must be text: letters, digits and dashes`);
      check(typeof l.name === 'string' && l.name.length <= 120, `${where}: name must be text, up to 120 characters`);
      // Only this client's own imported strips: a shop can't show another client's lashes.
      check(lashStrips.some((s) => s.texture === l.texture), `${where}: texture must be one of ${id}'s lashStrips (tools/import-lashes.mjs)`);
    }
  }
  for (const m of c.makeup ?? []) {
    const where = `${at} makeup ${m.sku}`;
    check(!taken(m.sku), `${where}: sku duplicated`);
    for (const why of wrong(m)) check(false, `${where}: ${why}`);
  }
  // Whole looks, of those shades. Where the shop publishes them itself, a look goes with the first of its shades that is gone: it must not stop the shop.
  if (c.looks) c.looks = c.looks.filter((l) => {
    const why = wrongLook(l, c.makeup ?? []), where = `${at} look ${l.name}`;
    if (fetched && why.length) return void notes.push(`${where} left out: ${why.join('; ')}`);
    return [[l.sku === undefined || !taken(l.sku), 'sku duplicated'], ...why.map((w) => [false, w])].every(([ok, w]) => check(ok, `${where}: ${w}`));
  });
  for (const s of lashStrips) {
    const where = `${at} lashStrips ${s.sku}`;
    check(new RegExp(`^/lashes/${id}/[a-z0-9-]+/v\\d+\\.(png|webp)$`).test(s.texture) && existsSync(`dist${s.texture}`), `${where}: texture must exist under /lashes/${id}/ and be versioned (…/v1.webp)`);
  }
  // Names in other languages, where the shop's list sends them (a blank one shows the page's own, else the English: catalog.ts).
  for (const p of [...(c.frames ?? []), ...(c.contacts ?? []), ...(c.lashes ?? []), ...(c.makeup ?? []), ...(c.looks ?? [])])
    for (const [lang, n] of Object.entries(p.names ?? {}))
      check(n === null || typeof n === 'object' && [n.name ?? '', n.group ?? '', n.best ?? ''].every((s) => typeof s === 'string' && s.length <= 120), `${at} ${p.sku ?? p.name}: names.${lang} must be {name, group?, best?}, text up to 120 characters`);
  check(skus.size || unpublished || (fetched && !deploying), `${at}: at least one frame, contact lens, lash or shade of makeup`);
  for (const f of [...(c.frames ?? []), ...frameModels.filter((m) => !m.withdrawn)]) await checkShape(f, `${at} frame ${f.sku}`);

  mkdirSync(`dist/c/${id}`, { recursive: true });
  // Its colour in the page itself, allowed by its hash (below): a file of 28 bytes was asked about again on every visit, and
  // nothing was shown before the answer (0.5 s, Dec 2026).
  const colour = `:root { --brand: ${c.brandColor}; }`;
  const finish = (page, title, text) => linked(page, title, text).replace('</head>', `  <style>${colour}</style>\n  </head>`);
  // The product list (4 KB) is asked for with the page, before the tracker's runtime: asked for by the script, behind it, the
  // start screen's picture came 5 s later on slow 4G. With the runtime's media query: Safari would ask for it twice too.
  let html = app.replace(/<link rel="preload" href="[^"]+"([^>]*>)/, `<link rel="preload" href="/c/${id}/catalog.json"$1\n    $&`);
  // Makeup's shelf (src/shelf.ts), which the page asks for once it has that list: beside it, not after it.
  if (c.makeup?.length) html = html.replace('</head>', `  <link rel="modulepreload" href="${shelf[0]}" />\n    <link rel="stylesheet" href="${shelf[1]}" />\n  </head>`);
  if (!c.frames?.length) html = html.replace('about 8 MB', 'about 7 MB').replace('<li id="tip-glasses">', '<li id="tip-glasses" hidden>');
  // The first language is the client's address; each other one is /c/<id>/<lang>/ (sdk.js and apps pick it).
  const languages = Object.keys(consent ?? {});
  const title = (words) => `${words['Virtual try-on'] ?? 'Virtual try-on'} · ${c.name}`;
  if (!languages.length) writeFileSync(`dist/c/${id}/index.html`, finish(html, title({}), 'See it on you'));
  languages.forEach((lang, i) => {
    const dir = `dist/c/${id}${i ? `/${lang}` : ''}`;
    const words = readJson(`src/words/${lang}.json`), names = Object.fromEntries(Object.entries(readJson(`data/clients/names/${id}.${lang}.json`) || {}).map(([sku, n]) => [sku.toUpperCase(), n])); // (words.ts nameOf)
    mkdirSync(dir, { recursive: true });
    const page = words ? inLanguage(html, lang, words, names, `${at} ${lang}`) : html; // (English; or only a start screen in that language)
    writeFileSync(`${dir}/index.html`, finish(startScreen(page, lang, consent[lang], `${at} consent.${lang}`, words || {}), title(words || {}), consent[lang]?.lead));
    const english = words ? unnamed([...(c.frames ?? []), ...(c.contacts ?? []), ...(c.lashes ?? []), ...(c.makeup ?? []), ...(c.looks ?? []).map((l) => ({ ...l, sku: l.sku ?? l.name }))], names, lang) : [];
    if (english.length) notes.push(`${at}: no ${lang} name, shown in English: ${english.join(', ')}. Run node tools/shop-names.mjs ${id} ${lang} <the shop's sitemap>, commit and deploy`);
    if (words) { // sdk.js names its frame by it, and the X it shows until the page has its own
      c.labels = { ...c.labels, [lang]: words['Virtual try-on'] };
      c.closeLabels = { ...c.closeLabels, [lang]: words['Close the try-on'] };
    }
  });
  if (languages.length) c.languages = languages;
  writeFileSync(`dist/c/${id}/catalog.json`, JSON.stringify({ id, ...c, warm: [...warm, ...(c.makeup?.length ? shelf : [])], ...(c.frames?.length && { warmFrames }) }));
  // What the shop's admin can pick from: each lens's newest texture, then its imported lash strips and frames.
  const made = [...lenses, ...lashStrips.map((s) => s.texture), ...frameModels.map((m) => m.glb)], textures = made.filter((t) => !frameModels.some((m) => m.withdrawn && m.glb === t)); // withdrawn: not offered
  if (textures.length) writeFileSync(`dist/c/${id}/textures.json`, JSON.stringify(textures));
  // An older version's picture, cleared away since (docs/operations.md), leads to the newest: the shop's admin keeps the
  // names it published and shows the picture of each (a model's is its .png).
  for (const picture of made.map((t) => t.replace(/\.glb$/, '.png'))) {
    for (let v = picture.match(/v(\d+)\.\w+$/)?.[1] - 1; v > 0; v--) {
      const old = picture.replace(/v\d+(\.\w+)$/, `v${v}$1`);
      if (!existsSync(`dist${old}`)) moved += `${old} ${picture} 302\n`;
    }
  }
  if (fetched) {
    // A lens has no name of its own before its shade is published: its folder's.
    const contacts = lenses.map((texture) => ({ sku: folder(texture).split('/').pop(), name: folder(texture).split('/').pop(), texture, opacity: 0.9, ...c.contacts?.find((l) => l.texture === texture) }));
    writeFileSync(`dist/c/${id}/library.json`, JSON.stringify({ id, ...c, name: `${c.name}: preview for the shop's staff`, frames: frameModels.filter((m) => !m.withdrawn), contacts, lashes: lashStrips }));
  }
  rules += `\n/c/${id}/*\n  Content-Security-Policy: ${CSP(["'self'", ...c.origins, 'http://localhost:*', 'http://127.0.0.1:*'].join(' '), colour)}\n  Access-Control-Allow-Origin: *\n  X-Robots-Tag: noindex\n`;
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
for (const n of notes) console.warn(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}${n}`); // on a Publish run's own page
appendFileSync('dist/_headers', rules);
writeFileSync('dist/_redirects', moved); // ponytail: Cloudflare reads 2,000 lines at most
console.log(`clients: ${readdirSync('dist/c').join(', ')}`);
