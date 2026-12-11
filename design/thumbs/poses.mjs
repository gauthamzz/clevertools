// Cleans the raw Codex renders in design/brand/poses-src/*.webp (or .png) into design/brand/poses/<pose>.webp:
// removes the faint haze/specks the generator leaves in the transparent area, keeps only the main shapes,
// trims to the content and records the size in design/brand/poses/poses.json.
// Run: node design/thumbs/poses.mjs        (from the repo root, or anywhere)
import sharp from 'sharp';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const POSES = path.resolve(here, '../brand/poses');
const SRC = path.resolve(here, '../brand/poses-src');
const DESC = JSON.parse(await readFile(path.join(here, 'pose-notes.json'), 'utf8'));

async function clean(file) {
  let img = sharp(file).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const n = W * H;
  // 1. A white background (no alpha) → key it out from the edges.
  let opaque = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] > 250) opaque++;
  if (opaque > n * 0.97) {
    const seen = new Uint8Array(n), q = [];
    const white = i => data[i * 4] > 238 && data[i * 4 + 1] > 238 && data[i * 4 + 2] > 238;
    for (let x = 0; x < W; x++) { q.push(x, (H - 1) * W + x); }
    for (let y = 0; y < H; y++) { q.push(y * W, y * W + W - 1); }
    while (q.length) {
      const i = q.pop();
      if (seen[i] || !white(i)) continue;
      seen[i] = 1; data[i * 4 + 3] = 0;
      const x = i % W, y = (i / W) | 0;
      if (x > 0) q.push(i - 1); if (x < W - 1) q.push(i + 1);
      if (y > 0) q.push(i - W); if (y < H - 1) q.push(i + W);
    }
  }
  // 2. Drop faint haze.
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 48) data[i * 4 + 3] = 0;
  // 3. Keep only big connected shapes (removes stray specks).
  const label = new Int32Array(n).fill(-1), sizes = [];
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1 || data[s * 4 + 3] === 0) continue;
    const id = sizes.length; let count = 0; const q = [s]; label[s] = id;
    while (q.length) {
      const i = q.pop(); count++;
      const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && label[j] === -1 && data[j * 4 + 3] > 0) { label[j] = id; q.push(j); }
      }
    }
    sizes.push(count);
  }
  const biggest = Math.max(...sizes);
  for (let i = 0; i < n; i++) if (label[i] >= 0 && sizes[label[i]] < biggest * 0.01) data[i * 4 + 3] = 0;
  // 4. Soften the lime fringe: semi-transparent edge pixels keep their colour but lose a little alpha.
  for (let i = 0; i < n; i++) { const a = data[i * 4 + 3]; if (a > 0 && a < 160) data[i * 4 + 3] = Math.round(a * 0.8); }
  const out = sharp(data, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 });
  const buf = await out.png().toBuffer({ resolveWithObject: true });
  // Make the longest side at most 900 px: plenty for 2× thumbnails, smaller repo.
  const scale = Math.min(1, 900 / Math.max(buf.info.width, buf.info.height));
  const final = await sharp(buf.data).resize(Math.round(buf.info.width * scale)).webp({ quality: 92, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
  return final;
}

const files = (await readdir(SRC)).filter(f => /\.(webp|png)$/.test(f)).sort();
const manifest = [];
for (const f of files) {
  const pose = f.replace(/\.(webp|png)$/, '');
  const { data, info } = await clean(path.join(SRC, f));
  await writeFile(path.join(POSES, `${pose}.webp`), data);
  manifest.push({ pose, file: `design/brand/poses/${pose}.webp`, width: info.width, height: info.height, facing: 'right', ...(DESC[pose] || {}) });
  console.log(pose.padEnd(14), `${info.width}×${info.height}`);
}
await writeFile(path.join(POSES, 'poses.json'), JSON.stringify({
  about: 'CleverTools sprout pose library. Generated with Codex image generation from design/brand/mascot-hero.webp + moods/idle.png, cleaned by design/thumbs/poses.mjs. Every pose holds its prop on the viewer\'s right ("facing": "right"); mirror it for the other side.',
  poses: manifest,
}, null, 2));
console.log(`${manifest.length} poses → design/brand/poses/poses.json`);
