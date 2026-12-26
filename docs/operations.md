# Running the try-on in production

## Releasing

1. Commit to `main` and push. GitHub Actions runs the type check, unit tests and browser tests on every push.
2. `npm run deploy` on a developer machine (Node 22 or newer). It runs the unit and browser tests, deploys only if they pass, then runs a smoke test against the live site. Only from a commit that is on GitHub: a shop's Publish builds the commit that is live again.
   - Every `wrangler deploy` first compares the shops' lists with the live ones (`tools/check-live.mjs`). If a shop pressed Publish since the build, it stops: run `VTO_DEPLOY=1 npm run build && npx wrangler deploy` (without `VTO_DEPLOY=1` a build doesn't have the shops' lists).
3. Open `https://<try-on address>/c/<client>/?stats` and check the `build` line shows the new commit.

Models, textures and scripts are cached for a year under versioned names (`v7.glb`, hashed script names). A changed file must get a new name; the build refuses unversioned model paths.

## Rolling back

```sh
npx wrangler deployments list     # find the last good version
npx wrangler rollback <version>   # live within seconds
```

Then fix forward on `main`. Until that fix is released, a shop's Publish is safe: it builds the commit that is live, not `main`.

A rollback also restores that version's client catalogues. If a shop has published since that version, ask them to press Publish again (their admin shows it is not live).

## Adding or changing a client

For the shop's team: [upload-guide.md](upload-guide.md), how to photograph and publish glasses, lenses and lashes for the best result.

1. `data/clients/<id>.json`: name, brand colour, the client's `https://` origins, frames and lenses. The build checks every field.
   - `"compare": 4` gives their shoppers the **Compare** button: up to four lenses on the same face at once; `2`, two at most. Left out, or `0`: no button, and nothing else changes. A Publish keeps it.
2. Frames from a spreadsheet: `node tools/import-catalog.mjs <id> frames.csv` (docs/frame-models.md).
   Coloured lenses from a spreadsheet: `node tools/import-lenses.mjs <id> lenses.csv`, columns `sku,name,image,opacity,worn` (image: the printed pattern straight on, on a plain light background; a file or a link; worn, optional: a close-up of an eye wearing it, for the colours it has there: none of that picture goes into the texture). A client may have only lenses, only frames, or both: the try-on shows only what they have.
   Strip lashes from a spreadsheet: `node tools/import-lashes.mjs <id> lashes.csv --sheet check.png`, columns `sku,name,image,thumb,lengthMm,curl,density`.
   - `image`: one strip on its own, photographed flat, either way up, on a transparent or plain light background (a file or a link). Light paper left between the hairs by a rough cut-out is taken out (the log says so); dark paper can't be, so photograph on a light sheet. That photo is all it takes: the try-on traces its hairs and draws each one in 3D on the face. The sharper the photo, the truer the hairs. `thumb` (optional): a close-up of an eye wearing it, for its button: the eye in the middle, its lashes across the top half, the brow left out. A new close-up later: the same sheet with `--thumbs` remakes only the buttons.
   - `lengthMm` (optional): the longest hair, from the box; without it hairs are drawn in proportion to the band. `curl`: J, C or D (default C). `density` (optional, 0.2 to 1): for a light style whose strip looks much fuller lying flat than worn, the share of its hairs to draw; judge it by its worn close-up (Natural, Classic, Fox Eye 0.45, Cat Eye 0.6, Hybrid 0.75, Wispy 0.3; leave volume styles without one). After a re-import of Natural, set its `ratio` back to 0.19 in the client's file: its photo gives 0.251, which wears it as long as Volume.
   - Open `check.png` before deploying: each photo with its band marked in red (ends in blue), and the straightened strip. A band that stops short of the strip's end means a hair-covered end was missed: re-shoot that photo or accept a shorter band.
   - Lashes are worn alone or with a lens or glasses; the Lashes tab appears only for a client that has them.
3. `npm run deploy`. Send the client docs/integration.md with their id.

The test customer `lashes` ("Lash Studio (test)", `/c/lashes/`) shows 11 sample lash styles with 4 lenses, for testing lashes on real phones. Remove it with its file (and `public/lashes/lashes/`) once a real client has lashes.

Removing a client: delete the file and deploy. Their pages then answer "not set up" and the SDK hides their try-on buttons.

### A shop that manages its own lenses (PRIMZEE)

- **What we keep and what the shop keeps:** the client file keeps `origins`, `brandColor`, `frames`, the start screen's words (`consent`, English and Arabic) and the shop's Arabic product names (`data/clients/names/<id>.ar.json`). Instead of `contacts` it has `contactsFrom` (who manages them). The shop sends each lens's collection (`group`).
- **Who decides what's shown:** the shop's staff choose the texture, opacity and on/off for each shade in their admin. They pick from `/c/<id>/textures.json`.
- **Publish:**
  - Pressing Publish starts `.github/workflows/publish.yml`, using a GitHub token limited to this repository with Actions read and write.
  - The request carries the list (`client`, `version`, `contacts`), so the shop needs no public address. A request is limited to about 65 KB, roughly 400 shades. Past that, the shop serves the list at `contactsUrl` instead.
  - It builds the release that is live (the commit in the live page's `vto-version`), not `main`, and fails if a release goes live meanwhile: press Publish again. New textures, strips and models can be published once they are released.
  - The build checks each lens like a hand-written one. A lens may only use the client's own textures, under `/contacts/<id>/`.
  - The workflow then deploys, with the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
  - The shop's admin shows "Live" once `/c/<id>/catalog.json` has `contactsVersion` equal to what it published.
- **Other deploys** (`npm run deploy`): they keep the lenses the live try-on serves now. CI and test builds leave them out and print a warning. A Publish run with an unusable list fails, and the live try-on stays as it was.
- **New textures:** run `node tools/import-lenses.mjs <id> lenses.csv`, commit and deploy. The shop's admin then lists them. A shade cut again (the next version in its folder) takes over from the one the shop picked, on the next deploy, without a Publish.
- **Lash strips:** as the lens textures: a strip imported again (`import-lashes.mjs` writes the next version and its size and curl in the client's `lashStrips`; its button's picture stays) takes over the style the shop published, on the next deploy, without a Publish.
- **Frames (glasses):** the shop's admin gives each frame colour one of the client's `frameModels`. A rebuilt model (`import-catalog.mjs` writes v2) takes over that colour on the next deploy, without a Publish. A model that doesn't look right: `"withdrawn": true` on its `frameModels` entry and deploy; its colours leave the try-on (and the shop's Try on buttons) until it is rebuilt and the flag removed.
  - Every build checks each model's shape: its front within 3 mm of its printed width, at most 6.5 mm above the lenses (a cat-eye: `"tall": true`), its lens tops 6 mm or more above where it rests on the nose. `photo-to-frame.mjs` refuses a photo that would fail them: a lost rim (rimless: needs a 3D model) or arms showing above the front (hide them in a copy of the photo, in `assets-src/photos/<id>/`, and import that: cut along the front's own top edge, not straight across, or slivers of the arms are traced as rim).
  - A new small picture without a new model: run `make-posters.mjs` on a copy of the model named with the next version (`v3.glb` → `v3.png`), add only the picture and point the frame's `poster` at it. Never write over a published one: browsers keep it for a year.
- **Arabic product names:** a Publish sends English names only, so the Arabic ones come from the repository, by SKU. After the shop adds or renames products, refresh them and deploy; until then a new product shows its English name on the Arabic page. Every build, a Publish run's too (a warning on its page on GitHub), lists the products without one:
  ```sh
  node tools/shop-names.mjs primzee ar https://primzee.com/sitemap.xml   # about 2 minutes: reads the shop's public product pages, one a second
  ```
  - It prints what is new or changed. It stops, with nothing written, if a page has no product it can read (the shop's pages were rebuilt: `namesOf` in `tools/frame-library.mjs`).
  - A lens is named "collection · shade", both in the shop's own words.
  - If the shop's admin starts sending Arabic names, they win and this step ends: each item in `contacts`, `lashes` and `frames` may carry `names: {"ar": {"name": "…", "group": "…"}}` (`group` for lenses). The build refuses any other shape, and text over 120 characters; a blank name counts as none.
- **Testing against a shop on a laptop:**
  - Create `data/clients/<id>.local.json` (git-ignored), for example `{"origins": ["http://localhost:3000"], "contactsUrl": "http://127.0.0.1:8000/api/v1/store/vto/catalog"}`.
  - Then run `npm run build && npx wrangler dev` (Node 22 or newer).
  - Deploys ignore this file.

## Adding a language

The try-on is written in English; `src/words/<lang>.json` says every text in another language, the English text being the key. A client's page in that language is `/c/<id>/<lang>/`.

1. Copy `src/words/ar.json` to `src/words/<lang>.json` and translate the right-hand side. Keep a final "…" (it starts the waiting bar) and the `{…}` places; `npm test` checks both, and that no text is missing.
2. Add the start screen's words in that language to the client's file (`consent.<lang>`). Only the languages in `RTL` (`tools/build-clients.mjs`) run right to left.
3. Product names: `node tools/shop-names.mjs <id> <lang> <the shop's sitemap>`, or the shop sends them (above).
4. Look at every screen in it: tabs and buttons fit at 320 px, and the round strength button holds about 6 letters.

A new text in the app needs its Arabic too: in `src/main.ts` it doesn't compile without (`say`, `fail`, `t`), in `index.html` the build stops, and put on the page any other way `npm test` fails.

## When something is wrong

| Report | First check |
|---|---|
| "The try-on doesn't open on our site" | The client's origin is in their JSON (`origins`), exactly as in the browser's address bar. Their page's own security policy allows frames from our address. |
| "No Try on button" | The SKU on the button matches the catalogue. `https://<address>/c/<id>/catalog.json` loads. |
| "Glasses are missing / wrong size / floating" | Ask for a screenshot of `…/c/<id>/?stats&dots`. The build, camera size, distances and tracking points are on it. |
| "Camera doesn't start" | Inside an app: the WebView grants camera permission (docs/integration.md). On a site: the iframe has `allow="camera"` (the SDK sets it). |
| Everything is down | `npx wrangler deployments list`, then roll back. Cloudflare status: https://www.cloudflarestatus.com |

## What is not monitored

The try-on uploads nothing and calls no third-party service, by design: that is the privacy promise on the consent screen and in the security policy. So there is no error reporting and no usage count today. A failure on shoppers' phones is only known when a client reports it. Options are in docs/plan.md ("Production readiness").

## Limits of the free hosting

- 20,000 files and 25 MB per file (today: 25 files, 21 MB).
- 100 header rules, one per client: about 95 clients. Past that, a small Worker sets the embedding rule.
- No per-client usage numbers (needed for billing by use): also a Worker.
