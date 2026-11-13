#!/bin/sh
# Self-host MediaPipe (pinned): wasm from the npm package, face model from Google, checked by hash.
set -e
V=1.2.2
D=public/mediapipe/$V
FULL=assets-src/face_landmarker-float16-1.task
mkdir -p "$D" assets-src
cp node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.* "$D/"
if [ ! -f "$FULL" ]; then
  curl -sfL -o "$FULL" https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
fi
echo "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff  $FULL" | shasum -a 256 -c -s \
  || { rm -f "$FULL"; echo "face_landmarker.task hash mismatch" >&2; exit 1; }

# Drop the face-expression model (blendshapes, 955 KB, unused) from the bundle: shoppers download ~0.85 MB less.
# It is the last entry, so everything before it is kept byte for byte (TFLite needs its 4-byte data alignment,
# which `zip -d` loses) and only the zip index is rewritten.
node --input-type=module - "$FULL" "$D/face_landmarker.task" face_blendshapes.tflite <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';
const [src, out, drop] = process.argv.slice(2);
const d = readFileSync(src);
const eocd = d.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
const [count, cdSize, cdOff] = [d.readUInt16LE(eocd + 10), d.readUInt32LE(eocd + 12), d.readUInt32LE(eocd + 16)];
const base = eocd - cdSize - cdOff; // this bundle starts with padding bytes
const keep = [];
let cut = 0;
for (let p = base + cdOff, i = 0; i < count; i++) {
  const nameLen = d.readUInt16LE(p + 28);
  const len = 46 + nameLen + d.readUInt16LE(p + 30) + d.readUInt16LE(p + 32);
  if (d.toString('utf8', p + 46, p + 46 + nameLen) === drop) cut = base + d.readUInt32LE(p + 42);
  else keep.push(d.subarray(p, p + len));
  p += len;
}
if (!cut || keep.some((e) => base + e.readUInt32LE(42) > cut)) throw new Error(`${drop} must be the bundle's last entry`);
const cd = Buffer.concat(keep);
const end = Buffer.from(d.subarray(eocd, eocd + 22));
end.writeUInt16LE(keep.length, 8);
end.writeUInt16LE(keep.length, 10);
end.writeUInt32LE(cd.length, 12);
end.writeUInt32LE(cut - base, 16);
end.writeUInt16LE(0, 20);
writeFileSync(out, Buffer.concat([d.subarray(0, cut), cd, end]));
EOF
echo "4edf2c158cd43791dbe44e172fc19888b83f280c11f6d84489d92a24e66c6a82  $D/face_landmarker.task" | shasum -a 256 -c -s \
  || { echo "trimmed face_landmarker.task hash mismatch" >&2; exit 1; }

# Hair segmenter (hair over the temples), pinned like the face model.
if [ ! -f "$D/hair_segmenter.tflite" ]; then
  curl -sfL -o "$D/hair_segmenter.tflite" \
    https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite
fi
echo "2628cf3ce5f695f604cbea2841e00befcaa3624bf80caf3664bef2656d59bf84  $D/hair_segmenter.tflite" | shasum -a 256 -c -s \
  || { rm -f "$D/hair_segmenter.tflite"; echo "hair_segmenter.tflite hash mismatch" >&2; exit 1; }

# Selfie segmenter (person vs background, 250 KB): beside the face, a wall behind the head is neither skin nor a
# covering, and the ear check must not take it for a turban.
if [ ! -f "$D/selfie_segmenter.tflite" ]; then
  curl -sfL -o "$D/selfie_segmenter.tflite" \
    https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite
fi
echo "191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b  $D/selfie_segmenter.tflite" | shasum -a 256 -c -s \
  || { rm -f "$D/selfie_segmenter.tflite"; echo "selfie_segmenter.tflite hash mismatch" >&2; exit 1; }
