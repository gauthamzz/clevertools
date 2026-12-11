// CleverTools thumbnail generator.
// Reads design/thumbs/manifest.json (one entry per tool) and writes
//   app/thumbs/<tool-id>.webp   640×360, the card thumbnail (keep name and size stable: also used as og:image)
//   app/thumbs/og/<tool-id>.jpg 1200×630, the social-share version (no time badge, so no clear corner)
//
//   node design/thumbs/build.mjs                 build every thumbnail
//   node design/thumbs/build.mjs pdf-small ...   build only these ids
//   node design/thumbs/build.mjs --cat pdf       build one category
//
// Manifest entry: { id, cat, pose, words: [] | ['SMALLER'] | ['KEEP', 'PAGES'], layout }
//   pose   → design/brand/poses/<pose>.webp (every pose holds its prop on the viewer's right; mirrored when the sprout is on the right)
//   layout, with words:    'left'        big sprout cut off by the left and bottom edges, words on the right
//                          'small-right' small full-body sprout standing on the right, words on the left
//                          'peek'        close-up: the sprout's face rising from the bottom-left, words on the right
//           without words: 'hero'        big sprout, off-centre, cut off by the bottom edge
//                          'hero-small'  small full-body sprout in the middle with a soft floor shadow
// The app puts the time badge in the bottom-right corner, so no layout lets the sprout into that corner.
// Background = the category colour from app/registry.js CATS, with a soft light behind the sprout and a vignette.
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const OUT = path.join(ROOT, 'app/thumbs');
const SIZES = { card: { W: 640, H: 360, badge: true }, og: { W: 1200, H: 630, badge: false } };

GlobalFonts.registerFromPath(path.join(here, 'node_modules/public-sans/binaries/webfonts/PublicSans-Black.ttf'), 'Public Sans Black');
const { CATS } = await import(path.join(ROOT, 'app/registry.js'));
const manifest = JSON.parse(await readFile(path.join(here, 'manifest.json'), 'utf8'));

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const LIME = '#A8D63C';

const poseCache = new Map();
async function pose(name) {
  if (!poseCache.has(name)) poseCache.set(name, await loadImage(path.join(ROOT, 'design/brand/poses', `${name}.webp`)));
  return poseCache.get(name);
}

function background(ctx, color, cx, cy, W, H) {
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

function drawSprout(ctx, img, { x, y, h, flip, k, floor }) {
  const w = img.width * (h / img.height);
  if (floor) { // a soft contact shadow under a full-body sprout
    const g = ctx.createRadialGradient(x + w / 2, y + h, 1, x + w / 2, y + h, w * 0.42);
    g.addColorStop(0, 'rgba(0,0,0,0.30)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(x + w / 2, y + h - 4 * k); ctx.scale(1, 0.16); ctx.translate(-(x + w / 2), -(y + h));
    ctx.fillStyle = g; ctx.fillRect(x - w * 0.1, y + h - w * 0.5, w * 1.2, w); ctx.restore();
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 28 * k;
  ctx.shadowOffsetY = 10 * k;
  if (flip) { ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0, w, h); }
  else ctx.drawImage(img, x, y, w, h);
  ctx.restore();
  return w;
}

// Words: line 1 white; line 2 (if any) black on a lime bar, like a highlighter. Fit to the box.
function drawWords(ctx, lines, box, k) {
  const font = s => `${s}px "Public Sans Black"`;
  const maxSize = (lines.length === 1 ? 132 : 92) * k;
  const sizes = lines.map((t, i) => {
    let s = maxSize;
    ctx.font = font(s);
    while (s > 30 * k && ctx.measureText(t).width > box.w * (i === 1 ? 0.88 : 1)) { s -= 2; ctx.font = font(s); }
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
      const padX = size * 0.16;
      const bx = box.align === 'left' ? ax - padX : ax - m.width - padX;
      ctx.fillStyle = LIME;
      ctx.beginPath(); ctx.roundRect(bx, y - size * 0.02, m.width + padX * 2, size, size * 0.14); ctx.fill();
      ctx.fillStyle = '#141414';
      ctx.fillText(t, ax, y + size * 0.03);
      y += lineH + size * 0.12;
    } else {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 14 * k; ctx.shadowOffsetY = 4 * k;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(t, ax, y);
      ctx.restore();
      y += lineH;
    }
  });
}

const widest = (ctx, lines, px) => { ctx.font = `${px}px "Public Sans Black"`; return Math.max(...lines.map(t => ctx.measureText(t).width)); };

export async function render(entry, { W, H, badge }) {
  const cat = CATS[entry.cat];
  if (!cat) throw new Error(`Unknown category ${entry.cat} for ${entry.id}`);
  const img = await pose(entry.pose);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const k = H / 360, pad = 28 * k;
  const words = (entry.words || []).filter(Boolean).slice(0, 2);
  let layout = entry.layout || 'left';
  if (words.length && !['left', 'small-right', 'peek'].includes(layout)) layout = 'left';
  if (!words.length && !['hero', 'hero-small'].includes(layout)) layout = 'hero';
  const aspect = img.width / img.height;
  // The time badge's corner (bottom-right) stays free of the sprout. Words never reach it either.
  const corner = badge ? { x: W - 132 * k, y: H - 54 * k } : { x: W, y: H };
  const keepCorner = r => { if (r.y + r.h > corner.y && r.x + r.w > corner.x) r.x -= r.x + r.w - corner.x; return r; };
  const textBottom = badge ? corner.y : H;
  // Words should be at least ~76 px tall (at 640×360): measure what they need.
  const need = words.length ? widest(ctx, words, 76 * k) * (words.length > 1 ? 0.9 : 1) : 0;

  if (layout === 'hero') {
    const h = H, w = h * aspect;
    const r = keepCorner({ x: W * 0.44 - w / 2, y: H * 1.04 - h, w, h });
    background(ctx, cat.color, r.x + w / 2, H * 0.45, W, H);
    drawSprout(ctx, img, { ...r, k });
  } else if (layout === 'hero-small') {
    const h = H * 0.8, w = h * aspect;
    const r = keepCorner({ x: W * 0.5 - w / 2, y: H * 0.92 - h, w, h });
    background(ctx, cat.color, W * 0.5, H * 0.5, W, H);
    drawSprout(ctx, img, { ...r, k, floor: true });
  } else if (layout === 'small-right') {
    let h = H * 0.76, w = h * aspect;
    const xFor = () => W - w - W * 0.035;
    while (xFor() - 18 * k - pad < need && h > H * 0.66) { h -= 4 * k; w = h * aspect; }
    const r = { x: xFor(), y: (badge ? corner.y - 6 * k : H * 0.9) - h, w, h };
    background(ctx, cat.color, r.x + w / 2, H * 0.5, W, H);
    drawSprout(ctx, img, { ...r, k, flip: true, floor: true });
    drawWords(ctx, words, { x: pad, y: 0, w: Math.max(150 * k, r.x - 18 * k - pad), h: H, align: 'right' }, k);
  } else if (layout === 'peek') {
    let h = H * 1.32, w = h * aspect, out = 0.22;
    const room = () => W - pad - 18 * k - (w * (1 - out));
    while (room() < need && out < 0.36) out += 0.02;
    const r = { x: -w * out, y: H * 0.68 - h * 0.57, w, h };
    background(ctx, cat.color, W * 0.28, H * 0.6, W, H);
    drawSprout(ctx, img, { ...r, k });
    const bw = Math.max(150 * k, room());
    drawWords(ctx, words, { x: W - pad - bw, y: 0, w: bw, h: textBottom, align: 'left' }, k);
  } else { // left
    let h = H, w = h * aspect, out = 0.16;
    const room = () => W - pad - 18 * k - w * (1 - out);
    while (room() < need && out < 0.30) out += 0.02;
    while (room() < need && h > H * 0.88) { h -= 6 * k; w = h * aspect; }
    const r = { x: -w * out, y: H * 1.07 - h, w, h };
    background(ctx, cat.color, W * 0.30, H * 0.45, W, H);
    drawSprout(ctx, img, { ...r, k });
    const bw = Math.max(160 * k, room());
    drawWords(ctx, words, { x: W - pad - bw, y: 0, w: bw, h: textBottom, align: 'left' }, k);
  }
  return canvas;
}

const args = process.argv.slice(2);
let list = manifest.entries;
if (args[0] === '--cat') list = list.filter(e => e.cat === args[1]);
else if (args.length) list = list.filter(e => args.includes(e.id));
await mkdir(path.join(OUT, 'og'), { recursive: true });
let n = 0;
const skipped = [];
for (const e of list) {
  try {
    const card = await render(e, SIZES.card);
    await writeFile(path.join(OUT, `${e.id}.webp`), await card.encode('webp', 80));
    const og = await render(e, SIZES.og);
    await writeFile(path.join(OUT, 'og', `${e.id}.jpg`), await og.encode('jpeg', 84));
    n++;
  } catch (err) { skipped.push(`${e.id} (${err.message.slice(0, 60)})`); }
}
console.log(`${n} thumbnails → app/thumbs/<id>.webp (640×360) and app/thumbs/og/<id>.jpg (1200×630)`);
if (skipped.length) console.warn(`Skipped ${skipped.length} (the app shows the old glyph for these):\n  ${skipped.join('\n  ')}`);
