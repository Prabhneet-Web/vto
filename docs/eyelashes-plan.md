# Eyelash try-on

**Status: strip lashes are built and tested, on the branch `feat/lashes`.** They go to `main` after testing, switched off for every client: a client gets a Lashes tab only when lashes are added to their file. A test customer (`/c/lashes/`, 12 sample styles and 4 lenses) is for testing on real phones once deployed.

Same free stack: no new libraries or servers.

## What the shopper gets
- A **Lashes** tab next to Glasses and Contacts, with a "No lashes" button and one button per style (a close-up of an eye wearing it).
- Lashes are a layer of their own: worn **with a coloured lens or with glasses**. Choosing a lens keeps the lashes, and the other way round.
- Live camera, photo and 180° view. **Hold to compare** takes everything off. **Add to cart** sends the SKU of the tab in view.
- On a client's site: `data-vto-sku="LASH-01"` buttons and `VTO.open(sku)` work for lashes, as for frames and lenses.

## How it works
- **Lash line:** each frame's own upper-lid points (right eye 133 → 33, left 362 → 263), as a smooth curve. The strip starts 6% of the lid in from the inner corner, trimmed as a lash artist does, and ends at the outer corner.
- **Steady, without trailing blinks:** each lid point is held still within 5% of the iris's radius. Smaller moves are tracking noise and are ignored; larger ones are followed at once. A low-pass filter, as used for the lenses, trailed blinks.
- **Hairs in 3D:** each hair leaves the lid facing the way the eyeball does at that point: inwards at the inner corner, outwards at the outer one. It then curls up by its curl (J, C or D).
  - Turned with the head's pose, so lashes foreshorten on a turned or tilted head.
  - Tipped down as the lid closes: a shut eye's lashes hang down.
- **Size:** hairs keep the proportion to the band they have in the product photo, ×1.3, because curled hairs photographed flat look shorter than they are. With `lengthMm` given, they use the iris ruler (11.7 mm) instead.
- **Light and shadow:** the hair colour is scaled by the light on the eyelid. A faint shadow under the lash line shades the top of the eye; it fades as the eye shuts.
- **Turned away:** the far eye's lashes fade out when it turns more than about 30–45° away. Past that, the eye itself is behind the nose.
- **Drawing order:** after the lens and the prescription view through the glasses, before the frame: glasses sit in front of lashes.
- Code: `src/lashes.ts`. Knobs, each tuned by eye or by measurement and documented there: `CURL_DEG`, `WRAP_DEG`, `CLOSED_DEG`, `FADE_DEG`, `LID_STEADY`, `CURLED`, `SHADOW`.

## Product data
- **Per style:** `sku`, `name`, `texture` (from the importer), `ratio` (from the importer), and optionally `thumb`, `lengthMm` (6–20) and `curl` (J, C or D). The build checks each one.
- **Importer:** `tools/import-lashes.mjs`, one row per style (see docs/operations.md). It:
  - drops stray specks and recolours the cut-out's coloured fringes;
  - turns the strip band-down, with the long outer end on the right;
  - finds the band (a circle through its edge, followed under hairs that hide it) and straightens the strip along it;
  - writes a 1024×256 texture (~100 KB) and a 256 px thumbnail.
- **Photos:** one strip, flat, sharp, either way up, on a transparent or plain light background.

## Checks and results

| Check | Target | Result |
|---|---|---|
| Blinks (`tools/eval-eyes.mjs`, openly licensed blink footage) | At most 1 px further from the lid than its tracked points | 0.6 px (2.2 px against the tracked points' 1.6) |
| Still face, dim room (`tests/dim.spec.ts`) | ≤ 0.5 px of wobble | 0.2–0.4 px (the lid itself: 0.66–0.78 px) |
| Turned heads (`tests/fixtures/angle_*.jpg`) | Nothing beside the head up to 45° | At 30°, both eyes; at 45°, the far eye's lashes at 8% |
| Speed (`?stats`) | Under 1 ms extra a frame | No measurable difference (draw 0.6–0.8 ms either way) |
| Placement (`tests/lashes.spec.ts`) | Along both upper lids, nowhere else | Passes; also a lens with lashes, "No lashes", Hold to compare, Add to cart |
| Maths (`src/lashes.test.ts`) | Lash line, curl, blink tilt, mirrored eyes, length | Passes |

## The sample assets (`~/Downloads/drive-download-20261212T203833Z-1-001`)
- `Lashes/`: the 12 strips, imported as `LASH-01` to `LASH-12`. **Classic and Wispy are the same file**: Wispy needs its own strip photo.
- `Eyes + Lashes/`: the thumbnails.
- `Portrait/`: faces already wearing lashes, used only to compare by eye.
- Curls are guessed per style (Natural J; Russian Volume, Mega Volume, Doll Eye and Dramatic D; the rest C). Lengths come from the photos.

## Next
1. **Merge and production test:** merge into `main`, deploy, then try `/c/lashes/` on an iPhone and an Android phone: live camera, photo, a lens with lashes, blinks, a turned head, Add to cart.
2. **Real faces:** `?bare` recordings from a few people (hooded eyes, monolids, glasses), to tune the knobs above.
3. **When a client asks:** import their photos, add `lashes` to their file, deploy.
4. **Later:** lower lashes and lash colours (the same engine, plus the lower lid); styles built from numbers for salons; PRIMZEE Admin managing lashes as it does lenses.
