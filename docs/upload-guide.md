# Adding glasses, lenses, lashes and makeup to the try-on, for the best result

Every product in the try-on is built from a photo, but for makeup, which needs only its colour ([below](#makeup)). The try-on can only look as good as that photo, so most of this guide is about the photo.

**File type:** PNG at full resolution, with a transparent background where the product is cut out. JPG only if there is no other option, at the highest quality: JPG compression blurs exactly what the importer traces, thin rims, single lash hairs and the printed dots on a lens.

A two-page PDF of this guide is at `docs/upload-guide.pdf` (rebuild it with `node tools/make-upload-guide.mjs`).

Each product goes through three steps:

1. **Photograph** each product colour as described below. Send the photos, one row per colour in a spreadsheet, to the developer.
2. **The developer imports them.** A glasses frame is built in 3D at its true size, a lens pattern is cut out, and a lash strip is straightened. The developer checks the result and deploys it. The new items then appear in PRIMZEE Admin's lists.
3. **In PRIMZEE Admin**, go to **Catalog → Try-on**. Give each product colour its frame, lens image or lash strip. Turn on its **Try on button**. See it on your own face first, at `https://tryon.primzee.com/c/primzee/?library`: everything you could publish is there. Then press **Publish to try-on**. Shoppers see the change within a minute or two, once the page says **Live: the try-on shows version N**.

---

## Glasses

The 3D frame is traced from **one straight-on front photo**. Its outline, colour and lens holes all come from that photo, and its size comes from the size printed on the arm.

### The front photo (one per colour)

| Do                                                                                                                                                   | Why                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shoot dead straight on.** Put the camera at lens height, centred on the bridge, from at least 1 m, zoomed in. Both lenses must look the same size. | An angled shot builds a lopsided frame.                                                                                                         |
| **Open the arms and point them straight back**, so they hide behind the front. Nothing may stick up or out past the rims.                            | An arm showing above the rim is traced as part of the front, and shows as a "horn" on the face (G42, G40, G32).                                 |
| **Use a plain white, seamless background** with no floor, reflection or shadow. A transparent PNG cut-out is even better.                            | Shadows and reflections are traced as frame.                                                                                                    |
| **Use a mid-grey background** for silver, white, clear and very pale frames.                                                                         | A pale rim on white disappears, and parts of the frame go missing.                                                                              |
| **Use soft, even light**, with no bright glare along the rims.                                                                                       | Glare washes the colour out: pale and neon acetate came out faded (G27, G40, G45).                                                              |
| **Shoot at least 2000 px wide**, with the frame filling 70–90% of the width and nothing touching the edges.                                          | Thin metal rims need the pixels. Web thumbnails come out blurry and thin.                                                                       |
| Optical frames: **clear demo lenses, or none**. Sunglasses: **their real lenses**.                                                                   | The lens colour is read from the photo.                                                                                                         |
| **Nose pads may stay on.** On a metal or browline frame, the clear pads and their arms are left out of the model.                                    | A pad is all but invisible on a face; drawn, it was a white blob beside the nose. An acetate frame's moulded pads are part of its rim and stay. |
| **No logos, text, watermarks, props or people**, except the maker's name printed on a sunglass lens: that is kept, and shows on the shopper's lens where your photo has it. | Anything else is traced into the frame. You must have the right to show a brand: a third-party name or logo is a legal risk, on a lens too. |

**Side photo (recommended):** one arm from the outside, laid flat and fully open, hinge on the left, on the same background. A side view of the whole frame works too: the front, seen edge-on at the hinge end, is left out. It gives the arm its real shape and colours. Without it, the arm is a standard one in the frame's colour.

### Details for each colour

| Column   | Example                          | Notes                                                                                                                                                                                                                                                                                                                  |
| -------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sku      | `PRZ-G46-BLACK`                  | Letters, digits and dashes only. One SKU per colour. End a metal frame's SKU with its metal, `-GOLD`, `-ROSE-GOLD`, `-SILVER` or `-GUNMETAL`: the try-on then draws it in that metal's own colour, polished, instead of the photo's shading.                                                                           |
| name     | `Matte Black Square`             | As shoppers should read it.                                                                                                                                                                                                                                                                                            |
| size     | `52-18-145`                      | Printed inside the arm: lens width, bridge, arm length in mm. The fit badge uses all of it. It compares the front's width with the shopper's face, and the arm length tells kids' frames (arms under 133 mm) from adult ones, so an adult is told a kids' frame is too small. Without the size, no fit badge is shown. |
| material | `acetate`, `metal` or `browline` | Metal frames are thin and shiny, acetate frames thick and glossy. A browline (clubmaster) is an acetate brow over a metal wire rim: its bright parts are drawn as the metal named in the SKU.                                                                                                                          |
| photo    | link or file                     | The front photo above.                                                                                                                                                                                                                                                                                                 |
| side     | link or file                     | Optional: the arm photo.                                                                                                                                                                                                                                                                                               |

Also say which lens colours a shopper can choose: clear, grey, brown, green or mirror.

### Frames a photo can't build

For these frames, ask the manufacturer for its 3D design file (STEP, OBJ, FBX or GLB). Makers design every frame in 3D and usually share the file for free.

- **Rimless and semi-rimless frames**, and very thin wire frames (G39, G25). There is no rim to trace.
- **Dark sunglasses in a black frame.** The lens and rim merge into one shape in the photo.
- **Wrap-around sports frames.** The curve doesn't show in a front photo.
- **Gradient lenses.** From a photo they come out as one flat tint.

### What the developer runs

```sh
node tools/import-catalog.mjs primzee frames.csv   # builds each frame and its picture
npm run deploy                                      # tests, publishes the library, checks the live site
```

- Rows that can't be built are listed with the reason. Nothing is published for them.
- Before deploying, look at each new frame on a face: is it the right width, does it sit on the nose, does it match the photo?
- A rebuilt frame gets a new version and replaces the old one on the next deploy. PRIMZEE doesn't need to publish again.
- A frame that looks wrong is marked `"withdrawn": true` in `data/clients/primzee.json` and deployed. It leaves the try-on, and its Try on buttons hide, until it is fixed.

### In PRIMZEE Admin

1. Go to **Catalog → Try-on → Glasses**.
2. For each frame colour, choose its **Frame**: the one built from _that colour's_ photo, not a similar-looking one.
3. Turn on **Show a Try on button for this frame colour**.
4. Press **Publish to try-on**, and wait for **Live: the try-on shows version N**.

---

## Coloured contact lenses

The try-on lays the lens's printed pattern over the shopper's iris. It keeps each printed dot's colour, and lets the shopper's own pupil and eye show through.

### The lens photo (one per shade)

- **The printed pattern on its own, seen straight on.** It must be a circle, not an oval: a lens shot at an angle is refused.
- **A plain white or light background.** No case, blister pack, fingers or eye.
- **Sharp, with even light** and no reflections on the lens.
- **At least 600 px across the lens.**
- **A clear middle.** The shopper's own pupil shows there: a lens photographed with its middle filled in white or grey is refused, unless there is also a close-up of it worn.
- **Also send a close-up of an eye wearing it**, if you have one. On white, a lens looks paler than it does on an eye, and its dark outer ring hardly shows. From the close-up the try-on takes the colours it has when worn; the pattern still comes from the first photo. One open eye looking at the camera, in even light, the coloured part a fifth to a third of the picture's width and near the middle.

**Details:** `sku`, `name`, `image`, and optionally `opacity` and `worn` (the close-up). The opacity is how strong the colour is, from 0 to 1. It can be changed later in the Admin.

### What the developer runs

```sh
node tools/import-lenses.mjs primzee lenses.csv
npm run deploy
```

New lens images appear in the Admin's list once they are live.

### In PRIMZEE Admin

1. Go to **Catalog → Try-on → Lenses**.
2. For each shade, choose its **Lens image**.
3. Set **Colour strength**: natural shades look right at about 80–90%, and bold shades at 100%.
4. Turn on its Try on button, then press **Publish to try-on**.

Shades are grouped by their product: a product is a collection, such as "Blue & Aqua", and its variants are the shades.

---

## Strip eyelashes

The try-on bends the strip round the shopper's lid as it is worn, following blinks and head turns.

### The lash photo (one per style)

- **One strip on its own, photographed flat.** Either way up is fine.
- **A transparent or plain light background.** One strip per picture, and the band in one piece.
- **Sharp, so single hairs are visible.** The sharper the photo, the truer the hairs.
- **The whole strip in the picture**, including both ends.
- **Not on an eye.**

### The button picture (recommended)

A close-up of an eye wearing the style: the eye in the middle, the lashes across the top half, and the eyebrow left out.

**Details:** `sku`, `name`, `image`, `thumb` (the close-up), `lengthMm` (the longest hair, 6–20 mm, from the box), and `curl` (J, C or D).

### What the developer runs

```sh
node tools/import-lashes.mjs primzee lashes.csv --sheet check.png
npm run deploy
```

Open `check.png` before deploying: the red band line must run the whole length of each strip. To remake only the button pictures later, run the same command with `--thumbs`.

### In PRIMZEE Admin

1. Go to **Catalog → Try-on → Lashes**.
2. For each style, choose its **Lash strip** and turn on its Try on button.
3. Press **Publish to try-on**.

---

## Makeup

The try-on paints the shopper's own face in the shade's colour, in the light of their room. It needs no product photo: only each shade's colour and a few words. A shopper can wear one of each kind at once.

| Kind | What we need of each shade | Good to know |
| --- | --- | --- |
| **Lipstick** (`lips`) | Its colour, and its finish: satin, matte, gloss, stain, balm, metal or glitter | For a metal or a glitter also the colour of its glint |
| **Blush** (`blush`) | Its colour | One colour for each shade; a palette is a row for each of its colours |
| **Lip liner** (`lipliner`) | Its colour | |
| **Bronzer** (`bronzer`) | Its colour | |
| **Highlighter** (`highlighter`) | Its colour, as it shines on the skin | |
| **Contour** (`contour`) | Its colour | Send it in the depths you sell (light, medium, deep), with your words on whom each suits: one contour doesn't suit every skin |
| **Concealer** (`concealer`) | Its colour | Every depth you sell, with your words on whom each suits: as in life, one much lighter or darker than the skin shows as a patch |
| **Foundation** (`foundation`) | Its colour, and its cover: `sheer` or `medium` | As the concealer: every depth you sell |
| **Powder** (`powder`) | Its colour | One without any colour is a skin finish: `matte` |
| **Skin finish** (`finish`) | `matte` or `dewy` | A setting powder, a primer or a spray that has no colour of its own |
| **Eyeshadow** (`shadow`) | Its colour, where it goes: `wash` (the lid), `crease` or `smoky`, and `matte` or `shimmer` | A duo has a second colour. A palette is a row for each look of it |
| **Eyeliner** (`liner`) | Its colour, and the line: `thin`, `wing` or `bold` | One pen can be several rows, one for each line that it is sold for |
| **Kajal** (`kajal`) | Its colour, and where it goes: `lower` line, `both` lines or `smudged` | |
| **Mascara** (`mascara`) | Its colour, and what it does: `volume` or `length` | Not seen under strip lashes, as in life |
| **Brows** (`brows`) | Its colour, and `tint`: a gel, a powder or a pencil, which look the same worn | With your words on the hair that each suits. It darkens brows and cannot lighten them |
| **Bindi** (`bindi`) | Its colour, its shape: `dot`, `drop` or `stone`, and its size in mm | Measure across it: 3 to 4 is small, 8 is large |
| **Face stones** (`gems`) | Their colour, and where they go: `under` the eyes or as a `wing` beside them | |

**Whole looks:** send us a name and the SKUs of its pieces, one of each kind ("Evening Glam": LIP-07, BLUSH-04, LINER-02), and its own SKU if you sell it as a set. Shoppers put all of it on in one tap.

### The colour (one per shade)

**Best: the maker's own colour value**, written `#rrggbb`, for example `#861019`. Ask the manufacturer for the colour of the product itself, a lipstick's dried, a powder's pressed, not of the packaging or of the bullet in the tube.

**Otherwise: a photo of a swatch.**

- **On plain white paper**, with white paper showing at all four corners of the picture. The try-on takes that paper as white, and so corrects the light.
- **In daylight**, near a window and out of the sun. No lamp, no flash, no filter.
- **Thick and even:** two or three coats, until no paper shows through, and dry if it is a matte or a liquid one. A powder pressed on, not dusted. Not a highlighter: its shine changes the colour, so take its maker's value.
- **In the middle of the picture, and at least a third of it wide.** The colour is read from the middle.
- **No shine, streaks, shadow or writing on it.** A swatch whose middle isn't one even colour is refused.
- **One shade per picture.** Not on an arm, and not on lips: skin changes the colour.

A plain tile of the colour from your web shop does as well, if it is the maker's.

### Details for each shade

| Column | Example | For | Notes |
| --- | --- | --- | --- |
| sku | `LIP-04` | all | Letters, digits and dashes only. One SKU per shade. |
| name | `Deep Red` | all | As shoppers should read it. |
| kind | `blush` | all | One of `lips`, `lipliner`, `blush`, `bronzer`, `highlighter`, `contour`, `foundation`, `concealer`, `powder`, `finish`, `shadow`, `liner`, `kajal`, `mascara`, `brows`, `bindi`, `gems`. A sheet of lipsticks only can leave the column out. |
| color | `#861019` or `swatches/lip-04.jpg` | all but `finish` | As above: the value, a file or a link. |
| color2 | `#5a3a28` | `shadow` | Optional: the second colour of a duo. |
| finish | `satin` | `lips`, `finish`, `shadow` | A lipstick's: `satin`, `matte`, `gloss`, `stain`, `balm`, `metal`, `glitter`. A skin finish's: `matte`, `dewy`. An eyeshadow's: `matte`, `shimmer`. |
| cover | `sheer` | `foundation` | `sheer` or `medium`. |
| shape | `wing` | `shadow` to `gems` | One of those in the table above for its kind. |
| size | `8` | `bindi`, `gems` | In mm. A round bindi needs it. |
| strength | `0.9` | all but `bindi`, `gems` | Optional, above 0 and up to 1: how much one coat covers, or how much is laid on. Without it, what is usual. The shopper's slider starts there. |
| sheen | `#f0b08a` | `lips` | Optional, for metal and glitter: the colour of the glint or the flakes. |
| group | `Velvet Lipstick` | all | Optional: its range. Shoppers pick a range, then a shade. Give it to every shade of a kind, or to none: that kind then stands under its own name. |
| best | `Best on medium to dark skin` | all | Optional: your own words on whom it suits. Short: shown beside the name where there is room for all of it. |

Arabic names: send them in the same sheet, under any heading. The developer puts them in.

### What the developer runs

```sh
node tools/import-makeup.mjs <shop> makeup.csv --sheet check.html
npm run deploy
```

Rows with a mistake are listed with their number and what to do. Open `check.html` before deploying: each shade beside its picture.

### What to tell shoppers

"See how it may look, and compare shades side by side." Never "your exact shade": the camera, the light in the room and the screen each change a colour a little. What shoppers can go by is the difference between two shades side by side; for the last word there is a tester.

---

## After publishing: a two-minute check

Open the product on the shop. Try it on with the camera, or a photo, both straight on and turned a little to the side.

| Check                                                                            | If it's wrong                                                  |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| The glasses sit on the bridge of the nose, with the lenses over the eyes.        | Tell the developer the SKU: it needs a rebuild.                |
| The frame's colour and shape match the product photo, with nothing sticking out. | A new photo following the rules above, or the maker's 3D file. |
| The lens colour looks like the product photo.                                    | Change the **Colour strength**, or send a sharper lens photo.  |
| The lashes follow the lash line, and the style is the right length.              | Check `lengthMm`, or send a sharper strip photo.               |
| Your shades of makeup side by side in Compare differ as they do on paper.        | Send the maker's `#rrggbb`, or a new swatch in daylight.       |

**Something looks wrong on the live site?** Turn off that product's **Try on button** and press **Publish to try-on**. The button disappears from the shop within a minute or two, while the photo or model is fixed.
