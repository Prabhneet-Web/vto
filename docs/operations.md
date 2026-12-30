# Running the try-on in production

## Releasing

1. Commit to `main` and push. GitHub Actions runs the type check, unit tests and browser tests on every push.
2. `npm run deploy` on a developer machine (Node 22 or newer). It runs the unit and browser tests, deploys only if they pass, then runs a smoke test against the live site. Only from a commit that is on GitHub: a shop's Publish builds the commit that is live again.
   - Every `wrangler deploy` first compares the shops' lists with the live ones (`tools/check-live.mjs`). If a shop pressed Publish since the build, it stops: run `VTO_DEPLOY=1 npm run build && npx wrangler deploy` (without `VTO_DEPLOY=1` a build doesn't have the shops' lists).
   - The smoke test is the last step, and by then the release is live. If it fails, run it again alone (`npm run smoke`). If it fails again, roll back first and look for the cause after.
3. Open `https://<try-on address>/c/<client>/?stats` and check the `build` line shows the new commit.

Models, textures and scripts are cached for a year under versioned names (`v7.glb`, hashed script names). A changed file must get a new name; the build refuses unversioned model paths.

**A release that renames many product files goes out in two steps**, so that no page names a file the server doesn't have yet (that "not found" is kept for a year too). First the live version with the next one's new files: a branch off the live commit, its product files under `public/`, its scripts from `dist/assets/` under `public/assets/`, pushed (a Publish builds it) and deployed. Some minutes later the release itself. A rollback goes to that first step, not further back: pages that are open still find their files. `release/lighter-step-one` was the first such branch (27 Dec 2026); it stays for as long as a rollback may need it.

## Rolling back

```sh
npx wrangler deployments list     # find the last good version
npx wrangler rollback <version>   # live within seconds
```

Then fix forward on `main`. Until that fix is released, a shop's Publish is safe: it builds the commit that is live, not `main`.

A rollback also restores that version's client catalogues. If a shop has published since that version, ask them to press Publish again (their admin shows it is not live).

**One feature back, the rest of today's version kept:** revert its merge on `main` and release that. How Compare divides the screen (two side by side, two above one, two above two, on every tab) came in one pull request, `feat/compare-grid`; the version before it, with lenses and lashes in long strips one above the other, has the tag `compare-strips`. `git log --merges --grep compare-grid` finds the merge, `git revert -m 1 <merge>` takes it out.

## Adding or changing a client

For the shop's team: [upload-guide.md](upload-guide.md), how to photograph and publish glasses, lenses and lashes, and what to send for makeup.

1. `data/clients/<id>.json`: name, brand colour, the client's `https://` origins, frames, lenses, lashes and makeup. The build checks every field.
   - `"compare": 4` gives their shoppers the **Compare** button, which every shop gets: up to four pairs of glasses, lenses, lash styles or shades of one kind of makeup on the same face at once; `2`, two at most. Left out, or `0`: no button, and nothing else changes. A Publish keeps it.
2. Frames from a spreadsheet: `node tools/import-catalog.mjs <id> frames.csv` (docs/frame-models.md).
   Coloured lenses from a spreadsheet: `node tools/import-lenses.mjs <id> lenses.csv`, columns `sku,name,image,opacity,worn` (image: the printed pattern straight on, on a plain light background; a file or a link; worn, optional: a close-up of an eye wearing it, for the colours it has there: none of that picture goes into the texture). A client may have only lenses, only frames, only makeup, or several: the try-on shows only what they have.
   Strip lashes from a spreadsheet: `node tools/import-lashes.mjs <id> lashes.csv --sheet check.png`, columns `sku,name,image,thumb,lengthMm,curl,ratio,worn,layers`.
   - `image`: one strip on its own, photographed flat, either way up, on a transparent or plain light background (a file or a link). Light paper left between the hairs by a rough cut-out is taken out (the log says so); dark paper can't be, so photograph on a light sheet. That photo is all it takes: the importer makes it into one picture, and the try-on bends it round the lid as worn hairs lie. The sharper the photo, the truer the hairs. `thumb` (optional): a close-up of an eye wearing it, for its button: the eye in the middle, its lashes across the top half, the brow left out. A new close-up later: the same sheet with `--thumbs` remakes only the buttons.
   - `lengthMm` (optional): the longest hair, from the box; without it hairs are drawn in proportion to the band. `curl`: J, C or D (default C). The rest are read off its worn close-up, all optional. `ratio`: its longest hairs over the band (0.1 to 0.6). `layers`: how full it is worn against its photo, at the inner and the outer end ("0.7 1.5": more open over the inner eye, fuller at the temple). `worn`: how long its hairs are along the band, inner to outer end, as shares of the longest, where they don't grow towards the temple as most do. PRIMZEE's 12 are listed in docs/eyelashes-plan.md (Product data).
   - Open `check.png` before deploying: each photo with its band marked in red (ends in blue), and the straightened strip. A band that stops short of the strip's end means a hair-covered end was missed: re-shoot that photo or accept a shorter band.
   - Lashes are worn alone or with a lens or glasses; the Lashes tab appears only for a client that has them.

   Makeup from a spreadsheet: `node tools/import-makeup.mjs <id> makeup.csv --sheet check.html`, columns `sku,name,kind,color,color2,finish,cover,shape,size,strength,sheen,group,best`.
   - `kind`: `lips`, `lipliner`, `blush`, `bronzer`, `highlighter`, `contour`, `foundation`, `concealer`, `powder`, `finish`, `shadow`, `liner`, `kajal`, `mascara`, `brows`, `bindi` or `gems`. Without the column, or with an empty cell, a row is a lipstick. What each kind needs is in the table below; the rest from `size` on is optional, but for a round bindi's `size`.
   - `color`: the maker's `#rrggbb`, or a picture of a swatch (a file or a link). It takes the middle fifth of the picture, which must be one even colour, or the row is refused. With white paper at all four corners, that paper is taken as white, so a warm or a dim room doesn't change the shade; without it the colour is as it is in the picture, and the log says so.
   - Rows are merged by `sku`: a column that the sheet doesn't have stays as it was, an empty cell takes it away. A row with a mistake is named with its number and the reason, and left out; the others go in.
   - Open `check.html`: each shade beside its picture. Then look at them on a face: `npm run build && npx wrangler dev`, `/c/<id>/`.

   Makeup is only this list in the client's file: `"makeup": [{ "sku": "LIP-01", "name": "Deep Red", "kind": "lips", "color": "#861019", "finish": "satin", "group": "Velvet Lipstick", "best": "Stays on for eight hours" }]`. The build refuses a field that a kind has no use for; out of a shop's own feed it is left out.

   | `kind` | `color` | Its own fields |
   |---|---|---|
   | `lips` | the shade in daylight, swatched thick on white | `finish`: `satin`, `matte`, `gloss`, `stain`, `balm`, `metal`, `glitter`. `sheen` (optional): the colour of a metal's glint or a glitter's flakes |
   | `lipliner` | the pencil, drawn thick on white | |
   | `blush`, `bronzer`, `highlighter`, `contour`, `concealer` | the powder or cream, swatched thick on white | |
   | `foundation` | the shade, swatched thick on white | `cover`: `sheer` or `medium` |
   | `powder` | the powder, pressed (one without a colour is a `finish`: `matte`) | |
   | `finish` (a matte powder, a dewy spray) | its button's only: it has none on the skin | `finish`: `matte` or `dewy` |
   | `shadow` | the powder, swatched thick on white | `shape`: `wash` (the lid), `crease` or `smoky`. `finish`: `matte` or `shimmer`. `color2` (optional): the second colour of a duo |
   | `liner` | the line, dry | `shape`: `thin`, `wing` or `bold` (a wide line with a wing) |
   | `kajal` | the pencil, drawn thick on white | `shape`: `lower` (the lower lid), `both` or `smudged` |
   | `mascara` | the brush's | `shape`: `volume` or `length`. Not seen under strip lashes: they win, and the page says so |
   | `brows` | the shade as it dries | `shape`: `tint` (a gel, a powder or a pencil: they look the same worn) |
   | `bindi` | its face, a stone's in daylight | `shape`: `dot`, `drop` or `stone`. `size`, mm: across a dot (which needs one), 1 to 15 |
   | `gems` (small stones for the face) | the stones' | `shape`: where they go, `under` the eyes or as a `wing` beside them. `size` (optional), mm: a stone's |

   - `strength` (optional, above 0 and up to 1; not for a bindi or stones): of a lipstick, how much of a black and white card one coat hides (without it, what is usual for its finish); of the others, how much of the kind's full amount is laid on (without it, as the kind opens).
   - The shopper has a slider for the kind in view. It starts at that strength (100%) and goes from barely there to the most that still looks like makeup (src/makeup/wear.ts has both for each kind), never to nothing: **No lipstick** does that. Their setting stays with the kind for as long as the page is open; one made on a piece of a look stays with that look, so that the next look goes on as the shop has it.
   - `looks`, beside `makeup` in the client's file: whole looks, worn in one tap. `"looks": [{ "sku": "LOOK-01", "name": "Evening Glam", "names": { "ar": { "name": "إطلالة سهرة" } }, "wear": [{ "sku": "LIP-01", "strength": 0.7 }, { "sku": "LINER-02" }] }]`.
     - `wear`: SKUs of the shop's own shades of makeup, one of each kind at most. The first three are the colours of its button, so begin with what is seen first (lips, cheeks). `strength` (optional): how strongly that shade is worn in this look.
     - `sku` (optional): where the shop sells the look as one product, a set. It is what **Add to cart** sends on the **Looks** tab, and `data-vto-sku` with it opens the try-on in the look, with its shades, also where `data-vto-only` lists other products. Without it Add to cart is off there: the shopper goes to a piece and adds that.
     - A tap puts all of it on, over what is worn; a tap on the look in use takes off what it put on, and what was worn before is back. Every piece can be changed after it; once none of its pieces is left, nothing of the look is, and a shade chosen then is as strong as the shop has it.
     - The build stops on a look with a SKU the shop doesn't have. Where the shop publishes its makeup itself, the look is left out instead, and the run says so.
   - The shelf has two steps: a row with the areas of the face (Looks, Lips, Face, Eyes, Brows, Bindi & gems: those that the shop has something for), and under it all that it has for that area, one kind after another, with the kinds' names above. A shop with one kind has neither row. `group` (optional): its range. A kind whose shades all have a group is named by its ranges, any other by its own name. A disc says its shape, its finish or its cover in a word where the shades beside it have another. `best` (optional): a few words of the shop's own, shown beside the name: what the product does, never whom or which skin it suits. `names`, as for all products.
   - Colour and amount come from this list only, never from the shopper's skin: a concealer or a contour made for another depth of skin looks like one. List every depth you sell.
   - One of each kind is worn at once, beside glasses or a lens, and lashes; the Makeup tab appears, and its engine and two small networks (0.3 MB) are fetched, only for a client that has some.
   - **Taking it away:** `"makeup": []` in the client's file, and deploy: the tab, its files and its Try on buttons are gone, and everything else is as before. (For a shop that publishes its own list, taking the key out is not enough: a deploy keeps what it has live.) One shade: take its entry out. Shades aren't kept anywhere else, so nothing else needs to go.
3. `npm run deploy`. Send the client [new-shop.md](new-shop.md) (what each side does, in order, and the pieces for Shopify and WooCommerce), [integration.md](integration.md) and their id.

Four clients are ours, for testing: `demo` (the browser tests and the smoke test need it), `lashes` ("Lash Studio (test)": 11 sample lash styles with 4 lenses, for lashes on real phones; the browser tests need it), `makeup` ("Makeup Studio (test)": 20 lip shades in 5 ranges, 6 blushes, 3 highlighters, 3 contours, 6 concealers, a matte and a dewy finish, 5 eyeliners, 4 kajals, 3 mascaras, 6 brow shades in 2 ranges, 8 bindis and 4 sets of face stones, and 4 looks made of them, with three glasses, three lenses and three lash styles; the browser tests need it) and `nssglobal` (an early trial; its file can go, but `lashes` wears its lens pictures). Every client's page is at the same address, so whoever knows an id can open it. Search engines are told to leave them all out.

Removing a client: delete the file (and its pictures, `public/{frames,contacts,lashes}/<id>/`) and deploy. Their pages then answer "not set up" and the SDK hides their try-on buttons.

### A shop that manages its own lenses (PRIMZEE)

- **What we keep and what the shop keeps:** the client file keeps `origins`, `brandColor`, `frames`, the start screen's words (`consent`, English and Arabic) and the shop's Arabic product names (`data/clients/names/<id>.ar.json`). Instead of `contacts` it has `contactsFrom` (who manages them). The shop sends each lens's collection (`group`).
- **Who decides what's shown:** the shop's staff choose the texture, opacity and on/off for each shade in their admin. They pick from `/c/<id>/textures.json`.
- **Publish:**
  - Pressing Publish starts `.github/workflows/publish.yml`, using a GitHub token limited to this repository with Actions read and write.
  - The request carries the list (`client`, `version`, `contacts`, and `lashes`, `frames` and `makeup` where the shop sells them), so the shop needs no public address. A request is limited to about 65 KB, roughly 400 shades. Past that, the shop serves the list at `contactsUrl` instead.
  - It builds the release that is live (the commit in the live page's `vto-version`), not `main`, and fails if a release goes live meanwhile: press Publish again. New textures, strips and models can be published once they are released.
  - The build checks each lens like a hand-written one. A lens may only use the client's own textures, under `/contacts/<id>/`.
  - The workflow then deploys, with the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
  - The shop's admin shows "Live" once `/c/<id>/catalog.json` has `contactsVersion` equal to what it published.
  - The last step of the run looks at the live page: the new list, and a script that loads. If that fails, the run is red and GitHub sends an email, but the Publish was deployed: open the page, and roll back if it is broken.
- **Look before publishing:** `https://<try-on address>/c/<id>/?library` is the try-on with every frame, lens and lash the shop could publish, on a face, before any shopper sees it (it says "preview for the shop's staff"; add `&sku=PRZ-G46-BLACK` to open on one). What is in it was released with the last deploy. Lenses go by their picture's name there until they are published. The shop's admin can link to it.
- **A new shop of this kind:** its first deploy finds no list for it on the live site and puts its page live without products, so that its admin can pick from `textures.json`. Its first Publish fills it. Any other failure to read a live list still stops a deploy, so an outage can't empty a shop.
- **Other deploys** (`npm run deploy`): they keep the lenses the live try-on serves now. CI and test builds leave them out and print a warning. A Publish run with an unusable list fails, and the live try-on stays as it was.
- **New textures:** run `node tools/import-lenses.mjs <id> lenses.csv`, commit and deploy. The shop's admin then lists them. A shade cut again (the next version in its folder) takes over from the one the shop picked, on the next deploy, without a Publish.
- **Lash strips:** as the lens textures: a strip imported again (`import-lashes.mjs` writes the next version and its size and curl in the client's `lashStrips`; its button's picture stays) takes over the style the shop published, on the next deploy, without a Publish.
- **Frames (glasses):** the shop's admin gives each frame colour one of the client's `frameModels`. A rebuilt model (`import-catalog.mjs` writes v2) takes over that colour on the next deploy, without a Publish. A model that doesn't look right: `"withdrawn": true` on its `frameModels` entry and deploy; its colours leave the try-on (and the shop's Try on buttons) until it is rebuilt and the flag removed.
  - Every build checks each model's shape: its front within 3 mm of its printed width, at most 6.5 mm above the lenses (a cat-eye: `"tall": true`), its lens tops 6 mm or more above where it rests on the nose. `photo-to-frame.mjs` refuses a photo that would fail them: a lost rim (rimless: needs a 3D model) or arms showing above the front (hide them in a copy of the photo, in `assets-src/photos/<id>/`, and import that: cut along the front's own top edge, not straight across, or slivers of the arms are traced as rim).
  - New pictures without a new model: run `make-posters.mjs` on a copy of the model named with the next version (`v3.glb` → `v3.webp`, `v3-row.webp`, `v3.png`), add only the pictures and point the frame's `poster` and `thumb` at the two `.webp`. Never write over a published one: browsers keep it for a year. The shop's admin shows the `.png` beside the model it names, so that one changes with the next model.
- **Makeup:** a shop's admin may send its shades in the same request, as `makeup`: `[{sku, name, kind, color, finish?, …}]`, each as in the client's file and checked the same way. No shop does so yet. A `makeup` list in the client's own file wins over it.
- **Arabic product names:** a Publish sends English names only, so the Arabic ones come from the repository, by SKU. After the shop adds or renames products, refresh them and deploy; until then a new product shows its English name on the Arabic page. Every build, a Publish run's too (a warning on its page on GitHub), lists the products without one:
  ```sh
  node tools/shop-names.mjs primzee ar https://primzee.com/sitemap.xml   # about 2 minutes: reads the shop's public product pages, one a second
  ```
  - It prints what is new or changed. It stops, with nothing written, if a page has no product it can read (the shop's pages were rebuilt: `namesOf` in `tools/frame-library.mjs`).
  - A lens is named "collection · shade", both in the shop's own words.
  - If the shop's admin starts sending Arabic names, they win and this step ends: each item in `contacts`, `lashes`, `frames` and `makeup` may carry `names: {"ar": {"name": "…", "group": "…"}}` (`group` for lenses and makeup, `best` for makeup). The build refuses any other shape, and text over 120 characters; a blank name counts as none.
- **Testing against a shop on a laptop:**
  - Create `data/clients/<id>.local.json` (git-ignored), for example `{"origins": ["http://localhost:3000"], "contactsUrl": "http://127.0.0.1:8000/api/v1/store/vto/catalog"}`.
  - Then run `npm run build && npx wrangler dev` (Node 22 or newer).
  - Deploys ignore this file.

### A new product, step by step

| Who | What | How long |
|---|---|---|
| Shop | Photographs it ([upload-guide.md](upload-guide.md)) and sends the pictures with their details, one row each | |
| Us | Imports the row, looks at the result on a face (`npm run build && npx wrangler dev`, then `/c/<id>/?library`), adds its Arabic name | minutes for a lens or a strip of lashes, up to a day for a frame |
| Us | Commits, waits for GitHub's tests, merges, waits for them again, then `npm run deploy` | about 13 minutes for each run of the tests on GitHub; `npm run deploy` runs them once more |
| Shop | Looks at it at `/c/<id>/?library`, gives it to a product in their admin, switches it on, presses Publish | under a minute until it is live |

Collect a shop's new products and release them together: the tests take as long for one as for thirty. A name the shop's admin sends itself (`names`, above) needs no release.

### Before a second shop publishes by itself

Today one shop (PRIMZEE) has a Publish button. The build is ready for a second one; the way a list arrives is not:

1. **Its key could change another shop's list.** The GitHub token starts a Publish for whichever `client` the request names. Don't give a second shop such a token. Put a small Worker between (free up to 100,000 requests a day): each shop has a secret of its own, and the Worker holds the GitHub token and fills in `client` itself.
2. **Two shops pressing Publish within a minute or so:** GitHub keeps one waiting run and cancels the one before it, so a shop's list can be lost. For one shop that is right: its newest list wins. `queue: max` under `concurrency` in publish.yml keeps up to 100 waiting, but [doesn't promise their order](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency), so an older list of the same shop could land last. Let the Worker send them one after another instead.

## A shop's own address for the try-on

On `tryon.theirshop.com` the try-on starts sooner (docs/integration.md, "Head start on your own domain"), and the address that asks for the camera is one the shopper knows. It needs a domain of ours in the Cloudflare account; `workers.dev` can't do it. The first 100 shop addresses are free, then $0.10 a month each ([Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/)). Not done yet for any shop; from Cloudflare's guides ([start](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/), [a Worker as origin](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/worker-as-origin/)):

1. **Once, on our domain:** a proxied DNS record `shops AAAA 100::`; SSL/TLS → Custom Hostnames → that name as the fallback origin; Workers Routes → `*/*` → the worker `vto`.
2. **For each shop:** Custom Hostnames → add `tryon.theirshop.com`. Cloudflare shows the records that prove it is theirs.
3. **The shop,** where it manages its DNS: those records, and `tryon CNAME shops.<our domain>`.
4. When Cloudflare shows it as active, open `https://tryon.theirshop.com/c/<id>/`, then give the shop that address for its script tag. Its app and its security policy need it too.

A shop whose domain is already in our Cloudflare account needs none of this: Workers → `vto` → Domains → add `tryon.<domain>`.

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

The try-on uploads nothing and calls no third-party service, by design: that is the privacy promise on the consent screen and in the security policy. So there is no error reporting and no usage count of ours. A failure on shoppers' phones is only known when a client reports it: their own statistics can count each one, and what the try-on brings them (`vto:error` and the recipe "Counting what the try-on does" in docs/integration.md). Options are in docs/plan.md ("Production readiness").

One exception, which is Cloudflare's: it adds the headers `NEL` and `Report-To` to every answer. With them Chrome tells Cloudflare when a file could not be downloaded: the file's address and the kind of failure, never a picture or anything about a face. It can't be switched off on a `workers.dev` address. Once the try-on is on a domain in our own Cloudflare account: that domain → Network → Network Error Logging → off ([Cloudflare's page](https://developers.cloudflare.com/network-error-logging/)). Say so if a client's lawyer asks.

## Limits of the free hosting

Counted on 26 Dec 2026, from [Cloudflare's limits](https://developers.cloudflare.com/workers/platform/limits/#static-assets):

- **Visits:** free and without a limit.
- **Files:** 20,000 a release, 25 MB each. A release has 530 (51 MB); a shop like PRIMZEE is 429 of them. A file no list names can go once a release without it has been live for some days (phones still hold yesterday's list): `git rm` it. Its number stays used (the import tools read them from git), and the build leads a shop's old pictures to the newest (`dist/_redirects`, 2,000 lines at most, 274 today), because its admin keeps the names it published. With only the newest version of each, a shop is about 330 files: room for about 60 such shops. Past that, $5 a month raises the limit to 100,000 files.
- **Header rules:** 100, of which 18 are ours and each client has one: about 80 clients. Past that, a small Worker sets the embedding rule.
- **No usage numbers per client** (needed for billing by use): also a Worker.

What gives way first is not the hosting:

- One client's bad file stops the release, and every shop's Publish, until it is mended. The build names it.
- Every frame is judged on a face by hand.
- The repository is public: each client's name, products and unreleased models can be seen by the others. Before the third client, move `data/clients/` and the clients' pictures to a private repository.
