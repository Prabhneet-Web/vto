import { strandsFrom } from './strands';

// A strip photo's hairs traced off the main thread (lashes.ts set): 50–200 ms the live picture would otherwise stall.
onmessage = ({ data: { img, density } }: MessageEvent<{ img: ImageData; density?: number }>) => {
  const s = strandsFrom(img.data, img.width, img.height, density);
  postMessage(s, { transfer: [s.pts.buffer, s.width.buffer, s.rgb.buffer, s.missed.buffer] });
};
