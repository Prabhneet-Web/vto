#!/bin/sh
# Compress one frame GLB for the web, then check it still meets the frame contract.
# optimize's defaults are unsafe for frames: simplify thins geometry, flatten/join merge the named
# parts, palette merges lens + frame materials, and prune deletes the empty pad_/ear_ marker nodes.
set -e
in=$1 out=$2
mkdir -p "$(dirname "$out")"
npx gltf-transform optimize "$in" "$out" \
  --compress meshopt --texture-compress webp --texture-size 1024 \
  --simplify false --flatten false --join false --palette false --instance false --prune false
report=$(npx gltf-transform validate "$out") # always exits 0, so read the report
echo "$report" | grep -q "No errors found" || { echo "$report"; exit 1; }
node tools/check-glb.mjs "$out"
