// How alike two pictures look, measured, so tools that make files smaller can prove "it looks the same".
// Shared by pdf-small, photo-small and photo-target. The maths runs in the CleverLang core cores/quality.clvr
// (SSIM on brightness at full resolution, exact integers; laws: SSIM(a,a)=1, symmetric, 0..1).
//
//   import * as Q from '../quality.js';
//   await Q.ssim(imageDataA, imageDataB)  → 0..1   (1 = identical; ≥ 0.985 ≈ no visible change)
//   await Q.measure(a, b)                 → { ssim, worst, at: { x, y }, colour }
//   Q.looksSame(m)                        → true when m meets the "no visible loss" bar
//   Q.matchWords(m.ssim)                  → 'Looks the same: 99.1% match'
// a and b are ImageData (or { data, width, height }) of the same size.
import * as L from './lib.js';

export const TARGET = 0.985;        // mean SSIM on brightness: about visually lossless
export const WORST_TARGET = 0.95;   // the worst 64×64 area must not be clearly damaged either
export const COLOUR_TARGET = 0.97;  // colour planes (Cb, Cr): catches colour smearing that brightness misses

const BIG = 1.5e6;   // pixels; on the page, bigger comparisons run in a worker so the page never freezes
const STRIP = 1024; // rows per piece for big pictures (a multiple of 64, so areas line up): the core never holds two whole 36 MP copies
const IN_WORKER = typeof document === 'undefined';
const api = () => L.core('quality');
const bytesOf = d => d instanceof Uint8Array ? d : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
const u32 = (o, i) => (o[i] | (o[i + 1] << 8) | (o[i + 2] << 16) | (o[i + 3] << 24)) >>> 0;
const same = (a, b) => { if (a.width !== b.width || a.height !== b.height) throw new Error('Pictures must be the same size to compare them.'); };
// GPU hook: setGpu(async (a, b, ch) => ({ mean, worst, x, y }) | null). It must match the integer core (cores/quality.clvr) within 1e-5.
let gpu = null;
export const setGpu = fn => { gpu = fn; };
// WebGPU SSIM (app/gpu.js, kernels in cores/quality.clvr → app/cores/quality.wgsl): identical results, ~8× faster on 12 MP.
// It returns null under 1 MP, for different sizes, or without WebGPU, and stats() falls back to the wasm core.
setGpu((a, b, ch) => import('./gpu.js').then(G => G.qualityGpu(a, b, ch)));
const parse = o => ({ mean: u32(o, 0) / 1e6, worst: u32(o, 4) / 1e6, x: u32(o, 8), y: u32(o, 12) });
async function piece(A, B, w, h, ch) {
  if (!IN_WORKER && w * h > BIG && typeof Worker !== 'undefined') return parse(await L.coreWorker('quality').ssimStats(A.slice(), B.slice(), w, h, ch));
  return parse((await api()).ssimStats(A, B, w, h, ch));
}
async function stats(a, b, ch) {
  same(a, b);
  if (gpu) { try { const r = await gpu(a, b, ch); if (r) return r; } catch { /* fall back to the core */ } }
  const W = a.width, H = a.height, A = bytesOf(a.data), B = bytesOf(b.data);
  if (H <= STRIP + 4 || W < 8) return piece(A, B, W, H, ch);
  // In strips of STRIP rows plus 4 overlapping rows: exactly the same 8×8 windows as the whole picture, each counted once.
  let sum = 0, n = 0, worst = 1, x = 0, y = 0;
  for (let y0 = 0; y0 < H; y0 += STRIP) {
    const h = Math.min(H - y0, STRIP + 4);
    if (h < 8) break;
    const r = await piece(A.subarray(y0 * W * 4, (y0 + h) * W * 4), B.subarray(y0 * W * 4, (y0 + h) * W * 4), W, h, ch);
    const cnt = (Math.floor(h / 4) - 1) * (Math.floor(W / 4) - 1);
    sum += r.mean * cnt; n += cnt;
    if (r.worst < worst) { worst = r.worst; x = r.x; y = r.y + y0; }
  }
  return { mean: n ? sum / n : 1, worst, x, y };
}

/** SSIM of the brightness of two pictures, 0..1. */
export async function ssim(a, b) { return (await stats(a, b, 0)).mean; }

/** Brightness SSIM, its worst 64×64 area (and where it is), and the colour SSIM (the lower of Cb and Cr). */
export async function measure(a, b, { colour = true } = {}) {
  const y = await stats(a, b, 0);
  let c = 1;
  if (colour) {
    // Colour detail is half resolution in JPEG and in the eye, so big pictures are compared at half size for colour.
    const [ca, cb] = a.width * a.height > 2e6 ? [half(a), half(b)] : [a, b];
    c = Math.min((await stats(ca, cb, 1)).mean, (await stats(ca, cb, 2)).mean);
  }
  return { ssim: y.mean, worst: y.worst, at: { x: y.x, y: y.y }, colour: c };
}
export const looksSame = (m, target = TARGET) => m.ssim >= target && m.worst >= Math.min(WORST_TARGET, target - 0.035) && m.colour >= Math.min(COLOUR_TARGET, target - 0.015);

// "99.1%": rounded down, so we never claim more than we measured.
export const percent = s => `${s >= 1 ? '100' : (Math.floor(s * 1000) / 10).toFixed(1)}%`;
export function matchWords(s) {
  if (s >= TARGET) return `Looks the same · ${percent(s)} match`;
  if (s >= 0.95) return `Looks nearly the same · ${percent(s)} match`;
  if (s >= 0.9) return `A little detail lost · ${percent(s)} match`;
  return `Clearly lower quality · ${percent(s)} match`;
}

// ── Pixels ──
// Half size, each new pixel the average of 2×2 (exact box filter, so both pictures are treated the same way).
export function half(img) {
  const w = img.width >> 1, h = img.height >> 1, s = img.data, o = new ImageData(Math.max(1, w), Math.max(1, h)), d = o.data, W = img.width * 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (2 * y * img.width + 2 * x) * 4, j = (y * w + x) * 4;
    for (let c = 0; c < 4; c++) d[j + c] = (s[i + c] + s[i + 4 + c] + s[i + W + c] + s[i + W + 4 + c] + 2) >> 2;
  }
  return o;
}
export function canvas(w, h) {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))) : L.canvas(w, h);
}
/** Pixels of a bitmap, image or canvas, optionally drawn at w × h, optionally on a solid background. */
export function pixels(src, w = src.width, h = src.height, fill = null) {
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}
/** Decode an encoded picture (Blob) to pixels, without colour-profile conversion (or with it: convert: true, as a screen shows it). */
export async function decodePixels(blob, w, h, { convert = false } = {}) {
  const own = made.get(blob); // a file encode() just made: its pixels are already known (no profile, so no conversion either way)
  if (own && (w ?? own.width) === own.width && (h ?? own.height) === own.height) return own;
  const bmp = await createImageBitmap(blob, convert ? { premultiplyAlpha: 'none' } : { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try { return pixels(bmp, w ?? bmp.width, h ?? bmp.height); } finally { bmp.close?.(); }
}
const drawn = new WeakMap(); // pixels → canvas, so repeated encodes of the same picture don't redraw it
export function toCanvas(img) {
  if (drawn.has(img)) return drawn.get(img);
  const c = canvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0); drawn.set(img, c); return c;
}
const canvasBlob = (c, type, q) => c.convertToBlob ? c.convertToBlob({ type, quality: q }) : L.toBlob(c, type, q);

// ── Encoders ──
// clever-jpeg (progressive, optimal Huffman tables) and clever-png's optimizer, CleverLang WebAssembly served from this
// site (app/clever/codecs.js). If they can't load or report an error: MozJPEG and OxiPNG from jsDelivr, as before,
// then the browser's own encoder.
const clever = () => import('./clever/codecs.js');
const JSQ = {
  jpeg: 'https://cdn.jsdelivr.net/npm/@jsquash/jpeg@1.6.0/encode.js',
  oxipng: 'https://cdn.jsdelivr.net/npm/@jsquash/oxipng@2.3.0/codec/pkg/squoosh_oxipng.js',
};
const mozjpeg = () => L.lazy('q:mozjpeg', async () => (await L.esm(JSQ.jpeg)).default);
const oxipng = () => L.lazy('q:oxipng', async () => { const m = await L.esm(JSQ.oxipng); await m.default(); return m; });
const warned = new Set();
const fellBack = (what, e) => { if (!warned.has(what)) { warned.add(what); console.warn(`clever ${what} unavailable, using the fallback:`, e?.message || e); } };
// Blob → the exact pixels it decodes to (the decode clever-jpeg makes in the same call; a PNG's lossless input), for decodePixels
const made = new WeakMap();
const keep = (bytes, type, pixels) => { const b = new Blob([bytes], { type }); if (pixels) made.set(b, pixels); return b; };

/**
 * Encode pixels. fmt: 'jpg' | 'webp' | 'png'. q: 0..100 (ignored for png).
 * opts: { color_space: 1 } for greyscale; { fast: true } when the file is only sized, never measured (no decode in the same call);
 * { sizeOnly: true }: the same, for one encode. JPG must already be opaque (lay it on white first).
 */
export async function encode(img, fmt, q = 85, opts = {}) {
  const { fast = false, sizeOnly = false, ...moz } = opts;
  if (fmt === 'jpg') {
    const gray = moz.color_space === 1;
    try {
      // Smallest files: progressive + optimal Huffman + trellis + MozJPEG's table 3 (flags 15), with MozJPEG's
      // auto_subsample (4:4:4 from q90, 4:2:2 from q80, 4:2:0 below). Within 3% of MozJPEG at equal SSIM or smaller, ~5× faster.
      // fast: progressive with optimal Huffman (flags 2), 4:2:0 always, as the browser's own encoder it replaces.
      const sub = fast ? 2 : q >= 90 ? 0 : q >= 80 ? 1 : 2;
      const r = await (await clever()).jpegEncode(img, q, { gray, flags: fast ? 2 : 15, subsamp: sub, decode: !fast && !sizeOnly });
      return keep(r.bytes, 'image/jpeg', r.pixels);
    } catch (e) { fellBack('jpeg', e); }
    if (fast) return canvasBlob(toCanvas(img), 'image/jpeg', q / 100); // the browser's own encoder: ~10× faster than MozJPEG, a little bigger
    let enc = null;
    try { enc = await mozjpeg(); } catch { if (gray) throw new Error('No greyscale JPEG encoder'); }
    if (enc) return new Blob([await enc(img, { ...moz, quality: Math.round(q) })], { type: 'image/jpeg' });
    return canvasBlob(toCanvas(img), 'image/jpeg', q / 100);
  }
  if (fmt === 'webp') return canvasBlob(toCanvas(img), 'image/webp', q / 100);
  if (fmt === 'png') {
    try { return keep(await (await clever()).pngOptimize(img, 2), 'image/png', img); } catch (e) { fellBack('png', e); }
    try { const o = await oxipng(); return new Blob([o.optimise_raw(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, 2, false, false)], { type: 'image/png' }); }
    catch { return canvasBlob(toCanvas(img), 'image/png'); }
  }
  throw new Error(`Unknown picture type ${fmt}`);
}
/** Make an existing PNG file as small as it can be without changing a single pixel. */
export async function optimisePng(bytes) {
  try { return new Blob([await (await clever()).pngOptimizeFile(bytes, 2)], { type: 'image/png' }); } catch (e) { fellBack('png', e); }
  const o = await oxipng();
  return new Blob([o.optimise(bytes, 2, false, false)], { type: 'image/png' });
}

/**
 * The lowest quality q in [lo, hi] whose encoding still passes `ok(measurement)` (binary search; quality is monotone).
 * encodeAt(q) → Blob; check(blob) → measurement. Returns { q, blob, m } or null when even `hi` fails.
 */
export async function lowestPassing({ lo = 30, hi = 95, encodeAt, check, ok = looksSame, progress }) {
  if (hi < lo) return null;
  let steps = 0;
  const total = Math.ceil(Math.log2(Math.max(2, hi - lo))) + 2;
  const tryQ = async q => { const blob = await encodeAt(q); const m = await check(blob); progress?.(Math.min(1, ++steps / total)); return { q, blob, m }; };
  let best = await tryQ(hi);
  if (!ok(best.m)) return null;
  const bottom = await tryQ(lo);
  if (ok(bottom.m)) return bottom;
  while (hi - lo > 1) { // lo fails, hi passes
    const mid = Math.floor((lo + hi) / 2), r = await tryQ(mid);
    if (ok(r.m)) { best = r; hi = mid; } else lo = mid;
  }
  return best;
}

/**
 * The lowest quality that still passes, fast: predict it on a small sample (4 areas: 2 of the most detailed, 2 ordinary),
 * then confirm on the whole picture, stepping up only if needed, and stop at the first confirmed pass.
 * ref: pixels to encode. shown/wrap: when the file carries a colour profile, measure against `shown` after `wrap(blob)` adds it.
 * Returns { blob, q, m } or null. Runs anywhere; tools call it through job('find', …) so it runs in a worker.
 */
// How far to raise the quality after a miss: by how far it missed, at least 3.
const stepFor = (m, target) => {
  const miss = Math.max(target - m.ssim, (Math.min(WORST_TARGET, target - 0.035) - m.worst) / 3, (Math.min(COLOUR_TARGET, target - 0.015) - m.colour) / 2);
  return Math.max(3, Math.ceil(miss * 600));
};
// Returns { blob, q, m } for the lowest passing quality, null when none passes, or { blob: null, q, est } when even the
// predicted quality makes a file bigger than `maxBytes` (est: its size, measured or predicted from an even sample).
export async function findQuality(ref, fmt, { target = TARGET, lo = 30, hi = 95, opts = {}, shown = null, wrap = null, maxBytes = Infinity, progress } = {}) {
  const ok = m => looksSame(m, target), view = shown || ref;
  const measureAs = async (want, b) => wrap ? measure(want, await decodePixels(await wrap(b), want.width, want.height, { convert: true }), { colour: !opts.color_space }) : measure(want, await decodePixels(b, want.width, want.height), { colour: !opts.color_space });
  if (lo >= hi) { const blob = await encode(ref, fmt, hi, opts); return { blob, q: hi, m: await measureAs(view, blob) }; }
  if (view.width * view.height <= 1.2e6) return lowestPassing({ lo, hi, encodeAt: q => encode(ref, fmt, q, opts), check: b => measureAs(view, b), ok, progress });
  const sView = mosaic(view, 256, 4, null, 0), sRef = shown ? mosaic(ref, 256, 4, sView.pick, 0) : sView;
  const guess = await lowestPassing({ lo, hi, encodeAt: q => encode(sRef, fmt, q, opts), check: b => measureAs(sView, b), ok, progress: f => progress?.(f * 0.5) });
  let q = guess ? guess.q : hi;
  // Very big pictures: check the guess on a larger, evenly spread sample (16 tiles of 512 px, about 4 MP) before paying for a
  // full-size encode. The detailed-tile guess often runs a little low; this moves it up cheaply, so the full confirm passes first time.
  if (ref.width * ref.height > 8e6 && q < hi) {
    const n = 4, T = 512, gx = Math.floor(ref.width / T), gy = Math.floor(ref.height / T), pick = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pick.push({ tx: Math.floor((i + 0.5) * gx / n), ty: Math.floor((j + 0.5) * gy / n) });
    const eView = mosaic(view, T, n * n, pick, 0), eRef = shown ? mosaic(ref, T, n * n, pick, 0) : eView;
    // Upward from the guess, by how far it missed: usually one or two encodes, not a whole binary search.
    for (let t = 0; t < 4; t++) {
      const m = await measureAs(eView, await encode(eRef, fmt, q, opts));
      progress?.(0.5 + 0.05 * (t + 1));
      if (ok(m) || q >= hi) break;
      q = Math.min(hi, q + stepFor(m, target));
    }
  }
  // Not worth a full-size try if an evenly spread sample says the file would be no smaller than `maxBytes`.
  let est = null;
  if (maxBytes < Infinity && ref.width * ref.height > 8e6) {
    const pick = []; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) pick.push({ tx: Math.floor((i + 0.5) * Math.floor(ref.width / 256) / 3), ty: Math.floor((j + 0.5) * Math.floor(ref.height / 256) / 3) });
    const even = mosaic(ref, 256, 9, pick, 0), ratio = (ref.width * ref.height) / (even.width * even.height);
    const so = { ...opts, sizeOnly: true };
    est = async q => { const hdr = (await encode(new ImageData(16, 16), fmt, q, so)).size; return ((await encode(even, fmt, q, so)).size - hdr) * ratio + hdr; };
  }
  for (let tries = 0; tries < 4; tries++) {
    // Too big: say roughly how big (`est`), so the caller can tell the person plainly.
    if (est) { const e = await est(q); if (e > maxBytes * 1.05) return { blob: null, q, est: e }; }
    const blob = await encode(ref, fmt, q, opts);
    if (blob.size > maxBytes) { // no smaller than what we have: stop before measuring, unless the sample guessed high on a modest picture
      if (ref.width * ref.height > 4e6 || q <= lo) return { blob: null, q, est: blob.size };
      return lowestPassing({ lo, hi: q - 1, encodeAt: q => encode(ref, fmt, q, opts), check: b => measureAs(view, b), ok, progress });
    }
    const m = await measureAs(view, blob);
    progress?.(0.9);
    if (ok(m)) return { blob, q, m };
    if (q >= hi) return null;
    // A modest picture (up to 4 MP) whose sample guessed low: search the rest of the range on the whole picture.
    if (ref.width * ref.height <= 4e6) return lowestPassing({ lo: q, hi, encodeAt: q => encode(ref, fmt, q, opts), check: b => measureAs(view, b), ok, progress });
    // Step up by how far it missed, so a big picture needs one or two full tries, not many.
    q = Math.min(hi, q + stepFor(m, target));
  }
  return null;
}
/** The quality line for a measurement: "Looks the same" only when every check passes. */
export const matchFor = (m, target = TARGET) => looksSame(m, target) ? matchWords(m.ssim) : `${m.ssim >= 0.95 ? 'Looks nearly the same' : m.ssim >= 0.9 ? 'A little detail lost' : 'Clearly lower quality'} · ${percent(m.ssim)} match`;

/**
 * A small stand-in for a big picture (over 4 megapixels): 16 areas of 256×256 (aligned to JPEG's 16-pixel blocks) side by side.
 * Searching quality on it is ~10× faster than on a 12-megapixel photo; the chosen quality is then checked on the whole picture.
 */
export function mosaic(img, tile = 256, count = 16, chosen = null, minPixels = 4e6) {
  const { width: W, height: H } = img;
  if (W * H <= minPixels || W < tile || H < tile) return img; // small enough to search on the whole picture
  if (chosen) return cutTiles(img, chosen, tile);
  const cols = Math.floor(W / tile), rows = Math.floor(H / tile), d = img.data, cand = [];
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    let s = 0, s2 = 0, n = 0;
    for (let y = ty * tile; y < (ty + 1) * tile; y += 8) for (let x = tx * tile; x < (tx + 1) * tile; x += 8) {
      const i = (y * W + x) * 4, v = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8; s += v; s2 += v * v; n++;
    }
    cand.push({ tx, ty, v: s2 / n - (s / n) ** 2 });
  }
  cand.sort((a, b) => b.v - a.v);
  // Half the most detailed areas (hardest to compress, where damage shows first), half spread evenly over the rest,
  // so the sample's average is close to the whole picture's. The whole picture is still checked afterwards.
  const hard = Math.ceil(count / 2), rest = cand.slice(hard), stepN = Math.max(1, rest.length / (count - hard));
  const pick = [...cand.slice(0, hard), ...Array.from({ length: Math.min(count - hard, rest.length) }, (_, i) => rest[Math.floor(i * stepN)])];
  return cutTiles(img, pick, tile);
}
// The same areas from another copy of the picture (e.g. the colours as stored, while `pick` was chosen on the colours as shown).
function cutTiles(img, pick, tile) {
  const W = img.width, d = img.data;
  const side = Math.ceil(Math.sqrt(pick.length)), out = new ImageData(side * tile, Math.ceil(pick.length / side) * tile), o = out.data;
  pick.forEach((p, k) => {
    const ox = (k % side) * tile, oy = Math.floor(k / side) * tile;
    for (let y = 0; y < tile; y++) o.set(d.subarray(((p.ty * tile + y) * W + p.tx * tile) * 4, ((p.ty * tile + y) * W + p.tx * tile + tile) * 4), ((oy + y) * out.width + ox) * 4);
  });
  for (let i = 3; i < o.length; i += 4) if (!o[i]) o[i] = 255; // unused corners
  out.pick = pick;
  return out;
}

// ── A pool of workers for the searches (app/qualityworker.js) ──
// job(op, args, transfer) → Promise. Pixels are transferred, not copied: the caller gives them up.
const POOL = Math.max(1, Math.min(3, L.CORES - 1));
const pool = [];
export const poolSize = POOL;
export async function job(op, args, transfer = []) {
  if (IN_WORKER || typeof Worker === 'undefined') return import('./qualityworker.js').then(w => w.ops[op](args, args.progress));
  const v = await L.buildId(); // ?v=<build> so nobody runs a stale worker from their cache after an update
  if (pool.length < POOL && pool.every(w => w.busy)) {
    const w = new Worker(L.withV(new URL('./qualityworker.js', import.meta.url), v), { type: 'module' });
    const p = { w, busy: 0, seq: 0, waiting: new Map() };
    w.onmessage = ({ data }) => { const r = p.waiting.get(data.id); if (!r) return; if ('progress' in data) return r.progress?.(data.progress); p.waiting.delete(data.id); p.busy--; data.err ? r.no(new Error(data.err)) : r.ok(images(data.v)); };
    w.onerror = e => { e.preventDefault?.(); for (const r of p.waiting.values()) r.no(new Error('This tool stopped unexpectedly. Please try again.')); p.waiting.clear(); p.busy = 0; pool.splice(pool.indexOf(p), 1); };
    pool.push(p);
  }
  const p = pool.reduce((a, b) => b.busy < a.busy ? b : a);
  const progress = args.progress; delete args.progress;
  return new Promise((ok, no) => { const id = ++p.seq; p.busy++; p.waiting.set(id, { ok, no, progress }); p.w.postMessage({ id, op, args: plain(args) }, transfer); });
}
export const asImage = d => d instanceof ImageData ? d : new ImageData(new Uint8ClampedArray(d.data.buffer, d.data.byteOffset, d.data.byteLength), d.width, d.height);
// postMessage copies an ImageData's pixels even when its buffer is in the transfer list (~20 ms per 36 MP, on the page's
// thread, both ways); a plain { data, width, height } is moved. plain() before posting, images() after receiving.
const isPlainObj = v => v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
export const plain = v => typeof ImageData !== 'undefined' && v instanceof ImageData ? { $img: 1, data: v.data, width: v.width, height: v.height }
  : Array.isArray(v) ? v.map(plain) : isPlainObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
export const images = v => v?.$img ? asImage(v) : Array.isArray(v) ? v.map(images) : isPlainObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, images(x)])) : v;

// ── Showing it ──
/** Two same-size crops (pixels) centred on `at`: the place that changed most. Works in workers. */
export function cropData(a, b, at = { x: 0, y: 0 }, size = 240) {
  const w = Math.min(size, a.width), h = Math.min(size, a.height);
  const x = Math.max(0, Math.min(a.width - w, Math.round(at.x + 32 - w / 2))), y = Math.max(0, Math.min(a.height - h, Math.round(at.y + 32 - h / 2)));
  const cut = img => { const o = new ImageData(w, h); for (let r = 0; r < h; r++) o.data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4); return o; };
  return { before: cut(a), after: cut(b), w, h };
}
/** The crops as blob: URLs (lossless PNG), shown at 100% (one screen pixel per picture pixel) where there's room. */
export async function cropURLs(c) {
  const url = async img => { const k = canvas(img.width, img.height); k.getContext('2d').putImageData(img, 0, 0); return L.url(await canvasBlob(k, 'image/png')); };
  return { before: await url(c.before), after: await url(c.after), w: c.w, h: c.h };
}
export const crops = async (a, b, at, size = 240) => cropURLs(cropData(a, b, at, size));
/** A picture of pixels as a blob: URL (lossless PNG), scaled down to at most maxW wide. */
export async function imageURL(img, maxW = 0) {
  let c = toCanvas(img);
  if (maxW && img.width > maxW) { const d = canvas(maxW, Math.round(img.height * maxW / img.width)), g = d.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, d.width, d.height); c = d; }
  return L.url(await canvasBlob(c, 'image/png'));
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/**
 * Before/after, side by side, built only from the design system's ui-* pieces (no inline looks).
 * pairs: [{ before, after, w?, h?, caption }] — blob/data URLs. line: the plain-words quality line.
 */
export function compareHTML({ line, score = 1, note, pairs }) {
  const fig = (src, label, w, h, alt) => `<figure class="ui-stack ui-stack--tight ui-stack--center"><img class="ui-pic" src="${src}" alt="${esc(alt)}"${w ? ` width="${w}" height="${h}"` : ''}><figcaption class="ui-label">${esc(label)}</figcaption></figure>`;
  return `<div class="ui-stack ui-stack--center wide">
    ${line ? `<p class="${lineClass(score)}">${esc(line)}</p>` : ''}
    ${pairs.map(p => `<div class="ui-stack ui-stack--tight ui-stack--center wide">
      ${p.caption ? `<p class="ui-label">${esc(p.caption)}</p>` : ''}
      <div class="ui-grid wide" style="--min:12rem">${fig(p.before, 'Before', p.w, p.h, `Before: ${p.caption || 'the original'}`)}${fig(p.after, 'After', p.w, p.h, `After: ${p.caption || 'the smaller file'}`)}</div></div>`).join('')}
    ${note ? `<p class="ui-label">${esc(note)}</p>` : ''}
  </div>`;
}
/** The quality line as markup, with the class saying whether it is good news. */
export const lineClass = s => s >= TARGET ? 'ui-ok' : 'ui-bad';
