// Cleans a raw Codex hero render (design/brand/hero-src/*.png) into a web image, like poses.mjs does for the pose library:
// clears the faint haze in the transparent area, drops stray specks, softens the fringe, trims and saves as WebP.
//   node design/thumbs/hero-clean.mjs design/brand/hero-src/drop-1.png design/brand/drop-hero.webp [maxWidth=1400]
// Used for the store look's home drop card (design/store.css).
import sharp from 'sharp';
import path from 'node:path';

const [src, out, maxW = 1400] = process.argv.slice(2);
if (!src || !out) { console.error('usage: node hero-clean.mjs <src.png> <out.webp> [maxWidth]'); process.exit(1); }
const { data, info } = await sharp(path.resolve(src)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info, n = W * H;
// A white background (Codex's fallback when transparency fails): flood it away from the edges, with a soft edge
let opaque = 0; for (let i = 0; i < n; i++) if (data[i * 4 + 3] > 250) opaque++;
if (opaque > n * 0.9) {
  const seen = new Uint8Array(n), q = [], light = i => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  for (let x = 0; x < W; x++) q.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) q.push(y * W, y * W + W - 1);
  while (q.length) {
    const i = q.pop(); if (seen[i]) continue; const l = light(i); if (l < 228) continue;
    seen[i] = 1; data[i * 4 + 3] = l > 244 ? 0 : Math.round(255 * (244 - l) / 16);
    const x = i % W; if (x > 0) q.push(i - 1); if (x < W - 1) q.push(i + 1); if (i >= W) q.push(i - W); if (i < n - W) q.push(i + W);
  }
}
for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 48) data[i * 4 + 3] = 0;
// keep only shapes at least 0.5% of the biggest one (the cards float apart, so not only the biggest)
const label = new Int32Array(n).fill(-1), sizes = [];
for (let s = 0; s < n; s++) {
  if (label[s] !== -1 || data[s * 4 + 3] === 0) continue;
  const id = sizes.length; let count = 0; const q = [s]; label[s] = id;
  while (q.length) {
    const i = q.pop(); count++; const x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < n - W ? i + W : -1])
      if (j >= 0 && label[j] === -1 && data[j * 4 + 3] > 0) { label[j] = id; q.push(j); }
  }
  sizes.push(count);
}
const biggest = Math.max(...sizes);
for (let i = 0; i < n; i++) if (label[i] >= 0 && sizes[label[i]] < biggest * 0.005) data[i * 4 + 3] = 0;
for (let i = 0; i < n; i++) { const a = data[i * 4 + 3]; if (a > 0 && a < 160) data[i * 4 + 3] = Math.round(a * 0.8); }
const trimmed = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer();
const meta = await sharp(trimmed).metadata();
await sharp(trimmed).resize({ width: Math.min(+maxW, meta.width) }).webp({ quality: 84, alphaQuality: 90 }).toFile(path.resolve(out));
const m = await sharp(path.resolve(out)).metadata();
console.log(`${out}: ${m.width}×${m.height}`);
