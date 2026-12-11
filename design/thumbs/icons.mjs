// CleverTools square tool icons, for the "store" look (?ui=store, design/store.css).
// Reads design/thumbs/manifest.json (same pose per tool as the card thumbnail) and writes
//   app/thumbs/icon/<tool-id>.webp   256×256, no rounded corners (the app rounds them in CSS)
//
// There are ~40 poses for ~500 tools, so neighbours in a list would look alike. Each icon therefore varies, by its place in its
// category, in three ways: the framing (whole sprout · close on the prop · face peeking up · mirrored), the tint of the category
// colour and the shape behind it; and it carries the tool's own short mark (its glyph from app/jobs: "2FA", "SSH", "PDF") on a lime tag (a manifest entry's "tag" wins, for tools whose glyph can't be read in Node or isn't in the font).
//
//   node design/thumbs/icons.mjs                 build every icon
//   node design/thumbs/icons.mjs pdf-small ...   build only these ids
//   node design/thumbs/icons.mjs --cat pdf       build one category
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const OUT = path.join(ROOT, 'app/thumbs/icon');
const S = 256;
GlobalFonts.registerFromPath(path.join(here, 'node_modules/public-sans/binaries/webfonts/PublicSans-Black.ttf'), 'Public Sans Black');

const { CATS } = await import(path.join(ROOT, 'app/registry.js'));
// Each tool's glyph, read in a separate process (loading app/jobs changes globals that the image loader needs). Tools that need a browser to load get the manifest's word instead.
const GLYPH = (() => { try { return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
  `const r = await import(${JSON.stringify(path.join(ROOT, 'app/registry.js'))}); try { await (await import(${JSON.stringify(path.join(ROOT, 'app/jobs/index.js'))})).loadAll(); } catch {}
   process.stdout.write(JSON.stringify(Object.fromEntries([...r.JOBS.values()].map(j => [j.id, j.glyph || '']))));`], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch { return {}; } })();
const manifest = JSON.parse(await readFile(path.join(here, 'manifest.json'), 'utf8'));

// ── Colour ──
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function hsl([r, g, b]) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return [h, s, l]; }
function fromHsl([h, s, l]) { const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; }
const shift = (c, dh, dl) => { const [h, s, l] = hsl(c); return fromHsl([(h + dh / 360 + 1) % 1, s, Math.max(0.12, Math.min(0.62, l + dl))]); };
const TINTS = [[0, 0], [-16, 0.07], [14, -0.05], [-6, 0.13], [22, 0.02], [8, -0.1]]; // hue°, lightness

const cache = new Map();
const pose = name => { if (!cache.has(name)) cache.set(name, loadImage(path.join(ROOT, 'design/brand/poses', `${name}.webp`))); return cache.get(name); };

function backdrop(ctx, base, shape) {
  const g = ctx.createLinearGradient(0, 0, S * 0.3, S);
  g.addColorStop(0, rgb(mix(base, [255, 255, 255], 0.2))); g.addColorStop(1, rgb(mix(base, [0, 0, 0], 0.14)));
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const light = rgb(mix(base, [255, 255, 255], 0.32), 0.55);
  ctx.save(); ctx.fillStyle = light; ctx.strokeStyle = light;
  if (shape === 0) { ctx.beginPath(); ctx.arc(S * 0.72, S * 0.3, S * 0.42, 0, Math.PI * 2); ctx.fill(); }                       // a sun
  else if (shape === 1) { ctx.beginPath(); ctx.moveTo(0, S * 0.62); ctx.lineTo(S, S * 0.28); ctx.lineTo(S, S); ctx.lineTo(0, S); ctx.fill(); } // a hill
  else if (shape === 2) { ctx.lineWidth = S * 0.05; for (const r of [0.22, 0.38, 0.54]) { ctx.beginPath(); ctx.arc(S * 0.5, S * 0.55, S * r, 0, Math.PI * 2); ctx.globalAlpha = 0.5; ctx.stroke(); } } // rings
  else { ctx.beginPath(); ctx.roundRect(S * 0.12, S * 0.12, S * 0.76, S * 0.76, S * 0.2); ctx.fill(); }                        // a soft tile
  ctx.restore();
}

function sprout(ctx, img, { x, y, h, flip = false, floor = false }) {
  const w = img.width * (h / img.height);
  if (floor) {
    const sh = ctx.createRadialGradient(x + w / 2, y + h, 1, x + w / 2, y + h, w * 0.42);
    sh.addColorStop(0, 'rgba(0,0,0,0.28)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(x + w / 2, y + h - 2); ctx.scale(1, 0.15); ctx.translate(-(x + w / 2), -(y + h));
    ctx.fillStyle = sh; ctx.fillRect(x - w * 0.1, y + h - w * 0.5, w * 1.2, w); ctx.restore();
  }
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.32)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6;
  if (flip) { ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0, w, h); } else ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

function tag(ctx, text) {
  if (!text) return;
  let size = 40; ctx.font = `${size}px "Public Sans Black"`;
  while (size > 22 && ctx.measureText(text).width > S * 0.52) { size -= 2; ctx.font = `${size}px "Public Sans Black"`; }
  const w = ctx.measureText(text).width, padX = size * 0.32, x = 18, y = 18, h = size * 1.12;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  ctx.fillStyle = '#A8D63C'; ctx.beginPath(); ctx.roundRect(x, y, w + padX * 2, h, h * 0.28); ctx.fill(); ctx.restore();
  ctx.fillStyle = '#141414'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + padX, y + h / 2 + size * 0.04);
}

async function render(entry, idx) {
  const cat = CATS[entry.cat];
  if (!cat) throw new Error(`unknown category ${entry.cat}`);
  const img = await pose(entry.pose);
  const canvas = createCanvas(S, S), ctx = canvas.getContext('2d');
  // Neighbours in a category differ in framing first, then tint, then the shape behind
  const frame = idx % 4, tint = TINTS[Math.floor(idx / 4 + idx) % TINTS.length], shape = (idx * 3 + 1) % 4;
  backdrop(ctx, shift(hex(cat.color), tint[0], tint[1]), shape);
  const a = img.width / img.height;
  if (frame === 0) { const h = S * 0.78; sprout(ctx, img, { x: (S - h * a) / 2, y: S * 0.94 - h, h, floor: true }); }          // whole sprout
  else if (frame === 1) { const h = S * 1.5, w = h * a; sprout(ctx, img, { x: S * 0.52 - w * 0.7, y: S * 0.56 - h * 0.6, h }); } // close on the prop
  else if (frame === 2) { const h = S * 1.02, w = h * a; sprout(ctx, img, { x: S * 0.5 - w * 0.5, y: S * 0.17, h, flip: true }); } // big and mirrored, standing below the edge
  else { const h = S * 0.84, w = h * a; sprout(ctx, img, { x: S * 0.98 - w, y: S * 1.02 - h, h, flip: true }); }                  // mirrored, to the right
  const w0 = (entry.words || [])[0];
  tag(ctx, (entry.tag || GLYPH[entry.id] || (w0 && w0.length <= 7 ? w0 : '') || '').trim());
  return canvas;
}

const args = process.argv.slice(2);
const index = new Map(), seen = {};
for (const e of manifest.entries) { seen[e.cat] = (seen[e.cat] || 0); index.set(e.id, seen[e.cat]++); }
let list = manifest.entries;
if (args[0] === '--cat') list = list.filter(e => e.cat === args[1]);
else if (args.length) list = list.filter(e => args.includes(e.id));
await mkdir(OUT, { recursive: true });
let n = 0; const skipped = [];
for (const e of list) {
  try { await writeFile(path.join(OUT, `${e.id}.webp`), await (await render(e, index.get(e.id))).encode('webp', 82)); n++; }
  catch (err) { if (process.env.DEBUG) console.error(err); skipped.push(`${e.id} (${String(err.message).slice(0, 60)})`); }
}
console.log(`${n} icons → app/thumbs/icon/<id>.webp (${S}×${S})`);
if (skipped.length) console.warn(`Skipped ${skipped.length}:\n  ${skipped.join('\n  ')}`);
