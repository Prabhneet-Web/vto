# Supplying frames for the virtual try-on

Every frame shoppers try on is a 3D model of that exact product. You don't need any 3D files or 3D knowledge: in most cases your product photos and the size printed on the frame are enough, and we build the 3D model.

## The easy way: one spreadsheet

Send one row per frame, with information you already have on your product pages:

| sku | name | size | material | photo | side |
|---|---|---|---|---|---|
| ACME-101 | Ava round | 49-21-145 | metal | https://yourshop.com/images/ava-front.jpg | https://yourshop.com/images/ava-arm.jpg |
| ACME-102 | Milo square | 54-18-145 | acetate | https://yourshop.com/images/milo-front.jpg | |

- **size** is printed on the inside of the arm: lens width, bridge, arm length in mm. Without it we assume a typical size, and the "fit for your face" badge stays off for that frame (an assumed size can be a few mm out).
- **material** is `acetate` (plastic) or `metal`. A see-through plastic is drawn as one when its sku has `translucent`, `transparent` or `crystal` in it (PRZ-G27-TRANSLUCENT-RO).
- **photo** is a link to (or a file of) your **straight-on front photo**, the frame facing the camera on a plain white or light background, arms open. Most shops already have one; Shopify and similar exports include the image links.
- **side** (optional) is a photo of one arm from the outside, hinge on the left, on a plain background. We use it for the arm's real shape and colours; without it the arm is a standard one in the frame's colour.

We build each frame from its photo at true size, with its real colour and pattern, and send you a link to look at it on your own face. Sunglasses are built the same way and show their own lens colour (brown, green or grey). Catalogue shots on a mirrored floor are fine: the reflection is removed. Frames we can't build from a photo (rimless frames; thin pale metal on a pale background; rims the same colour as their lenses; photos taken at an angle) come back on a short list, and for those we use one of the routes below.

## Photo guidelines

The try-on frame is traced from your photo, so the photo sets the quality. Photos that follow these rules build right first time.

**Front photo** (one per colourway)
- Dead straight on: camera at lens height, centred on the bridge, so both lenses are the same size in the picture. Shoot from at least 1 m with a long lens (85 mm or more) or zoomed in, so there is no perspective.
- Frame level, arms open.
- Background: a transparent PNG cut-out is best. Otherwise plain white, seamless, with **no floor, no reflection and no shadow** under the frame. For silver, white or clear frames, use a mid-grey background so the thin rim stands out.
- Soft, even light: no bright glare along the rims.
- At least 2000 px wide, the frame filling 70–90% of the width, nothing touching the edges.
- Optical frames with clear demo lenses (or none); sunglasses with their real lenses.
- No watermark, text, props or model wearing the frame. The maker's name printed on a sunglass lens stays: it is kept (you must have the right to show the brand).

**Side photo** (one arm, recommended)
- The arm's outside face, hinge on the left, laid flat and fully open, camera square to it.
- Same background and size rules.

**Details per frame**
- SKU and name.
- Size as printed inside the arm, for example `52□18 145` (lens width, bridge, arm length in mm).
- Lens height in mm, if you have it.
- Material (acetate or metal) and the lens colour.

**Not usable:** three-quarter or angled views, catalogue shots on a shiny floor, lifestyle photos, photos on a face, small web thumbnails (under about 1500 px), coloured or gradient backgrounds.

## Also tell us

- **Lens options** the shopper can choose for each frame: clear, grey, brown, green or mirror. Only those you sell: without a list a clear frame is shown with clear lenses, and sunglasses with their own colour.
- **Colourways:** each colour is its own SKU, with its own front photo.

## Routes to a 3D model

| Route | What you send | Quality | Time |
|---|---|---|---|
| **Front photo** (the spreadsheet above) | A straight-on front photo and the printed size | True size, real colours and pattern; the front's curve, arms and hinges are standard parts | Same day |
| **Manufacturer CAD** | The frame's design files from your supplier (STEP, IGES, OBJ, FBX or GLB). Frame makers design every frame in CAD, so ask your supplier: it usually costs nothing | Exact, including arms, hinges and engravings | About a day per frame |
| **Ready-made model** | A GLB that follows the model rules below, from your own 3D studio | Exact if the rules are followed | Same day once it passes the checks |
| **3D artist** | Front, side and three-quarter photos | For rimless and unusual frames | A few days per frame, quoted per frame |

Send files through a shared folder (Google Drive, Dropbox or similar), one folder per SKU, named with the SKU.

## Model rules (CAD and ready-made models)

The checks below run automatically on every model. A model that fails any of them is not published.

**Scale and orientation**
- Units are **metres**, at **real size**: measurements must match the printed size within 1 mm.
- **+Y is up** and the **front faces +Z**, so a shopper facing the camera looks straight at the front.
- The **origin** (0, 0, 0) is where the bridge rests on the nose.

**Named parts**, so the try-on can fit and animate them:
- `front`: the rims and bridge.
- `lens_L` and `lens_R`: each lens as its own mesh. Their materials are replaced by our physically based lenses, so model only the shape. Sunglasses may carry their own lens: its colour as vertex colours on both meshes (darker at the top for a graded lens), and the tint name it is sold under (`grey`, `brown`, `green`) as `extras.tint` on the lens material.
- `mark` (optional): an empty node at the origin holding one small see-through mesh, the maker's name printed on a lens, laid on it the way round the product photo shows it. The try-on moves it to the other lens, turned round, wherever it shows the shopper as in a mirror, so it always reads the right way and stays on the same side of the picture.
- `temple_L` and `temple_R`: each arm, with its **origin at the hinge**. The try-on turns arms at the hinge so they rest against the head.
- `pad_L` and `pad_R`: empty nodes where the frame touches the sides of the nose.
- `ear_L` and `ear_R`: empty nodes where each arm rests on the ear, as **children of their arm**.

`_L` is the wearer's left (+X).

**Materials and size**
- PBR metal/roughness materials. Acetate can use clearcoat, and translucent acetate can use transmission.
- Textures at most 1024 px.
- At most **500 KB** after our compression, which is usually 30,000 to 60,000 triangles before it. No hidden internal geometry.

You can check a model yourself before sending it:

```sh
sh tools/optimize.sh your-frame.glb out.glb
```

It reports any missing part, failed validation or size over budget.

## What happens next

1. We run the checks and compare the model with the printed measurements.
2. We seat the frame on test faces and adjust where it rests on the nose.
3. We add it to your catalogue, run the tests and release it: about an hour, for one frame or for thirty.
4. The "Try on" button for that SKU appears on your website and in your app automatically. Buttons for SKUs without a model stay hidden.

If a model changes later, send the new version. It is published under a new version number, so shoppers never see a cached old one.
