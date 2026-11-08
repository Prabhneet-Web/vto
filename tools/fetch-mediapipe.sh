#!/bin/sh
# Self-host MediaPipe (pinned): wasm from the npm package, face model from Google, checked by hash.
set -e
V=1.2.2
D=public/mediapipe/$V
mkdir -p "$D"
cp node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.* "$D/"
if [ ! -f "$D/face_landmarker.task" ]; then
  curl -sfL -o "$D/face_landmarker.task" \
    https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
fi
echo "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff  $D/face_landmarker.task" | shasum -a 256 -c -s \
  || { rm -f "$D/face_landmarker.task"; echo "face_landmarker.task hash mismatch" >&2; exit 1; }
