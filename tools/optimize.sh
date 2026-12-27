#!/bin/sh
# Compress one frame GLB for the web, then check it still meets the frame contract.
# optimize's defaults are unsafe for frames: simplify thins geometry, flatten/join merge the named
# parts, palette merges lens + frame materials, and prune deletes the empty pad_/ear_ marker nodes.
set -e
in=$1 out=$2
mkdir -p "$(dirname "$out")"
# Lossy WebP for the colour only: a normal map's 8×8 block artefacts show as a quilted rim, so it (and a browline's
# metal mask) keep every dot, as lossless WebP (a quarter smaller than PNG). Textures first: a later pass would write the
# file back without its meshopt compression.
npx gltf-transform webp "$in" "$out" --slots "baseColor*"
npx gltf-transform webp "$out" "$out" --slots "!(baseColor*)" --lossless true --effort 100
npx gltf-transform optimize "$out" "$out" \
  --compress meshopt --texture-compress false --texture-size 1024 \
  --simplify false --flatten false --join false --palette false --instance false --prune false
report=$(npx gltf-transform validate "$out") # always exits 0, so read the report
echo "$report" | grep -q "No errors found" || { echo "$report"; exit 1; }
node tools/check-glb.mjs "$out"
