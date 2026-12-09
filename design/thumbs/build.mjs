// CleverHub thumbnail generator.
// Reads design/thumbs/manifest.json (one entry per tool) and writes app/thumbs/<tool-id>.webp (640×360).
//
//   node design/thumbs/build.mjs                 build every thumbnail
//   node design/thumbs/build.mjs pdf-small ...   build only these ids
//   node design/thumbs/build.mjs --cat pdf       build one category
//
// Manifest entry: { id, cat, pose, words: [] | ['SMALLER'] | ['MAKE IT', 'SMALLER'], layout: 'left'|'right'|'hero' }
//   pose   → design/brand/poses/<pose>.png (every pose holds its prop on the viewer's right; it is mirrored for 'right')
//   layout → 'left': sprout on the left, cut off by the left and bottom edges, words on the right
//            'right': mirrored
//            'hero': no words, sprout big and off-centre, cut off by the bottom edge
// Background = the category colour from app/registry.js CATS, with a soft light behind the sprout and a vignette.
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const OUT = path.join(ROOT, 'app/thumbs');
const W = 640, H = 360;

GlobalFonts.registerFromPath(path.join(here, 'node_modules/public-sans/binaries/webfonts/PublicSans-Black.ttf'), 'Public Sans Black');
const { CATS } = await import(path.join(ROOT, 'app/registry.js'));
const manifest = JSON.parse(await readFile(path.join(here, 'manifest.json'), 'utf8'));

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const LIME = '#A8D63C';

const poseCache = new Map();
async function pose(name) {
  if (!poseCache.has(name)) poseCache.set(name, await loadImage(path.join(ROOT, 'design/brand/poses', `${name}.png`)));
  return poseCache.get(name);
}

function background(ctx, color, cx, cy) {
  const c = hex(color);
  ctx.fillStyle = rgb(mix(c, [0, 0, 0], 0.08));
  ctx.fillRect(0, 0, W, H);
  // Soft studio light behind the sprout
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, W * 0.62);
  g.addColorStop(0, rgb(mix(c, [255, 255, 255], 0.30)));
  g.addColorStop(0.45, rgb(mix(c, [255, 255, 255], 0.08)));
  g.addColorStop(1, rgb(mix(c, [0, 0, 0], 0.18)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Vignette for depth
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.30)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}

function drawSprout(ctx, img, { x, y, h, flip }) {
  const w = img.width * (h / img.height);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  if (flip) { ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0, w, h); }
  else ctx.drawImage(img, x, y, w, h);
  ctx.restore();
  return w;
}

// Words: line 1 white; line 2 (if any) black on a lime bar, like a highlighter. Fit to the box.
function drawWords(ctx, words, box) {
  const lines = words;  // written as they should appear (usually capitals)
  const font = s => `${s}px "Public Sans Black"`;
  const maxSize = lines.length === 1 ? 132 : 92;
  const sizes = lines.map(t => {
    let s = maxSize;
    ctx.font = font(s);
    while (s > 30 && ctx.measureText(t).width > box.w * (lines.length > 1 && t === lines[1] ? 0.86 : 1)) { s -= 2; ctx.font = font(s); }
    return s;
  });
  const size = Math.min(...sizes);            // same size for both lines: calmer
  const lineH = size * 1.06;
  const total = lineH * lines.length + (lines.length > 1 ? size * 0.12 : 0);
  let y = box.y + (box.h - total) / 2;
  ctx.textBaseline = 'top';
  ctx.textAlign = box.align;
  const ax = box.align === 'left' ? box.x : box.x + box.w;
  lines.forEach((t, i) => {
    ctx.font = font(size);
    const m = ctx.measureText(t);
    if (i === 1) {
      const padX = size * 0.16, top = y + size * 0.02, bh = size * 1.0;
      const bx = box.align === 'left' ? ax - padX : ax - m.width - padX;
      ctx.fillStyle = LIME;
      ctx.beginPath(); ctx.roundRect(bx, top - size * 0.04, m.width + padX * 2, bh, size * 0.14); ctx.fill();
      ctx.fillStyle = '#141414';
      ctx.fillText(t, ax + (box.align === 'left' ? 0 : 0), y + size * 0.03);
      y += lineH + size * 0.12;
    } else {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(t, ax, y);
      ctx.restore();
      y += lineH;
    }
  });
}

export async function render(entry) {
  const cat = CATS[entry.cat];
  if (!cat) throw new Error(`Unknown category ${entry.cat} for ${entry.id}`);
  const img = await pose(entry.pose);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const words = (entry.words || []).filter(Boolean).slice(0, 2);
  const layout = words.length ? (entry.layout === 'right' ? 'right' : 'left') : (entry.layout === 'right' || entry.layout === 'hero-right' ? 'hero-right' : 'hero');
  const aspect = img.width / img.height;

  if (layout === 'hero' || layout === 'hero-right') {
    const h = H * 1.0, w = h * aspect;
    const flip = layout === 'hero-right';
    const x = flip ? W * 0.56 - w / 2 : W * 0.44 - w / 2;
    background(ctx, cat.color, x + w / 2, H * 0.45);
    drawSprout(ctx, img, { x, y: H * 1.04 - h, h, flip });
  } else {
    // Make room for the words: they should be at least ~88 px tall. Push the sprout further off the edge,
    // then shrink it a little, until the longest line fits.
    const pad = 28;
    ctx.font = '76px "Public Sans Black"';
    const need = Math.max(...words.map(t => ctx.measureText(t).width)) * (words.length > 1 ? 0.9 : 1);
    let h = H * 1.0, w = h * aspect, out = 0.16;
    const room = () => W - pad - 18 - w * (1 - out);
    while (room() < need && out < 0.30) out += 0.02;
    while (room() < need && h > H * 0.88) { h -= 6; w = h * aspect; }
    const left = layout === 'left';
    const x = left ? -w * out : W - w * (1 - out);
    background(ctx, cat.color, left ? W * 0.30 : W * 0.70, H * 0.45);
    drawSprout(ctx, img, { x, y: H * 1.07 - h, h, flip: !left });
    const bw = Math.max(160, room());
    const box = left ? { x: W - pad - bw, y: 0, w: bw, h: H, align: 'left' } : { x: pad, y: 0, w: bw, h: H, align: 'right' };
    drawWords(ctx, words, box);
  }
  return canvas;
}

const args = process.argv.slice(2);
let list = manifest.entries;
if (args[0] === '--cat') list = list.filter(e => e.cat === args[1]);
else if (args.length) list = list.filter(e => args.includes(e.id));
await mkdir(OUT, { recursive: true });
let n = 0;
const skipped = [];
for (const e of list) {
  let canvas;
  try { canvas = await render(e); } catch (err) { skipped.push(`${e.id} (${err.message.slice(0, 60)})`); continue; }
  await writeFile(path.join(OUT, `${e.id}.webp`), await canvas.encode('webp', 80));
  n++;
}
console.log(`${n} thumbnails → app/thumbs/`);
if (skipped.length) console.warn(`Skipped ${skipped.length} (the app shows the old glyph for these):\n  ${skipped.join('\n  ')}`);
