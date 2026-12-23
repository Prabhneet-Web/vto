// Renders docs/upload-guide.md's two-page PDF to docs/upload-guide.pdf: node tools/make-upload-guide.mjs
// The example photos come from assets-src (not in Git); without them the figures are left out.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";

import os from "node:os";

const repo = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "..",
);
const out = path.join(repo, "docs/upload-guide.pdf");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "upload-guide-"));
const pick = (dir, re) => {
  try {
    const f = fs.readdirSync(dir).find((n) => re.test(n));
    return f ? "file://" + path.join(dir, f) : "";
  } catch {
    return "";
  }
};
const sharp = createRequire(path.join(repo, "package.json"))("sharp");
const small = async (src, name, w) => {
  if (!fs.existsSync(src)) return "";
  const p = path.join(tmp, name);
  await sharp(src)
    .resize({ width: w })
    .flatten({ background: "#fff" })
    .jpeg({ quality: 85 })
    .toFile(p);
  return "file://" + p;
};
const front = await small(
  path.join(repo, "assets-src/photos/primzee/PRZ-G20-BLACK.png"),
  "front.jpg",
  900,
);
const side = await small(
  path.join(repo, "assets-src/photos/primzee/PRZ-G20-BLACK-side.png"),
  "side.jpg",
  900,
);
const lensDir = path.join(repo, "public/contacts/primzee");
const lens = pick(
  path.join(
    lensDir,
    fs.readdirSync(lensDir).find((d) => /hazel|brown|amber/.test(d)) ?? "",
  ),
  /^v\d+\.(webp|png)$/,
);
const lash = pick(
  path.join(repo, "public/lashes/primzee/classic"),
  /^v\d+\.(webp|png)$/,
);
const lashThumb = pick(
  path.join(repo, "public/lashes/primzee/classic"),
  /^thumb-v\d+\.(webp|png)$/,
);
const img = (src, alt, cls = "") =>
  src ? `<img class="${cls}" src="${src}" alt="${alt}">` : "";

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>PRIMZEE Try-On: adding glasses, lenses and lashes</title>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400..800&family=Playfair+Display:ital,wght@0,500;1,400&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 0; }
  :root { --ink:#0E0E0F; --mute:#5E5A61; --plum:#5A2D4E; --lilac:#E2C3D9; --line:#E6E3E6; --paper:#F6EEF3; }
  * { box-sizing:border-box; }
  body { margin:0; font:400 8.4pt/1.35 Manrope, sans-serif; color:var(--ink); -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .page { width:210mm; height:297mm; display:flex; flex-direction:column; overflow:hidden; page-break-after:always; }
  .page:last-child { page-break-after:auto; }
  header { background:#0A0A0B; color:#fff; padding:8mm 14mm 6mm; }
  .brand { font:500 10pt Playfair Display, serif; letter-spacing:.3em; }
  .brand small { display:block; font:600 6pt Manrope; letter-spacing:.4em; opacity:.7; margin-top:2px; }
  h1 { font:500 20pt/1.05 Playfair Display, serif; margin:3.5mm 0 2mm; }
  h1 em { font-style:italic; font-weight:400; color:var(--lilac); }
  .lede { font-size:9.5pt; color:rgba(255,255,255,.78); max-width:160mm; margin:0; }
  main { padding:5mm 14mm 0; flex:1; }
  h2 { font:700 7pt Manrope; letter-spacing:.22em; text-transform:uppercase; color:var(--plum); margin:0 0 2mm; padding-top:1.5mm; border-top:1px solid var(--line); }
  section { margin-bottom:4mm; }
  .steps { display:grid; grid-template-columns:1fr 1fr 1fr; gap:3mm; margin-bottom:4mm; }
  .step { background:var(--paper); border-radius:2.5mm; padding:2.5mm 3.5mm 3mm; }
  .step .t { display:block; font-size:9pt; margin-bottom:1mm; }
  .step .t::before { content:attr(data-n); display:inline-block; width:5mm; height:5mm; border-radius:50%; background:var(--plum); color:#fff; font:700 7.5pt/5mm Manrope; text-align:center; margin-right:2mm; }
  .cols { display:grid; grid-template-columns:1.15fr .85fr; gap:6mm; }
  ul { margin:0; padding:0; list-style:none; }
  li { padding:0 0 1.1mm 4mm; position:relative; }
  li::before { content:""; position:absolute; left:0; top:1.9mm; width:1.4mm; height:1.4mm; border-radius:50%; background:var(--plum); }
  li b { font-weight:700; }
  table { border-collapse:collapse; width:100%; font-size:7.7pt; }
  th, td { text-align:left; padding:1mm 2mm 1mm 0; border-bottom:1px solid var(--line); vertical-align:top; }
  th { font-weight:700; color:var(--mute); font-size:6.8pt; letter-spacing:.1em; text-transform:uppercase; }
  code { font:500 7.6pt ui-monospace, Menlo, monospace; background:#F2F0F2; padding:0 1mm; border-radius:1mm; }
  .fig { background:#fff; border:1px solid var(--line); border-radius:2.5mm; padding:2.5mm; text-align:center; }
  .fig img { max-width:100%; display:block; margin:0 auto; }
  .fig .front { height:23mm; object-fit:contain; }
  .fig .side { height:9mm; object-fit:contain; margin-top:1mm; }
  .fig small, .cap { display:block; color:var(--mute); font-size:7.2pt; margin-top:1.2mm; }
  .pair { display:grid; grid-template-columns:1fr 1fr; gap:3mm; }
  .pair img { height:22mm; width:100%; object-fit:contain; display:block; background:#fff; border-radius:2mm; }
  .pair .round { object-fit:cover; width:22mm; height:22mm; border-radius:50%; margin:0 auto; background:#3b2a21; }
  .pair .strip { height:12mm; object-fit:contain; }
  .note { background:var(--paper); border-radius:2.5mm; padding:2.5mm 3.5mm; }
  .dev { background:#F2F0F2; border-radius:2.5mm; padding:2.5mm 3.5mm; font-size:7.8pt; }
  .dev code { background:none; padding:0; }
  footer { padding:3mm 14mm 6mm; font-size:7pt; color:var(--mute); display:flex; justify-content:space-between; border-top:1px solid var(--line); }
</style></head>
<body>

<div class="page">
  <header>
    <div class="brand">PRIMZEE<small>TRY-ON</small></div>
    <h1>Adding glasses, lenses and lashes, <em>for the best result</em></h1>
    <p class="lede">Every product in the try-on is built from one photo. It can only look as good as that photo, so most of this guide is about the photo.</p>
  </header>
  <main>
    <div class="steps">
      <div class="step"><b class="t" data-n="1">Photograph</b>One photo per frame colour, lens shade or lash style, as described below. List the details in a spreadsheet, one row each, and send photos and sheet to the developer.</div>
      <div class="step"><b class="t" data-n="2">Developer imports</b>A frame is built in 3D at its true size, a lens pattern is cut out, a lash strip is straightened. Each is checked on a face and deployed. New items then appear in Admin's lists.</div>
      <div class="step"><b class="t" data-n="3">Publish in Admin</b><b>Catalog → Try-on.</b> Give each product its frame, lens image or lash strip, turn on its <b>Try on button</b>, press <b>Publish to try-on</b>. Live in a minute or two, when the page says <i>Live: the try-on shows version N</i>.</div>
    </div>
    <p class="cap" style="margin:-2mm 0 4mm"><b>File type: PNG</b> at full resolution, transparent where the product is cut out. JPG only if there is no other option, at the highest quality: compression blurs exactly what the importer traces, thin rims, single hairs and lens dots.</p>

    <section>
      <h2>Glasses: one straight-on front photo per colour</h2>
      <div class="cols">
        <div>
          <ul>
            <li><b>Dead straight on.</b> Camera at lens height, centred on the bridge, from at least 1 m and zoomed in. Both lenses must look the same size. An angled shot builds a lopsided frame.</li>
            <li><b>Arms open and pointing straight back</b>, hidden behind the front. Anything above or beside the rims is traced as frame and shows as a horn on the face.</li>
            <li><b>Plain white seamless background</b>, no floor, shadow or reflection. A transparent PNG cut-out is best. Silver, white, clear or very pale frames: <b>mid-grey background</b>, or parts go missing.</li>
            <li><b>Soft, even light</b>, no glare along the rims. Glare washes the colour out.</li>
            <li><b>At least 2000 px wide</b>, frame filling 70–90% of the width, nothing touching the edges. Web thumbnails come out blurry and thin.</li>
            <li><b>Optical frames with clear demo lenses or none; sunglasses with their real lenses.</b> The lens colour is read from the photo.</li>
            <li><b>No logos, text, watermarks, props or hands</b>, except the maker's name printed on a sunglass lens: it is kept and shows on the face (you must have the right to show the brand). Nose pads may stay on: on metal and browline frames they are left out automatically.</li>
            <li><b>Side photo, recommended:</b> one arm from the outside, fully open, hinge on the left, same background. It gives the arm its real shape and colours.</li>
          </ul>
        </div>
        <div>
          <div class="fig">
            ${img(front, "A good front photo", "front")}
            ${img(side, "A good side photo", "side")}
            <small>A good pair: front dead straight on, arms hidden; the arm flat, hinge on the left.</small>
          </div>
          <table style="margin-top:3mm">
            <tr><th>Column</th><th>Example</th><th>Notes</th></tr>
            <tr><td><code>sku</code></td><td><code>PRZ-G46-GOLD</code></td><td>One per colour. A metal frame's SKU ends with its metal (<code>-GOLD</code>, <code>-ROSE-GOLD</code>, <code>-SILVER</code>, <code>-GUNMETAL</code>): it is drawn in that polished metal.</td></tr>
            <tr><td><code>name</code></td><td>Matte Black Square</td><td>As shoppers read it.</td></tr>
            <tr><td><code>size</code></td><td><code>52-18-145</code></td><td>Printed inside the arm: lens, bridge, arm in mm. Powers the fit badge (kids' vs adult). Without it, no badge.</td></tr>
            <tr><td><code>material</code></td><td>acetate / metal / browline</td><td>Browline = acetate brow over a metal wire rim.</td></tr>
            <tr><td><code>photo</code>, <code>side</code></td><td>file or link</td><td>The front photo; the arm photo (optional).</td></tr>
          </table>
          <span class="cap">Also say which lens colours a shopper may choose: clear, grey, brown, green or mirror.</span>
        </div>
      </div>
    </section>

    <section>
      <h2>Frames a photo can't build: ask the maker for the 3D file (STEP, OBJ, FBX or GLB)</h2>
      <div class="note"><b>Rimless, semi-rimless and very thin wire frames</b> (no rim to trace) · <b>dark sunglasses in a black frame</b> (lens and rim merge) · <b>wrap-around sports frames</b> (the curve doesn't show) · <b>gradient lenses</b> (come out as one flat tint). Makers design every frame in 3D and usually share the file for free.</div>
    </section>
  </main>
  <footer><span>PRIMZEE Try-On · upload guide</span><span>Page 1 of 2</span></footer>
</div>

<div class="page">
  <main style="padding-top:9mm">
    <section>
      <h2>Coloured contact lenses: one photo per shade</h2>
      <div class="cols">
        <div>
          <p style="margin:0 0 2mm">The try-on lays the lens's printed pattern over the shopper's iris, keeping every printed dot's colour and letting the pupil show through.</p>
          <ul>
            <li><b>The printed pattern on its own, seen straight on.</b> A true circle, not an oval: a lens shot at an angle is refused.</li>
            <li><b>Plain white or light background.</b> No case, blister pack, fingers or eye.</li>
            <li><b>Sharp, even light</b>, no reflections on the lens.</li>
            <li><b>At least 600 px across the lens.</b></li>
            <li><b>A clear middle:</b> the shopper's own pupil shows there.</li>
            <li><b>Also a close-up of an eye wearing it</b>, if there is one: the try-on takes its colours, not its picture.</li>
          </ul>
          <span class="cap">Details: <code>sku</code>, <code>name</code>, <code>image</code>, optional <code>opacity</code> (0–1, changeable later in Admin) and <code>worn</code> (the close-up).</span>
        </div>
        <div>
          <div class="pair">
            <div class="fig">${img(lens, "A lens pattern on its own", "round")}<small>The pattern alone, straight on</small></div>
            <div class="note" style="font-size:7.8pt"><b>In Admin → Lenses:</b> choose each shade's <b>Lens image</b>. Set <b>Colour strength</b>: natural shades about 80–90%, bold shades 100%. Turn on its Try on button, then <b>Publish</b>.</div>
          </div>
        </div>
      </div>
    </section>

    <section>
      <h2>Strip eyelashes: one photo per style</h2>
      <div class="cols">
        <div>
          <p style="margin:0 0 2mm">The try-on traces each hair of the strip and draws it in 3D along the lash line, following blinks and head turns.</p>
          <ul>
            <li><b>One strip on its own, flat.</b> Either way up. The whole strip in the picture, both ends, band in one piece.</li>
            <li><b>Transparent or plain light background.</b> One strip per picture.</li>
            <li><b>Sharp enough to see single hairs.</b> The sharper the photo, the truer the hairs.</li>
            <li><b>Not on an eye.</b></li>
            <li><b>Button picture, recommended:</b> a close-up of an eye wearing the style, eye in the middle, lashes across the top half, eyebrow left out.</li>
          </ul>
          <span class="cap">Details: <code>sku</code>, <code>name</code>, <code>image</code>, <code>thumb</code> (the close-up), <code>lengthMm</code> (longest hair, 6–20 mm, from the box), <code>curl</code> (J, C or D).</span>
        </div>
        <div>
          <div class="pair">
            <div class="fig">${img(lash, "A strip on its own", "strip")}<small>The strip alone, flat</small></div>
            <div class="fig">${img(lashThumb, "The button picture", "round")}<small>The button picture</small></div>
          </div>
          <div class="note" style="font-size:7.8pt;margin-top:3mm"><b>In Admin → Lashes:</b> choose each style's <b>Lash strip</b>, turn on its Try on button, <b>Publish</b>.</div>
        </div>
      </div>
    </section>

    <section>
      <h2>After publishing: a two-minute check on the shop</h2>
      <p style="margin:0 0 2mm">Open the product, try it on with the camera or a photo, straight on and turned a little to the side.</p>
      <table>
        <tr><th style="width:52%">Check</th><th>If it's wrong</th></tr>
        <tr><td>The glasses sit on the bridge of the nose, lenses over the eyes.</td><td>Tell the developer the SKU: it needs a rebuild.</td></tr>
        <tr><td>Frame colour and shape match the product photo, nothing sticking out.</td><td>A new photo following the rules, or the maker's 3D file.</td></tr>
        <tr><td>The lens colour looks like the product photo.</td><td>Change the Colour strength, or send a sharper lens photo.</td></tr>
        <tr><td>The lashes follow the lash line and the style is the right length.</td><td>Check <code>lengthMm</code>, or send a sharper strip photo.</td></tr>
      </table>
      <div class="note" style="margin-top:3mm"><b>Something looks wrong on the live site?</b> Turn off that product's <b>Try on button</b> and press <b>Publish to try-on</b>. The button leaves the shop within a minute or two while the photo or model is fixed.</div>
    </section>

    <section>
      <h2>For the developer</h2>
      <div class="dev">
        <div><code>node tools/import-catalog.mjs primzee frames.csv</code> &nbsp; glasses</div>
        <div><code>node tools/import-lenses.mjs primzee lenses.csv</code> &nbsp; lenses</div>
        <div><code>node tools/import-lashes.mjs primzee lashes.csv --sheet check.png</code> &nbsp; lashes (check the red band line runs the whole strip)</div>
        <div style="margin-bottom:1.5mm"><code>npm run deploy</code> &nbsp; tests, publishes the library, checks the live site</div>
        Rows that can't be built are listed with the reason and nothing is published for them. Look at each new item on a face before deploying. A rebuilt item gets a new version and replaces the old one; PRIMZEE need not publish again. A frame that looks wrong is marked <code>"withdrawn": true</code> in <code>data/clients/primzee.json</code> and deployed: its buttons hide until it is fixed.
      </div>
    </section>
  </main>
  <footer><span>PRIMZEE Try-On · upload guide · December 2026</span><span>Page 2 of 2</span></footer>
</div>
</body></html>`;

const htmlPath = path.join(tmp, "upload-guide.html");
fs.writeFileSync(htmlPath, html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("file://" + htmlPath, { waitUntil: "networkidle" });
await page.pdf({
  path: out,
  format: "A4",
  printBackground: true,
  preferCSSPageSize: true,
  margin: { top: 0, right: 0, bottom: 0, left: 0 },
});
// A picture of each page, to check the fit.
await browser.close();
fs.rmSync(tmp, { recursive: true });
console.log(
  out,
  [
    front && "front",
    side && "side",
    lens && "lens",
    lash && "lash",
    lashThumb && "thumb",
  ]
    .filter(Boolean)
    .join(" ") || "no example pictures",
);
