// Photos & pictures. Canvas does the drawing; the pixel maths, EXIF reading, hidden-detail removal,
// GIF compression, icon packing, TIFF reading and colour finding run in the CleverLang core
// (cores/photo.clvr → app/cores/photo.mjs), whose laws are proven or tested.
import { register } from '../registry.js';
import * as L from '../lib.js';
import { jpegsAhead } from '../pipeline.js';

const api = () => L.lazy('core:photo', () => import('../lib.js').then(l => l.core('photo')));
const CAT = 'photo';
const IMG = { type: 'files', kinds: ['image'], multiple: true, accept: 'image/*,.heic,.heif,.tif,.tiff,.ico,.svg', label: 'Choose photos', noun: 'photos' };
const IMG1 = { ...IMG, multiple: false, label: 'Choose a photo', noun: 'photo' };
const isImg = i => L.IMAGE_KINDS.has(i.kind);
const allImg = items => items.length > 0 && items.every(isImg);
const oneImg = items => items.length === 1 && isImg(items[0]);
const tick = () => new Promise(r => setTimeout(r, 0));
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
const MAX_PIXELS = 24e6; // bigger pictures are scaled down for pixel filters, so they work on any computer

// ── Opening pictures ──────────────────────────────────────────
// Like lib.decode, plus TIFF (which most browsers can't open) through the CleverLang reader.
async function open(it) {
  try { return await L.decode(it); }
  catch (e) {
    if (it.kind !== 'tiff') throw e;
    const out = (await api()).tiffDecode(await L.bytes(it.file));
    if (out.length < 8) throw new Error('We couldn’t open this TIFF picture. Try saving it as a JPG or PNG first.');
    const dv = new DataView(out.buffer, out.byteOffset);
    const w = dv.getUint32(0, true), h = dv.getUint32(4, true);
    const c = L.canvas(w, h);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.buffer, out.byteOffset + 8, w * h * 4), w, h), 0, 0);
    return createImageBitmap(c);
  }
}

// Pixels of a picture (RGBA bytes), scaled down if it's enormous.
function pixelsOf(src, maxPixels = MAX_PIXELS) {
  const k = Math.min(1, Math.sqrt(maxPixels / (src.width * src.height)));
  const c = L.canvas(src.width * k, src.height * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height);
  return { w: c.width, h: c.height, px: new Uint8Array(d.data.buffer), scaled: k < 1 };
}
function toCanvas(px, w, h) {
  const c = L.canvas(w, h);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, w * h * 4), w, h), 0, 0);
  return c;
}

// ── Saving pictures ───────────────────────────────────────────
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };
const supportCache = {};
async function canSave(fmt) {
  if (fmt === 'jpg' || fmt === 'png') return true;
  if (fmt in supportCache) return supportCache[fmt];
  const b = await new Promise(r => L.canvas(2, 2).toBlob(r, TYPES[fmt], 0.8));
  return (supportCache[fmt] = !!b && b.type === TYPES[fmt]);
}
// Canvas → Blob. JPG gets a white background (it can't be see-through).
async function save(c, fmt = 'jpg', q = 0.9) {
  if (fmt === 'jpg') {
    const w = L.canvas(c.width, c.height), g = w.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w.width, w.height); g.drawImage(c, 0, 0);
    c = w;
  }
  return L.toBlob(c, TYPES[fmt], q);
}
// Keep see-through pictures as PNG; photos as JPG.
const fmtFor = it => ['png', 'gif', 'webp', 'ico', 'svg', 'bmp'].includes(it.kind) ? 'png' : 'jpg';
const nameFor = (it, tag, fmt) => `${L.baseName(it.file)}${tag ? '-' + tag : ''}.${fmt}`;

function drawCanvas(bmp, w = bmp.width, h = bmp.height, fill) {
  const c = L.canvas(w, h), g = c.getContext('2d');
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

async function result(out, headline, sub, compare, extra = {}) {
  const r = await L.imageResult(out, headline, sub, compare);
  return { ...r, ...extra };
}
const readyLine = n => n === 1 ? 'Your picture is ready' : `${n} pictures are ready`;

// Run fn on every picture, one at a time, with progress.
// Several pictures at once (up to 3, so big photos don't run out of memory); results keep the pictures' order.
async function each(items, progress, verb, fn) {
  let done = 0;
  progress(0, items.length > 1 ? `${verb} ${items.length} pictures…` : `${verb} your picture…`);
  await tick();
  const res = await L.parallel(items, async (it, n) => {
    const r = await fn(it, n);
    if (items.length > 1) progress(++done / items.length, `${verb} pictures: ${done} of ${items.length} done…`);
    return r;
  }, Math.min(3, L.CORES));
  progress(1);
  return res.flatMap(r => Array.isArray(r) ? r : r ? [r] : []);
}

// Set the print resolution written inside a JPEG made by the browser (JFIF header).
async function withDpi(blob, dpi) {
  const b = await L.bytes(blob);
  if (b[2] === 0xFF && b[3] === 0xE0 && String.fromCharCode(...b.slice(6, 10)) === 'JFIF') {
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
  }
  return new Blob([b], { type: 'image/jpeg' });
}

// ══ Formats ═══════════════════════════════════════════════════

register({
  id: 'photo-heic', cat: CAT, name: 'Turn iPhone photos into normal photos', help: 'Opens on any computer, phone or email (saves as JPG)',
  words: 'heic to jpg heif convert iphone apple photo jpeg', draw: 't-heic', time: '5 sec',
  input: { ...IMG, kinds: ['heic'], noun: 'iPhone photo', label: 'Choose iPhone photos' },
  fits: items => items.length && items.every(i => i.kind === 'heic') ? 100 : 0,
  title: items => items.length > 1 ? 'Turn them into normal photos' : 'Turn it into a normal photo',
  async run({ items, progress }) {
    // decode (libheif) and save both off the page's thread: the page never freezes, even for 48 MP photos
    const out = await each(items, progress, 'Changing', async it => { const { px, w, h } = await L.imagePixels(it, { open }); return { blob: await L.encodeImage({ px, w, h }, { type: 'image/jpeg', quality: 0.9 }), name: nameFor(it, '', 'jpg') }; });
    return result(out, readyLine(out.length), 'They’ll open on any computer now.');
  },
});

register({
  id: 'photo-convert', cat: CAT, name: 'Change the type of a picture', help: 'To JPG, PNG, WebP, AVIF or TIFF',
  words: 'convert png to jpg webp to jpg jpg to png avif bmp gif tiff svg ico to png image converter format', glyph: 'JPG', time: 'Instant',
  input: IMG, auto: false, action: 'Change it',
  options: [{ id: 'to', label: 'Change it to', type: 'choice', default: 'jpg', choices: [
    { value: 'jpg', label: 'JPG', help: 'Photos. Opens everywhere.' },
    { value: 'png', label: 'PNG', help: 'Sharp edges and see-through parts' },
    { value: 'webp', label: 'WebP', help: 'Small, for websites' },
    { value: 'avif', label: 'AVIF', help: 'Smallest, newer' },
    { value: 'tiff', label: 'TIFF', help: 'For printers and scanners' }] }],
  fits: items => allImg(items) && !items.some(i => i.kind === 'heic') ? (items.some(i => ['webp', 'avif', 'tiff', 'bmp', 'ico', 'svg'].includes(i.kind)) ? 75 : 40) : 0,
  title: items => items.some(i => ['webp', 'avif', 'tiff', 'bmp'].includes(i.kind)) ? 'Turn it into a JPG that opens anywhere' : 'Change the type (JPG, PNG…)',
  async run({ items, options, progress }) {
    const to = options.to || 'jpg';
    if (to !== 'tiff' && !(await canSave(to))) throw new Error(`This browser can’t save ${to.toUpperCase()} pictures yet. Choose WebP instead: it is almost as small, and opens nearly everywhere.`);
    const out = await each(items, progress, 'Changing', async it => {
      const bmp = await open(it);
      let blob;
      if (to === 'tiff') {
        const { px, w, h } = pixelsOf(bmp, Infinity);
        blob = new Blob([(await api()).tiffEncode(px, w, h)], { type: 'image/tiff' });
      } else blob = await save(drawCanvas(bmp), to, to === 'png' ? undefined : 0.9);
      return { blob, name: nameFor(it, '', to) };
    });
    return result(out, readyLine(out.length), `Saved as ${to.toUpperCase()}.`, { before: items.reduce((s, i) => s + i.size, 0), after: out.reduce((s, f) => s + f.blob.size, 0) });
  },
});

register({
  order: true, action: 'Make the PDF', // views.js: set the order before making the PDF
  id: 'photo-pdf', cat: CAT, name: 'Turn photos into a PDF', help: 'One page for each photo, in this order',
  words: 'images to pdf jpg to pdf photos to pdf picture pdf combine', draw: 't-photos', time: '5 sec',
  input: IMG,
  fits: items => allImg(items) ? (items.length > 1 ? 95 : 50) : 0, // one photo: making it smaller is the likelier wish
  title: items => items.length > 1 ? 'Put them all in one PDF' : 'Turn it into a PDF',
  helpFor: items => items.length > 1 ? 'One page for each photo, in this order' : 'Good for sending to an office or printing',
  async run({ items, progress }) {
    const jpegs = jpegsAhead(items, { maxEdge: 2480, quality: 0.85, open }); // decoding and squeezing run ahead in the picture workers
    const { PDFDocument } = await L.pdfLib();
    const doc = await PDFDocument.create();
    for (const [n, it] of items.entries()) {
      progress(n / items.length, items.length > 1 ? `Adding photo ${n + 1} of ${items.length}…` : 'Making your PDF…');
      const jpg = await doc.embedJpg(await (await jpegs[n]).arrayBuffer());
      const [W, H] = jpg.width > jpg.height ? [842, 595] : [595, 842], m = 24;
      const k = Math.min((W - 2 * m) / jpg.width, (H - 2 * m) / jpg.height);
      doc.addPage([W, H]).drawImage(jpg, { x: (W - jpg.width * k) / 2, y: (H - jpg.height * k) / 2, width: jpg.width * k, height: jpg.height * k });
    }
    const blob = await L.savePdf(doc);
    return { ...(await L.pdfResult(blob, items.length > 1 ? 'photos.pdf' : `${L.baseName(items[0].file)}.pdf`, 'Your PDF is ready')), view: 'join' };
  },
});

// ══ Size ══════════════════════════════════════════════════════

// Smallest file that still measures as the same picture (SSIM on brightness ≥ 0.985, plus colour and worst-area checks).
// The searching, encoders (clever-jpeg, clever-png; MozJPEG, OxiPNG as fallbacks) and metadata handling live in app/photosmall.js; the measuring in app/quality.js.
const shrinkKit = () => Promise.all([import('../photosmall.js'), import('../quality.js')]);
// Big photos one at a time (each search holds several full-size copies); small ones through each(), several at once.
async function oneAtATime(items, progress, verb, fn) {
  if (items.every(i => (i.width || 0) * (i.height || 0) && i.width * i.height < 8e6)) return each(items, progress, verb, fn);
  const out = [];
  for (const [n, it] of items.entries()) {
    progress(n / items.length, items.length > 1 ? `${verb} picture ${n + 1} of ${items.length}…` : `${verb} your picture…`);
    out.push(await fn(it, n, f => progress((n + f) / items.length, items.length > 1 ? `${verb} picture ${n + 1} of ${items.length}…` : 'Finding the smallest size that still looks the same…')));
  }
  progress(1);
  return out;
}
// "Looks the same · 99.1% match" and a before/after close-up where it changed most (crops come back from the worker).
async function qualityView(Q, crop, m, prefix = '') {
  const pairs = crop ? [{ ...(await Q.cropURLs(crop)), caption: 'Close-up' }] : [];
  return Q.compareHTML({ line: prefix + Q.matchFor(m), score: Q.looksSame(m) ? m.ssim : Math.min(m.ssim, Q.TARGET - 0.001), pairs });
}

register({
  id: 'photo-small', cat: CAT, name: 'Make a photo smaller', help: 'Faster to send by email or WhatsApp',
  words: 'compress photo reduce image size shrink jpg optimize mozjpeg webp png optimise lossless', draw: 't-photo-small', time: '5 sec',
  input: IMG,
  options: [
    { id: 'size', label: 'Size in pixels', type: 'choice', default: 'same', choices: [
      { value: 'same', label: 'Keep the same size', help: 'Recommended. Only the file gets smaller.' },
      { value: 'email', label: 'Smaller, for email', help: '2048 pixels on the long side' },
      { value: 'small', label: 'Much smaller', help: '1024 pixels on the long side' }] },
    { id: 'to', label: 'Kind of file', type: 'choice', default: 'same', choices: [
      { value: 'same', label: 'Keep the same kind', help: 'iPhone photos become JPG, which opens everywhere' },
      { value: 'jpg', label: 'JPG', help: 'Opens everywhere' },
      { value: 'webp', label: 'WebP', help: 'Smaller, for websites' }] },
  ],
  verified: 'Checked: it looks the same as before.',
  fits: items => allImg(items) ? (items.length > 1 ? 70 : (items[0].size > 1.5e6 ? 90 : 65)) : 0,
  title: items => items.length > 1 ? 'Make them smaller' : 'Make this photo smaller',
  async run({ items, options, progress }) {
    const [P, Q] = await shrinkKit();
    const maxEdge = { email: 2048, small: 1024 }[options.size] || 0, to = options.to || 'same';
    if (to === 'webp' && !(await canSave('webp'))) throw new Error('This browser can’t save WebP pictures. Choose JPG instead.');
    const got = [];
    const out = await oneAtATime(items, progress, 'Shrinking', async (it, n, step) => {
      const r = await P.shrinkPhoto(it, open, { maxEdge, to, emailIfKept: items.length === 1 ? 2048 : 0, progress: step });
      got[n] = r;
      return r.kept ? { blob: it.file, name: it.name } : { blob: r.blob, name: nameFor(it, 'smaller', r.ext) };
    });
    const before = items.reduce((s, i) => s + i.size, 0), after = out.reduce((s, f) => s + f.blob.size, 0);
    const made = got.filter(r => !r.kept), notes = [...new Set(got.flatMap(r => r.notes || []))];
    if (got.some(r => r.gps)) notes.push('Location (GPS) removed.');
    // A big photo that can't shrink at full size: offer the email-size copy (made from the same decode), measured, instead of a dead end.
    const e = items.length === 1 ? got[0].email : null;
    if (e && !e.kept) {
      const files = [{ blob: e.blob, name: nameFor(items[0], 'email', e.ext) }];
      const r0 = got[0], asJpg = r0.estExt && r0.estExt !== L.ext(items[0].file) && r0.est; // e.g. an iPhone photo: a full-size JPG would be bigger
      const sub = `${asJpg ? `A full-size ${r0.estExt.toUpperCase()} would be about ${L.size(r0.est)}, bigger than this ${L.size(before)} photo. ` : ''}Email size (${e.w} × ${e.h}) is ${L.pct(before, e.blob.size)}% smaller.`;
      return result(files, 'Full size can’t get smaller without losing quality', sub, { before, after: e.blob.size },
        { view: 'compare', html: await qualityView(Q, e.crop, e.m, 'At email size: '), label: { save: 'Make it email-size (2048 px)' } });
    }
    if (got.some(r => r.gpsKept)) notes.push('It still has its location (GPS): use “Remove hidden details from a photo”.');
    if (!made.length) return result(out, items.length > 1 ? 'They’re already small' : 'It’s already small', notes.join(' ') || 'It can’t get smaller without looking worse.', null, { view: 'compare' });
    const worst = made.reduce((a, r) => r.m.ssim < a.m.ssim ? r : a);
    const rows = items.length > 1 ? got.map((r, n) => [items[n].name, r.kept ? 'Kept as it was' : `${Q.percent(r.m.ssim)} match`]) : [];
    return result(out, 'Done', notes.join(' ') || null, { before, after }, { view: 'compare', html: await qualityView(Q, worst.crop, worst.m), rows });
  },
});

register({
  id: 'photo-target', cat: CAT, name: 'Make a photo fit under a size', help: 'For forms that say “under 1 MB” or “under 200 KB”',
  words: 'compress to size target file size under 1mb 500kb 200kb 100kb 50kb kb limit upload form', glyph: 'KB', time: '3 sec',
  input: IMG, showOptions: true, action: 'Make it fit',
  options: [
    { id: 'limit', label: 'It must be under', type: 'choice', default: '1000', choices: [
      { value: '2000', label: '2 MB' }, { value: '1000', label: '1 MB' }, { value: '500', label: '500 KB' },
      { value: '200', label: '200 KB' }, { value: '100', label: '100 KB' }, { value: '50', label: '50 KB' }, { value: 'other', label: 'Another size' }] },
    { id: 'kb', label: 'Other size', type: 'number', unit: 'KB', default: 300, min: 10, help: 'Only used when you choose “Another size”' },
  ],
  verified: 'Checked: picks the version closest to the original.',
  fits: items => allImg(items) && items.some(i => i.size > 1e6) ? 55 : 0,
  async run({ items, options, progress }) {
    const kb = options.limit === 'other' ? Number(options.kb) : Number(options.limit);
    if (!(kb >= 10)) throw new Error('Type a size of at least 10 KB.');
    const limit = kb * 1000, [P, Q] = await shrinkKit();
    const notes = [], got = [];
    const out = await oneAtATime(items, progress, 'Fitting', async (it, n, step) => {
      if (it.size <= limit && ['jpeg'].includes(it.kind)) { notes.push(`${it.name} was already small enough.`); return { blob: it.file, name: it.name }; }
      const r = await P.fitUnder(it, open, limit, { progress: (f, m) => (step ? step(f) : progress(f, m)) });
      got[n] = r;
      if (r.scale < 1) notes.push(`${items.length > 1 ? it.name + ' is' : 'It’s'} now ${r.w} × ${r.h} pixels: that looked better than lowering the quality further.`);
      return { blob: r.blob, name: nameFor(it, `under-${kb}kb`, 'jpg') };
    });
    const after = out.reduce((s, f) => s + f.blob.size, 0), made = got.filter(Boolean);
    let html;
    if (made.length) { const w = made.reduce((a, r) => r.m.ssim < a.m.ssim ? r : a); html = await qualityView(Q, w.crop, w.m); }
    return result(out, `Under ${L.size(limit)}`, notes.join(' ') || null, { before: items.reduce((s, i) => s + i.size, 0), after }, { view: 'compare', html });
  },
});

const RESIZE_PRESETS = { email: [1600, 0], web: [1200, 0], small: [800, 0], thumb: [300, 0], hd: [1920, 1080], fourk: [3840, 2160], insta: [1080, 1080] };
register({
  id: 'photo-resize', cat: CAT, name: 'Change the size of a picture', help: 'In pixels, by percent, or for email',
  words: 'resize image scale pixels dimensions width height percent smaller bigger enlarge batch resize', glyph: '↔', time: 'Instant',
  input: IMG, showOptions: true, action: 'Resize it',
  options: [
    { id: 'how', label: 'How big', type: 'choice', default: 'email', choices: [
      { value: 'email', label: 'For email', help: '1600 pixels on the long side' },
      { value: 'web', label: 'For a website', help: '1200 pixels on the long side' },
      { value: 'small', label: 'Small', help: '800 pixels on the long side' },
      { value: 'thumb', label: 'Tiny (thumbnail)', help: '300 pixels on the long side' },
      { value: 'hd', label: 'TV screen (HD)', help: '1920 × 1080' },
      { value: 'percent', label: 'By percent' },
      { value: 'edge', label: 'Long side in pixels' },
      { value: 'exact', label: 'Exact width and height' }] },
    { id: 'percent', label: 'Percent', type: 'number', unit: '%', default: 50, min: 1, max: 1000 },
    { id: 'edge', label: 'Long side', type: 'number', unit: 'pixels', default: 1000, min: 8 },
    { id: 'width', label: 'Width', type: 'number', unit: 'pixels', default: 800, min: 1 },
    { id: 'height', label: 'Height', type: 'number', unit: 'pixels', default: 600, min: 1, help: 'For an exact size, the picture is cropped to fit, from the middle' },
  ],
  fits: items => allImg(items) ? 45 : 0,
  async run({ items, options: o, progress }) {
    const out = await each(items, progress, 'Resizing', async it => {
      const bmp = await open(it), W = bmp.width, H = bmp.height;
      let w, h, crop = false;
      const p = RESIZE_PRESETS[o.how];
      if (o.how === 'percent') { if (!(o.percent > 0)) throw new Error('Type a percent, like 50.'); w = W * o.percent / 100; h = H * o.percent / 100; }
      else if (o.how === 'edge' || (p && !p[1])) { const e = p ? p[0] : Number(o.edge); if (!(e > 0)) throw new Error('Type the long side in pixels, like 1000.'); const k = e / Math.max(W, H); w = W * k; h = H * k; }
      else { [w, h] = p ? p : [Number(o.width), Number(o.height)]; if (!(w > 0 && h > 0)) throw new Error('Type a width and a height in pixels.'); if (p && H > W) [w, h] = [h, w]; crop = true; }
      if (w * h > 100e6) throw new Error('That’s too big for a browser to make. Choose a smaller size.');
      const c = L.canvas(w, h), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      if (crop) { const k = Math.max(c.width / W, c.height / H); g.drawImage(bmp, (c.width - W * k) / 2, (c.height - H * k) / 2, W * k, H * k); }
      else g.drawImage(bmp, 0, 0, c.width, c.height);
      const fmt = fmtFor(it);
      return { blob: await save(c, fmt, 0.9), name: nameFor(it, `${c.width}x${c.height}`, fmt), dims: `${c.width} × ${c.height}` };
    });
    return result(out, readyLine(out.length), out.length === 1 ? `Now ${out[0].dims} pixels.` : `Each one resized.`);
  },
});

// ══ Shape ═════════════════════════════════════════════════════

const RATIOS = { square: [1, 1], '4:3': [4, 3], '3:2': [3, 2], '16:9': [16, 9], '5:4': [5, 4], '4:5': [4, 5], '2:3': [2, 3], '9:16': [9, 16] };
function cropTo(bmp, rw, rh, pos = 'center', zoom = 1, shift = 0) {
  const W = bmp.width, H = bmp.height;
  let cw = W, ch = W * rh / rw;
  if (ch > H) { ch = H; cw = H * rw / rh; }
  cw *= zoom; ch *= zoom;
  let x = (W - cw) / 2, y = (H - ch) / 2;
  if (pos === 'top') y = 0; if (pos === 'bottom') y = H - ch; if (pos === 'left') x = 0; if (pos === 'right') x = W - cw;
  y = Math.max(0, Math.min(H - ch, y + shift * (H - ch) / 2));
  return { x, y, w: cw, h: ch };
}
function cutOut(bmp, r, w = r.w, h = r.h, fill) {
  const c = L.canvas(w, h), g = c.getContext('2d');
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}

// cutOut() + save() in the picture worker (lib.cutImage): same drawing and encoder, so the same file, without stalling the page.
async function cutAndSave(bmp, r, w, h, fmt, q, fill) {
  try { return await L.cutImage(bmp, { sx: r.x, sy: r.y, sw: r.w, sh: r.h, w, h, fill, type: TYPES[fmt], quality: q }); }
  catch (e) { if (!bmp.width) throw e; return save(cutOut(bmp, r, w, h, fill), fmt, q); } // no worker canvas here: on the page, as before
}

// An `area` / `place` value ({x, y, w, h} as fractions, top-left origin) → pixels of this picture.
// With a ratio, the box is trimmed to exactly that shape around its centre (pictures of other shapes in a batch).
function boxOf(bmp, a, ratio = 0) {
  const W = bmp.width, H = bmp.height;
  let x = (a?.x ?? 0) * W, y = (a?.y ?? 0) * H, w = (a?.w ?? 1) * W, h = (a?.h ?? 1) * H;
  if (ratio) { const cx = x + w / 2, cy = y + h / 2; if (w / h > ratio) w = h * ratio; else h = w / ratio; x = cx - w / 2; y = cy - h / 2; }
  // whole pixels, so the crop is an exact copy of those pixels
  x = Math.round(Math.max(0, Math.min(W - 1, x))); y = Math.round(Math.max(0, Math.min(H - 1, y)));
  return { x, y, w: Math.max(1, Math.min(W - x, Math.round(w))), h: Math.max(1, Math.min(H - y, Math.round(h))) };
}
const ratioOf = v => { const r = RATIOS[v?.ratio]; return r ? r[0] / r[1] : 0; };

register({
  id: 'photo-crop', cat: CAT, name: 'Crop a picture', help: 'Choose the part to keep: any shape, square, 4:3, 16:9…',
  words: 'crop image aspect ratio square 16:9 4:3 3:2 trim cut out part', glyph: '⛶', time: 'Instant',
  input: IMG, showOptions: true, action: 'Crop it',
  options: [
    { id: 'ratio', label: 'Shape', type: 'select', default: 'free', choices: [
      { value: 'free', label: 'Any shape' }, { value: 'square', label: 'Square' }, { value: '4:3', label: '4:3 (classic photo)' }, { value: '3:2', label: '3:2 (6×4 prints)' },
      { value: '16:9', label: '16:9 (wide, for TV)' }, { value: '5:4', label: '5:4 (10×8 prints)' }, { value: '4:5', label: '4:5 tall' }, { value: '2:3', label: '2:3 tall' }, { value: '9:16', label: '9:16 tall (phone screen)' }] },
    { id: 'area', label: 'Part to keep', type: 'area', boxLabel: 'Keep this', source: 'image', default: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, aspect: ratioOf },
  ],
  fits: items => allImg(items) ? 35 : 0,
  async run({ items, options: o, progress }) {
    const out = await each(items, progress, 'Cropping', async it => {
      const bmp = await open(it), r = boxOf(bmp, o.area, ratioOf(o)), fmt = fmtFor(it), w = Math.round(r.w), h = Math.round(r.h);
      return { blob: await cutAndSave(bmp, r, w, h, fmt, 0.92), name: nameFor(it, 'cropped', fmt), dims: `${w} × ${h}` };
    });
    return result(out, 'Cropped', out.length === 1 ? `Now ${out[0].dims} pixels.` : 'Each one cropped the same way.');
  },
});

function turned(bmp, how) {
  const q = how === 'right' || how === 'left';
  const c = L.canvas(q ? bmp.height : bmp.width, q ? bmp.width : bmp.height), g = c.getContext('2d');
  if (how === 'right') { g.translate(c.width, 0); g.rotate(Math.PI / 2); }
  if (how === 'left') { g.translate(0, c.height); g.rotate(-Math.PI / 2); }
  if (how === 'half') { g.translate(c.width, c.height); g.rotate(Math.PI); }
  if (how === 'mirror') { g.translate(c.width, 0); g.scale(-1, 1); }
  if (how === 'flip') { g.translate(0, c.height); g.scale(1, -1); }
  g.drawImage(bmp, 0, 0);
  return c;
}
register({
  id: 'photo-rotate', cat: CAT, name: 'Turn a picture the right way', help: 'A quarter turn to the right. Press again to keep turning.',
  words: 'rotate image 90 degrees turn sideways upside down orientation', draw: 't-rotate', time: 'Instant',
  input: IMG,
  fits: items => allImg(items) ? 40 : 0,
  title: items => items.length > 1 ? 'Turn them the right way' : 'Turn it the right way',
  async run({ items, progress }) {
    const out = await each(items, progress, 'Turning', async it => { const f = fmtFor(it); return { blob: await save(turned(await open(it), 'right'), f, 0.92), name: nameFor(it, '', f) }; });
    return result(out, 'Turned a quarter turn', 'Press “Turn again” to keep turning.', null, { again: true, label: { again: 'Turn again' } });
  },
});
register({
  id: 'photo-flip', cat: CAT, name: 'Flip or mirror a picture', help: 'Left to right, upside down, or turn',
  words: 'flip image mirror horizontal vertical reverse selfie rotate left 180', glyph: '⇋', time: 'Instant',
  input: IMG, showOptions: true, action: 'Flip it',
  options: [{ id: 'how', label: 'How', type: 'choice', default: 'mirror', choices: [
    { value: 'mirror', label: 'Mirror (left to right)', help: 'Fixes back-to-front selfies' }, { value: 'flip', label: 'Upside down (flip)' },
    { value: 'left', label: 'Quarter turn to the left' }, { value: 'right', label: 'Quarter turn to the right' }, { value: 'half', label: 'Half turn' }] }],
  fits: items => allImg(items) ? 20 : 0,
  async run({ items, options: o, progress }) {
    const out = await each(items, progress, 'Flipping', async it => { const f = fmtFor(it); return { blob: await save(turned(await open(it), o.how), f, 0.92), name: nameFor(it, o.how, f) }; });
    return result(out, 'Done');
  },
});

async function maskShape(it, area, radiusFrac) {
  const bmp = await open(it);
  const r = area ? boxOf(bmp, area, 1) : { x: 0, y: 0, w: bmp.width, h: bmp.height };
  const c = L.canvas(r.w, r.h), g = c.getContext('2d');
  g.beginPath();
  if (area) g.arc(c.width / 2, c.height / 2, c.width / 2, 0, Math.PI * 2);
  else g.roundRect(0, 0, c.width, c.height, Math.min(c.width, c.height) * radiusFrac);
  g.clip();
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}
register({
  id: 'photo-circle', cat: CAT, name: 'Cut a picture into a circle', help: 'Round profile pictures, with see-through corners',
  words: 'circle crop round profile picture avatar circular', glyph: '◯', time: 'Instant',
  input: IMG1, showOptions: true, action: 'Cut the circle',
  options: [{ id: 'area', label: 'Part to keep', type: 'area', boxLabel: 'Inside the circle', source: 'image', default: { x: 0.2, y: 0.1, w: 0.6, h: 0.6 }, aspect: 1 }],
  fits: items => oneImg(items) ? 25 : 0,
  async run({ items, options: o, progress }) {
    const out = await each(items, progress, 'Cutting', async it => ({ blob: await save(await maskShape(it, o.area || { x: 0, y: 0, w: 1, h: 1 }), 'png'), name: nameFor(it, 'circle', 'png') }));
    return result(out, 'Cut into a circle', 'Saved as PNG so the corners stay see-through.');
  },
});
register({
  id: 'photo-corners', cat: CAT, name: 'Round the corners of a picture', help: 'Soft rounded corners, see-through outside',
  words: 'rounded corners round edges border radius', glyph: '▢', time: 'Instant',
  input: IMG, showOptions: true, action: 'Round the corners',
  options: [{ id: 'r', label: 'How round', type: 'choice', default: '0.08', choices: [{ value: '0.04', label: 'A little' }, { value: '0.08', label: 'Medium' }, { value: '0.16', label: 'Very round' }] }],
  fits: items => oneImg(items) ? 15 : 0,
  async run({ items, options: o, progress }) {
    const out = await each(items, progress, 'Rounding', async it => ({ blob: await save(await maskShape(it, null, Number(o.r)), 'png'), name: nameFor(it, 'rounded', 'png') }));
    return result(out, 'Corners rounded', 'Saved as PNG so the corners stay see-through.');
  },
});

register({
  id: 'photo-border', cat: CAT, name: 'Add a border or frame', help: 'A plain border, or a white frame like an old print',
  words: 'border frame padding polaroid mat edge margin', glyph: '▣', time: 'Instant',
  input: IMG, showOptions: true, action: 'Add the border',
  options: [
    { id: 'style', label: 'Style', type: 'choice', default: 'plain', choices: [{ value: 'plain', label: 'Plain border' }, { value: 'print', label: 'Instant-photo frame', help: 'Wider at the bottom, for writing on' }] },
    { id: 'size', label: 'Thickness', type: 'choice', default: '0.04', choices: [{ value: '0.015', label: 'Thin' }, { value: '0.04', label: 'Medium' }, { value: '0.08', label: 'Thick' }] },
    { id: 'colour', label: 'Colour', type: 'color', default: '#ffffff' },
  ],
  fits: items => allImg(items) ? 20 : 0,
  async run({ items, options: o, progress }) {
    const out = await each(items, progress, 'Framing', async it => {
      const bmp = await open(it), t = Math.round(Math.max(bmp.width, bmp.height) * Number(o.size)) || 1;
      const bottom = o.style === 'print' ? t * 4 : t;
      const c = L.canvas(bmp.width + 2 * t, bmp.height + t + bottom), g = c.getContext('2d');
      g.fillStyle = o.colour || '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, t, t);
      const f = fmtFor(it);
      return { blob: await save(c, f, 0.92), name: nameFor(it, 'border', f) };
    });
    return result(out, 'Border added');
  },
});

register({
  id: 'photo-grid', cat: CAT, name: 'Cut a picture into squares', help: 'A grid of pieces, for posting in a row or printing big',
  words: 'split image grid tiles slice pieces instagram grid 3x3 puzzle', glyph: '▦', time: '2 sec',
  input: IMG1, showOptions: true, action: 'Cut it up',
  options: [{ id: 'grid', label: 'Pieces', type: 'choice', default: '3x3', choices: [
    { value: '1x2', label: '2 side by side' }, { value: '1x3', label: '3 side by side' }, { value: '2x1', label: '2, one above the other' },
    { value: '2x2', label: '2 × 2' }, { value: '3x3', label: '3 × 3' }, { value: '4x4', label: '4 × 4' }] }],
  fits: items => oneImg(items) ? 15 : 0,
  async run({ items, options: o, progress }) {
    const [rows, cols] = o.grid.split('x').map(Number);
    const it = items[0], bmp = await open(it), f = fmtFor(it);
    const pw = Math.floor(bmp.width / cols), ph = Math.floor(bmp.height / rows), out = [];
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      progress((r * cols + k) / (rows * cols), `Piece ${r * cols + k + 1} of ${rows * cols}…`);
      out.push({ blob: await save(cutOut(bmp, { x: k * pw, y: r * ph, w: pw, h: ph }), f, 0.92), name: nameFor(it, `row${r + 1}-col${k + 1}`, f) });
    }
    return result(out, `${out.length} pieces`, `Each piece is ${pw} × ${ph} pixels. Numbered by row and column.`);
  },
});

register({
  id: 'photo-join', cat: CAT, name: 'Put pictures side by side', help: 'Or one above the other, as one picture',
  words: 'stitch merge combine images side by side collage join horizontally vertically before after', glyph: '◫', time: '2 sec',
  input: { ...IMG, label: 'Choose 2 or more pictures' }, showOptions: true, action: 'Join them',
  options: [
    { id: 'dir', label: 'How', type: 'choice', default: 'row', choices: [{ value: 'row', label: 'Side by side' }, { value: 'col', label: 'One above the other' }] },
    { id: 'gap', label: 'Space between', type: 'choice', default: '0', choices: [{ value: '0', label: 'None' }, { value: '0.02', label: 'A thin white line' }] },
  ],
  fits: items => allImg(items) && items.length >= 2 && items.length <= 6 ? 50 : 0,
  async run({ items, options: o, progress }) {
    if (items.length < 2) throw new Error('Choose at least 2 pictures to join.');
    progress(0.1, 'Opening the pictures…');
    const bmps = [];
    for (const it of items) bmps.push(await open(it));
    const row = o.dir === 'row';
    const side = Math.min(4000, Math.min(...bmps.map(b => row ? b.height : b.width)));
    const sizes = bmps.map(b => row ? [b.width * side / b.height, side] : [side, b.height * side / b.width]);
    const gap = Math.round(side * Number(o.gap));
    const W = row ? sizes.reduce((s, z) => s + z[0], 0) + gap * (bmps.length - 1) : side;
    const H = row ? side : sizes.reduce((s, z) => s + z[1], 0) + gap * (bmps.length - 1);
    const scale = Math.min(1, 16000 / Math.max(W, H));
    const c = L.canvas(W * scale, H * scale), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    let p = 0;
    bmps.forEach((b, i) => { const [w, h] = sizes[i]; if (row) g.drawImage(b, p * scale, 0, w * scale, h * scale); else g.drawImage(b, 0, p * scale, w * scale, h * scale); p += (row ? w : h) + gap; });
    progress(0.8, 'Saving…');
    return result([{ blob: await save(c, 'jpg', 0.9), name: 'joined.jpg' }], 'Joined', `${c.width} × ${c.height} pixels.`);
  },
});

register({
  id: 'photo-sheet', cat: CAT, name: 'Make a contact sheet', help: 'Small copies of many photos on one page, with their names',
  words: 'contact sheet thumbnails overview index print photos grid collage', glyph: '▤', time: '5 sec',
  input: { ...IMG, label: 'Choose photos' },
  fits: items => allImg(items) && items.length >= 4 ? 45 : 0,
  async run({ items, progress }) {
    const per = 20, cols = 4, W = 2480, H = 3508, m = 100, cellW = (W - 2 * m) / cols, cellH = (H - 2 * m) / 5, out = [];
    for (let s = 0; s * per < items.length; s++) {
      const c = L.canvas(W, H), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
      const batch = items.slice(s * per, s * per + per);
      let ready = 0; // decode and shrink the whole page's photos at once, in workers
      const bmps = await L.parallel(batch, async it => { try { return await L.imageBitmap(it, { maxEdge: 640, open }); } catch { return null; } finally { progress((s * per + ++ready) / items.length, `Adding photo ${s * per + ready} of ${items.length}…`); } });
      for (const [n, it] of batch.entries()) {
        const bmp = bmps[n]; if (!bmp) continue;
        const x = m + (n % cols) * cellW, y = m + Math.floor(n / cols) * cellH, bw = cellW - 40, bh = cellH - 110;
        const k = Math.min(bw / bmp.width, bh / bmp.height), w = bmp.width * k, h = bmp.height * k;
        g.drawImage(bmp, x + 20 + (bw - w) / 2, y + 20 + (bh - h) / 2, w, h);
        g.fillStyle = '#222'; g.font = '36px system-ui, sans-serif'; g.textAlign = 'center';
        let label = it.name; while (g.measureText(label).width > bw && label.length > 4) label = label.slice(0, -4) + '…';
        g.fillText(label, x + cellW / 2, y + cellH - 50);
      }
      out.push({ blob: await save(c, 'jpg', 0.88), name: `contact-sheet${s ? '-' + (s + 1) : ''}.jpg` });
    }
    return result(out, out.length === 1 ? 'Your contact sheet is ready' : `${out.length} contact sheets are ready`, 'A4 size, ready to print.');
  },
});

register({
  id: 'photo-compare', cat: CAT, name: 'Compare two pictures', help: 'Side by side, and what is different',
  words: 'compare images difference diff before after spot the difference', glyph: 'A|B', time: '3 sec',
  input: { ...IMG, label: 'Choose 2 pictures' },
  fits: items => allImg(items) && items.length === 2 ? 50 : 0,
  async run({ items, progress }) {
    if (items.length !== 2) throw new Error('Choose exactly 2 pictures to compare.');
    const [a, b] = [await open(items[0]), await open(items[1])];
    progress(0.3, 'Comparing…');
    const k = Math.min(1, 2000 / Math.max(a.width, a.height)), w = Math.round(a.width * k), h = Math.round(a.height * k);
    const A = pixelsOf(drawCanvas(a, w, h)), B = pixelsOf(drawCanvas(b, w, h));
    const core = await api();
    const diff = core.difference(A.px, B.px);
    const changed = Number(core.diffCount(A.px, B.px, 24));
    const pct = changed / (w * h) * 100;
    const side = L.canvas(w * 2 + 20, h), g = side.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, side.width, h); g.drawImage(a, 0, 0, w, h);
    const kb = Math.min(w / b.width, h / b.height); g.drawImage(b, w + 20 + (w - b.width * kb) / 2, (h - b.height * kb) / 2, b.width * kb, b.height * kb);
    const sameSize = a.width === b.width && a.height === b.height;
    const out = [{ blob: await save(side, 'jpg'), name: 'side-by-side.jpg' }, { blob: await save(toCanvas(diff, w, h), 'png'), name: 'differences.png' }];
    return result(out, pct < 0.01 ? 'They look the same' : `${pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}% is different`,
      'The second file shows the differences in bright colours on black.', null,
      { rows: [['First picture', `${a.width} × ${a.height}`], ['Second picture', `${b.width} × ${b.height}${sameSize ? '' : ' (stretched to match)'}`], ['Pixels that differ', `${changed.toLocaleString()} of ${(w * h).toLocaleString()}`]] });
  },
});

// ══ Appearance filters (pixel maths in CleverLang) ════════════

const hexRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0; return [n >> 16, (n >> 8) & 255, n & 255]; };
function filter({ id, name, help, words, glyph, options, auto, verified, fits = 0, tag, apply, maxPixels = MAX_PIXELS }) {
  register({
    id, cat: CAT, name, help, words, glyph, verified, time: '3 sec', input: IMG,
    options, action: 'Do it',
    fits: items => allImg(items) && fits ? fits : 0,
    async run({ items, options: o, progress }) {
      const core = (await import('../gpu.js')).photoFast(L.coreWorker('photo')); // GPU when there is one, else wasm in a worker: same pixels, and the page never freezes
      let shrunk = false;
      const out = await each(items, progress, 'Changing', async it => {
        const { px, w, h, scaled } = await L.imagePixels(it, { maxPixels, open }); // decode + pixels in a worker
        shrunk ||= scaled;
        const res = await apply(core, px, w, h, o || {});
        const f = fmtFor(it);
        return { blob: await L.encodeImage({ px: res, w, h }, { type: TYPES[f], quality: 0.92 }), name: nameFor(it, tag || id.replace('photo-', ''), f) };
      });
      return result(out, 'Done', shrunk ? 'Very big pictures are made a little smaller first, so this is quick on any computer.' : 'Your original is not changed.', null, { view: 'compare' });
    },
  });
}
const A = 'Proven: see-through parts stay exactly as they were.';

filter({ id: 'photo-gray', name: 'Make a photo black and white', help: 'Shades of grey', glyph: 'B&W', fits: 30, tag: 'black-and-white',
  words: 'grayscale greyscale black and white monochrome desaturate', verified: 'Proven: a grey colour keeps its exact brightness. Tested: every pixel comes out grey.',
  apply: (c, px) => c.grayscale(px) });
filter({ id: 'photo-sepia', name: 'Give a photo an old brown look', help: 'Sepia, like an old print', glyph: 'OLD', fits: 15, tag: 'sepia',
  words: 'sepia vintage old photo brown antique retro filter', verified: A, apply: (c, px) => c.sepia(px) });
filter({ id: 'photo-invert', name: 'Make a negative of a picture', help: 'Swaps light and dark, and every colour', glyph: '±', tag: 'negative',
  words: 'invert colors negative reverse colours', verified: 'Proven: doing it twice gives back the exact original.', apply: (c, px) => c.invert(px) });
filter({ id: 'photo-bright', name: 'Make a photo brighter or darker', help: 'Brightness and contrast', glyph: '☀', fits: 25, auto: false, tag: 'adjusted',
  words: 'brightness contrast lighten darken exposure adjust',
  verified: 'Tested: at 100% nothing changes, and see-through parts are never touched.',
  options: [
    { id: 'b', label: 'Brightness', type: 'range', min: 0, max: 200, default: 120, unit: '%', help: '100% is as it is' },
    { id: 'c', label: 'Contrast', type: 'range', min: 0, max: 200, default: 110, unit: '%', help: '100% is as it is' }],
  apply: (c, px, w, h, o) => c.applyCurve(px, c.curveBrightContrast(o.b ?? 120, o.c ?? 110)) });
filter({ id: 'photo-sharpen', name: 'Make a blurry photo sharper', help: 'Brings out edges and detail', glyph: '◇', fits: 20, auto: false, tag: 'sharper',
  words: 'sharpen unsharp mask detail clarity crisp blurry', verified: A,
  options: [{ id: 'a', label: 'How much', type: 'choice', default: '100', choices: [{ value: '50', label: 'A little' }, { value: '100', label: 'Medium' }, { value: '200', label: 'A lot' }] }],
  apply: (c, px, w, h, o) => c.sharpen(px, w, h, Number(o.a || 100), Math.max(1, Math.round(Math.max(w, h) / 1200))) });
filter({ id: 'photo-blur', name: 'Blur a picture', help: 'Soft and out of focus', glyph: '◌', auto: false, tag: 'blurred', maxPixels: 6e6,
  words: 'blur gaussian soften defocus background blur', verified: A,
  options: [{ id: 'r', label: 'How much', type: 'choice', default: '0.01', choices: [{ value: '0.004', label: 'A little' }, { value: '0.01', label: 'Medium' }, { value: '0.025', label: 'A lot' }] }],
  apply: (c, px, w, h, o) => c.blur(px, w, h, Math.max(1, Math.round(Math.max(w, h) * Number(o.r || 0.01)))) });
filter({ id: 'photo-pixelate', name: 'Pixelate a picture', help: 'The whole picture in big squares, for a game look', glyph: '▚', auto: false, tag: 'pixelated',
  words: 'pixelate mosaic censor blur faces 8-bit retro pixel art', verified: A,
  options: [{ id: 'n', label: 'Squares across', type: 'choice', default: '40', choices: [{ value: '80', label: 'Small squares' }, { value: '40', label: 'Medium' }, { value: '16', label: 'Big squares' }] }],
  apply: (c, px, w, h, o) => c.pixelate(px, w, h, Math.max(2, Math.round(w / Number(o.n || 40)))) });
filter({ id: 'photo-posterize', name: 'Use fewer colours', help: 'Posterize: flat areas of colour, like a poster', glyph: '▧', auto: false, tag: 'poster',
  words: 'posterize poster reduce colors pop art flat',
  verified: 'Proven: doing it twice is the same as once. Tested: never more shades than you asked for.',
  options: [{ id: 'l', label: 'Shades of each colour', type: 'choice', default: '4', choices: [{ value: '2', label: '2' }, { value: '3', label: '3' }, { value: '4', label: '4' }, { value: '6', label: '6' }, { value: '8', label: '8' }] }],
  apply: (c, px, w, h, o) => c.applyCurve(px, c.curvePosterize(Number(o.l || 4))) });
filter({ id: 'photo-bw', name: 'Make a picture pure black and white', help: 'No grey at all. Good for scans of documents and drawings', glyph: '◐', auto: false, tag: 'bw',
  words: 'threshold black and white 1-bit binarize scan document line art stencil',
  verified: 'Tested: every pixel comes out pure black or pure white.',
  options: [{ id: 't', label: 'How dark is black', type: 'range', min: 20, max: 235, default: 128, help: 'Higher makes more of it black' }],
  apply: (c, px, w, h, o) => c.threshold(px, o.t ?? 128) });
filter({ id: 'photo-duotone', name: 'Make a two-colour picture', help: 'Duotone: dark parts one colour, light parts another', glyph: '◑', auto: false, tag: 'duotone',
  words: 'duotone two tone gradient map color effect spotify', verified: A,
  options: [{ id: 'a', label: 'Dark colour', type: 'color', default: '#1b1464' }, { id: 'b', label: 'Light colour', type: 'color', default: '#ff7a59' }],
  apply: (c, px, w, h, o) => c.gradientMap(px, Uint8Array.from([...hexRgb(o.a || '#1b1464'), ...hexRgb(o.b || '#ff7a59')])) });
filter({ id: 'photo-colorize', name: 'Tint a photo one colour', help: 'Colorize: the whole picture in shades of one colour', glyph: '◕', auto: false, tag: 'tinted',
  words: 'colorize tint monotone color overlay wash', verified: A,
  options: [{ id: 'c', label: 'Colour', type: 'color', default: '#2f6fb3' }],
  apply: (c, px, w, h, o) => c.gradientMap(px, Uint8Array.from([0, 0, 0, ...hexRgb(o.c || '#2f6fb3'), 255, 255, 255])) });
filter({ id: 'photo-vignette', name: 'Darken the corners of a photo', help: 'Vignette: draws the eye to the middle', glyph: '◎', auto: false, tag: 'vignette',
  words: 'vignette dark corners edges fade lomo', verified: A,
  options: [{ id: 's', label: 'How dark', type: 'choice', default: '50', choices: [{ value: '30', label: 'Light' }, { value: '50', label: 'Medium' }, { value: '80', label: 'Strong' }] }],
  apply: (c, px, w, h, o) => c.vignette(px, w, h, Number(o.s || 50)) });
filter({ id: 'photo-grain', name: 'Add film grain to a photo', help: 'A fine speckle, like old film', glyph: '∴', auto: false, tag: 'grain',
  words: 'film grain noise texture analog vintage',
  verified: 'Tested: no colour moves more than the amount you choose.',
  options: [{ id: 'a', label: 'How much', type: 'choice', default: '18', choices: [{ value: '8', label: 'A little' }, { value: '18', label: 'Medium' }, { value: '35', label: 'A lot' }] }],
  apply: (c, px, w, h, o) => c.grain(px, Number(o.a || 18), (Math.random() * 4294967295) >>> 0) });
filter({ id: 'photo-emboss', name: 'Make a picture look stamped', help: 'Emboss: raised edges in grey', glyph: '▲', tag: 'emboss',
  words: 'emboss relief stamp raised metal', verified: A, apply: (c, px, w, h) => c.emboss(px, w, h) });
filter({ id: 'photo-edges', name: 'Find the outlines in a picture', help: 'Edge detection: bright lines on black', glyph: '⌗', tag: 'outlines',
  words: 'edge detection sobel outline lines contour', verified: A, apply: (c, px, w, h) => c.edges(px, w, h) });
filter({ id: 'photo-sketch', name: 'Turn a photo into a pencil drawing', help: 'Like a sketch in pencil', glyph: '✎', fits: 15, tag: 'sketch', maxPixels: 8e6,
  words: 'pencil sketch drawing photo to sketch line art cartoon', verified: A, apply: (c, px, w, h) => c.sketch(px, w, h) });
filter({ id: 'photo-halftone', name: 'Make a newspaper-dot picture', help: 'Halftone: made of black dots', glyph: '⁘', auto: false, tag: 'halftone',
  words: 'halftone dots newspaper comic print pop art', verified: A,
  options: [{ id: 'n', label: 'Dot size', type: 'choice', default: '100', choices: [{ value: '160', label: 'Small' }, { value: '100', label: 'Medium' }, { value: '60', label: 'Big' }] }],
  apply: (c, px, w, h, o) => c.halftone(px, w, h, Math.max(4, Math.round(Math.max(w, h) / Number(o.n || 100)))) });
filter({ id: 'photo-solarize', name: 'Solarize a photo', help: 'The bright parts turn inside out, like a darkroom accident', glyph: '☼', tag: 'solarized',
  words: 'solarize solarise darkroom effect psychedelic', verified: A, apply: (c, px) => c.applyCurve(px, c.curveSolarize(128)) });
filter({ id: 'photo-hue', name: 'Change the colours of a picture', help: 'Hue shift: turns every colour round the colour wheel', glyph: 'HUE', auto: false, tag: 'hue',
  words: 'hue shift rotate colors recolor change colour',
  verified: 'Tested: greys stay grey, and a full turn gives the same picture.',
  options: [{ id: 'd', label: 'Turn the colours by', type: 'range', min: 0, max: 359, default: 90, unit: '°' }],
  apply: (c, px, w, h, o) => c.hueShift(px, o.d ?? 90) });
filter({ id: 'photo-gamma', name: 'Brighten the shadows of a photo', help: 'Gamma: lighter middle tones, without washing out the whites', glyph: 'γ', auto: false, tag: 'gamma',
  words: 'gamma correction midtones shadows brighten curve', verified: A,
  options: [{ id: 'g', label: 'Gamma', type: 'range', min: 0.3, max: 3, step: 0.1, default: 1.6, help: 'Above 1 is lighter, below 1 is darker' }],
  apply: (c, px, w, h, o) => { const g = Number(o.g || 1.6), lut = new Uint8Array(256); for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, 1 / g)); return c.applyCurve(px, lut); } });

register({
  id: 'photo-fixdark', cat: CAT, name: 'Fix a dark or dull photo', help: 'Makes it brighter and clearer, in one go',
  words: 'auto levels auto fix enhance dark photo brighten auto contrast colour cast dull underexposed', glyph: '✦', time: '3 sec', isNew: true,
  verified: 'Tested: see-through parts are never touched.',
  input: IMG,
  fits: items => allImg(items) ? 30 : 0,
  async run({ items, progress }) {
    const core = await api();
    let shrunk = false;
    const out = await each(items, progress, 'Fixing', async it => {
      const { px, w, h, scaled } = await L.imagePixels(it, { maxPixels: MAX_PIXELS, open });
      shrunk ||= scaled;
      const f = fmtFor(it);
      const fixed = await (await import('../gpu.js')).photoFast(L.coreWorker('photo')).autoLevels(px);
      return { blob: await L.encodeImage({ px: fixed, w, h }, { type: TYPES[f], quality: 0.92 }), name: nameFor(it, 'fixed', f) };
    });
    return result(out, 'Fixed', shrunk ? 'Very big pictures are made a little smaller first.' : 'Brighter, with the darkest and lightest parts stretched out.', null, { view: 'compare' });
  },
});

// ══ Film looks (cores/look.clvr: one grade in whole numbers, on the GPU or in wasm SIMD) ══
// A look is a channel mix (which also sets the saturation) and a tone curve per colour, 816 bytes made by
// the core's lookParams. The GPU runs the core's `par(gpu)` kernel gradeK (app/cores/look.wgsl); without a GPU,
// or if it fails, the wasm build's grade runs in a worker, 16 pixels at a time. The laws check both give
// exactly the plain loop's pixels, so the picture is the same on every computer.
const lookApi = () => L.lazy('core:look', () => L.core('look'));
const FILM = [
  ['warm', 2, 'Warm', 'Cosy, sunny colours'], ['golden', 8, 'Golden hour', 'The glow of late afternoon'],
  ['vintage', 7, 'Vintage', 'Soft and a little yellowed, like an old print'], ['faded', 5, 'Faded', 'Pale and soft, like a photo left in the sun'],
  ['matte', 4, 'Matte', 'Soft blacks, gentle colours'], ['cool', 3, 'Cool', 'Fresh, a little blue'],
  ['vivid', 6, 'Vivid', 'Stronger colours and contrast'], ['noir', 1, 'Noir', 'Dramatic black and white'],
];
let lookGpuP;
function lookGpu() {
  return lookGpuP ??= (async () => {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return null;
    const lim = adapter.limits;
    const device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize, maxBufferSize: lim.maxBufferSize } });
    device.lost.then(() => { lookGpuP = null; });
    const code = await fetch(new URL(L.withV('../cores/look.wgsl', await L.buildId()), import.meta.url)).then(r => { if (!r.ok) throw new Error('no shaders'); return r.text(); });
    const module = device.createShaderModule({ code });
    const info = await module.getCompilationInfo?.();
    if (info?.messages?.some(m => m.type === 'error')) return null;
    const entry = code.match(/fn (clever_wgsl_gradeK_k\d+)\(/)?.[1];
    if (!entry) return null;
    return { device, lim, pipe: device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: entry } }) };
  })().catch(() => null);
}
// The grade of px (RGBA) on the GPU: gradeK(out, src, par) with par = the 12 words, then the 768 curve entries.
// Bindings as `clever wgsl` lays them out (and app/gpu.js uses): out, inputs, the uniform [count, base, 0, len…], the trap flag.
async function gradeOnGpu({ device, lim, pipe }, px, par) {
  if (px.length % 4 || px.length > lim.maxStorageBufferBindingSize || px.length > lim.maxBufferSize) throw new Error('too big for the GPU');
  const S = GPUBufferUsage, WG = 64, PER = WG * 65535, n = px.length >> 2;
  const pw = new Uint32Array(780), dv = new DataView(par.buffer, par.byteOffset, par.length);
  for (let k = 0; k < 12; k++) pw[k] = dv.getUint32(k * 4, true);
  for (let j = 0; j < 768; j++) pw[12 + j] = par[48 + j];
  const buf = (bytes, usage) => device.createBuffer({ size: Math.max(16, Math.ceil(bytes / 4) * 4), usage });
  const src = buf(px.length, S.STORAGE | S.COPY_DST), out = buf(px.length, S.STORAGE | S.COPY_SRC), pb = buf(pw.byteLength, S.STORAGE | S.COPY_DST);
  const trap = buf(16, S.STORAGE | S.COPY_SRC | S.COPY_DST), made = [src, out, pb, trap];
  const data = px.byteOffset % 4 ? px.slice() : px;
  device.queue.writeBuffer(src, 0, data.buffer, data.byteOffset, data.length);
  device.queue.writeBuffer(pb, 0, pw);
  const enc = device.createCommandEncoder();
  for (let base = 0; base < n; base += PER) {
    const count = Math.min(PER, n - base), ub = buf(32, S.UNIFORM | S.COPY_DST);
    made.push(ub);
    device.queue.writeBuffer(ub, 0, Uint32Array.of(count, base, 0, n, 0, 780, 0, 0));
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [out, src, pb, ub, trap].map((b, i) => ({ binding: i, resource: { buffer: b } })) }));
    pass.dispatchWorkgroups(Math.ceil(count / WG));
    pass.end();
  }
  const read = device.createBuffer({ size: Math.ceil(px.length / 4) * 4, usage: S.MAP_READ | S.COPY_DST }), tread = device.createBuffer({ size: 16, usage: S.MAP_READ | S.COPY_DST });
  made.push(read, tread);
  enc.copyBufferToBuffer(out, 0, read, 0, Math.ceil(px.length / 4) * 4);
  enc.copyBufferToBuffer(trap, 0, tread, 0, 16);
  device.queue.submit([enc.finish()]);
  try {
    await Promise.all([read.mapAsync(GPUMapMode.READ), tread.mapAsync(GPUMapMode.READ)]);
    if (new Uint32Array(tread.getMappedRange())[0] !== 0) throw new Error('GPU kernel trapped');
    return new Uint8Array(read.getMappedRange().slice(0));
  } finally { for (const b of made) b.destroy(); }
}
// GPU for pictures of 256 K pixels or more (smaller ones are quicker without the round trip), else wasm in a worker.
// (filmGrade.last says which ran: 'gpu', 'wasm' or 'js'.) Without wasm, the JS build runs the plain loop: the vector
// code is written lane by lane there and is several times slower than gradeRef.
const lookWasmOn = () => L.lazy('look:wasm', async () => fetch(new URL(L.withV('../cores/look.wasm.json', await L.buildId()), import.meta.url)).then(r => r.json()).then(j => !!j.wasm).catch(() => false));
export async function filmGrade(px, par, { gpu = true } = {}) {
  if (gpu && px.length >= 4 << 18) {
    const g = await lookGpu();
    if (g) try { const r = await gradeOnGpu(g, px, par); filmGrade.last = 'gpu'; return r; } catch { /* fall back to wasm */ }
  }
  const wasm = await lookWasmOn();
  filmGrade.last = wasm ? 'wasm' : 'js';
  return L.coreWorker('look')[wasm ? 'grade' : 'gradeRef'](px, par);
}
register({
  id: 'photo-film-look', cat: CAT, name: 'Give a photo a film look', help: 'Warm, faded, vintage, black and white and more',
  words: 'film look filter preset photo filter colour grade color grading lut tone curve instagram filter noir vintage matte faded vivid golden hour warm cool cinematic analog film emulation',
  glyph: 'FILM', time: '3 sec', isNew: true, input: IMG,
  verified: 'Proven: see-through parts stay exactly as they were, and every colour stays in range. Tested: the fast way (graphics chip or wasm) gives exactly the same pixels as the plain way.',
  options: [
    { id: 'look', label: 'Look', type: 'choice', default: 'warm', choices: FILM.map(([value, , label, help]) => ({ value, label, help })) },
    { id: 'strength', label: 'How strong', type: 'choice', default: '100', choices: [{ value: '40', label: 'Gentle' }, { value: '70', label: 'Medium' }, { value: '100', label: 'Full' }] }],
  fits: items => allImg(items) ? 20 : 0,
  async run({ items, options: o, progress }) {
    const f = FILM.find(x => x[0] === o.look) || FILM[0];
    const par = (await lookApi()).lookParams(f[1], Math.max(0, Math.min(100, Number(o.strength ?? 100))));
    let shrunk = false;
    const out = await each(items, progress, 'Changing', async it => {
      const { px, w, h, scaled } = await L.imagePixels(it, { maxPixels: MAX_PIXELS, open }); // decode + pixels in a worker
      shrunk ||= scaled;
      const res = await filmGrade(px, par);
      const fmt = fmtFor(it);
      return { blob: await L.encodeImage({ px: res, w, h }, { type: TYPES[fmt], quality: 0.92 }), name: nameFor(it, f[0], fmt) };
    });
    return result(out, `${f[2]} look`, shrunk ? 'Very big pictures are made a little smaller first, so this is quick on any computer.' : 'Your original is not changed.', null, { view: 'compare' });
  },
});

// ══ Text on pictures ══════════════════════════════════════════

function wrapLines(g, text, maxW) {
  const lines = [];
  for (const para of String(text).split(/\n/)) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (g.measureText(t).width > maxW && line) { lines.push(line); line = word; } else line = t;
    }
    lines.push(line);
  }
  return lines;
}

// Biggest font (up to `max`) at which `text` wraps to fit inside w × h.
function fitText(g, text, w, h, weight = 600, max = 400) {
  let size = Math.max(6, Math.min(max, h * 0.8));
  for (let i = 0; i < 40; i++) {
    g.font = `${weight} ${size}px system-ui, sans-serif`;
    const lines = wrapLines(g, text, w), widest = Math.max(...lines.map(l => g.measureText(l).width));
    if ((lines.length * size * 1.25 <= h && widest <= w) || size <= 6) return { size, lines };
    size *= 0.9;
  }
  return { size, lines: [text] };
}
function drawTextBox(g, text, r, { fill = '#fff', stroke = 'rgba(0,0,0,0.6)', align = 'center' } = {}) {
  const { size, lines } = fitText(g, text, r.w, r.h);
  g.fillStyle = fill; g.strokeStyle = stroke; g.lineWidth = Math.max(1, size / 14); g.lineJoin = 'round';
  g.textAlign = align; g.textBaseline = 'middle';
  const x = align === 'center' ? r.x + r.w / 2 : r.x, top = r.y + (r.h - lines.length * size * 1.25) / 2 + size * 0.625;
  lines.forEach((l, i) => { if (stroke) g.strokeText(l, x, top + i * size * 1.25); g.fillText(l, x, top + i * size * 1.25); });
}

register({
  id: 'photo-watermark', cat: CAT, name: 'Put your name on a photo', help: 'A watermark, so people know it’s yours',
  words: 'watermark text copyright name logo stamp protect photo', glyph: '©', time: 'Instant',
  input: IMG, showOptions: true, action: 'Add it',
  options: [
    { id: 'text', label: 'Words', type: 'text', default: '', placeholder: '© Your name', required: true },
    { id: 'where', label: 'Where', type: 'choice', default: 'here', choices: [{ value: 'here', label: 'In the box I place' }, { value: 'all', label: 'All over', help: 'Hardest to remove' }] },
    { id: 'place', label: 'Place it', type: 'place', boxLabel: 'Your name', source: 'image', default: { x: 0.55, y: 0.86, w: 0.4, h: 0.09 }, ghost: v => v.text || '© Your name' },
    { id: 'strength', label: 'How strong', type: 'choice', default: '0.55', choices: [{ value: '0.3', label: 'Faint' }, { value: '0.55', label: 'Medium' }, { value: '0.85', label: 'Strong' }] },
  ],
  async run({ items, options: o, progress }) {
    const text = (o.text || '').trim();
    if (!text) throw new Error('Type the words to put on the photo, such as your name.');
    const out = await each(items, progress, 'Marking', async it => {
      const bmp = await open(it), c = drawCanvas(bmp), g = c.getContext('2d'), W = c.width, H = c.height;
      g.globalAlpha = Number(o.strength || 0.55);
      if (o.where === 'all') {
        const size = Math.max(12, Math.round(Math.min(W, H) * 0.06));
        g.font = `600 ${size}px system-ui, sans-serif`; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = Math.max(1, size / 14);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.rotate(-Math.PI / 6);
        const tw = g.measureText(text).width + size * 3;
        for (let y = -H; y < H * 2; y += size * 4) for (let x = -W; x < W * 2; x += tw) { const xx = x + (Math.round(y / (size * 4)) % 2) * tw / 2; g.strokeText(text, xx, y); g.fillText(text, xx, y); }
      } else drawTextBox(g, text, boxOf(bmp, o.place || { x: 0.55, y: 0.86, w: 0.4, h: 0.09 }));
      const f = fmtFor(it);
      return { blob: await save(c, f, 0.92), name: nameFor(it, 'watermarked', f) };
    });
    return result(out, 'Your name is on it', undefined, null, { view: 'compare' });
  },
});

register({
  id: 'photo-caption', cat: CAT, name: 'Write words on a photo', help: 'A caption on the photo, or in a white strip below it',
  words: 'add text to photo caption title label write on image', glyph: 'Aa', time: 'Instant',
  input: IMG1, showOptions: true, action: 'Add the words',
  options: [
    { id: 'text', label: 'Words', type: 'textarea', default: '', placeholder: 'Grandma’s 80th birthday, June 2026', required: true },
    { id: 'where', label: 'Where', type: 'choice', default: 'on', choices: [{ value: 'on', label: 'On the photo, in the box' }, { value: 'below', label: 'In a white strip below' }] },
    { id: 'place', label: 'Place the words', type: 'place', boxLabel: 'Your words', source: 'image', default: { x: 0.1, y: 0.78, w: 0.8, h: 0.16 }, ghost: v => v.text || 'Your words' },
    { id: 'colour', label: 'Colour of the words', type: 'color', default: '#ffffff' },
  ],
  async run({ items, options: o }) {
    const text = (o.text || '').trim();
    if (!text) throw new Error('Type the words to put on the photo.');
    const it = items[0], bmp = await open(it), W = bmp.width;
    if (o.where === 'below') {
      const size = Math.max(14, Math.round(Math.min(W, bmp.height) * 0.05));
      const probe = L.canvas(1, 1).getContext('2d'); probe.font = `600 ${size}px system-ui, sans-serif`;
      const lines = wrapLines(probe, text, W * 0.9), block = lines.length * size * 1.25 + size;
      const c = L.canvas(W, bmp.height + block), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
      drawTextBox(g, text, { x: W * 0.05, y: bmp.height, w: W * 0.9, h: block }, { fill: '#222', stroke: null });
      const f = fmtFor(it);
      return result([{ blob: await save(c, f, 0.92), name: nameFor(it, 'caption', f) }], 'Words added');
    }
    const c = drawCanvas(bmp), g = c.getContext('2d');
    const light = hexRgb(o.colour || '#ffffff').reduce((s, v) => s + v, 0) > 384;
    drawTextBox(g, text, boxOf(bmp, o.place), { fill: o.colour || '#fff', stroke: light ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.7)' });
    const f = fmtFor(it);
    return result([{ blob: await save(c, f, 0.92), name: nameFor(it, 'caption', f) }], 'Words added');
  },
});

// ══ Hide part of a photo ══════════════════════════════════════

register({
  id: 'photo-hide', cat: CAT, name: 'Hide part of a photo', help: 'Blur or cover a face, a number plate or an address',
  words: 'blur face censor pixelate part redact hide number plate license plate anonymize black out region', glyph: '▒', time: '2 sec', isNew: true,
  verified: 'Proven and tested in the core: the blur and squares never change what is see-through.',
  input: IMG, showOptions: true, action: 'Hide it',
  options: [
    { id: 'how', label: 'How', type: 'choice', default: 'blur', choices: [{ value: 'blur', label: 'Blur it' }, { value: 'pixels', label: 'Big squares' }, { value: 'black', label: 'Cover it in black' }] },
    { id: 'area', label: 'Part to hide', type: 'area', boxLabel: 'Hide this', source: 'image', default: { x: 0.35, y: 0.2, w: 0.3, h: 0.3 } },
  ],
  fits: items => oneImg(items) ? 20 : 0,
  async run({ items, options: o, progress }) {
    const core = await api();
    const out = await each(items, progress, 'Hiding', async it => {
      const bmp = await open(it), c = drawCanvas(bmp), g = c.getContext('2d', { willReadFrequently: true });
      const r = boxOf(bmp, o.area || { x: 0.35, y: 0.2, w: 0.3, h: 0.3 }), x = Math.floor(r.x), y = Math.floor(r.y), w = Math.ceil(r.w), h = Math.ceil(r.h);
      if (o.how === 'black') { g.fillStyle = '#000'; g.fillRect(x, y, w, h); }
      else {
        const d = g.getImageData(x, y, w, h), px = new Uint8Array(d.data.buffer);
        const res = o.how === 'pixels' ? core.pixelate(px, w, h, Math.max(4, Math.round(Math.max(w, h) / 8)))
          : core.blur(core.pixelate(px, w, h, Math.max(2, Math.round(Math.max(w, h) / 40))), w, h, Math.max(3, Math.round(Math.max(w, h) / 12)));
        g.putImageData(new ImageData(new Uint8ClampedArray(res.buffer, res.byteOffset, w * h * 4), w, h), x, y);
      }
      const f = fmtFor(it);
      return { blob: await save(c, f, 0.92), name: nameFor(it, 'hidden', f) };
    });
    return result(out, 'Hidden', 'Your original is not changed.', null, { view: 'compare' });
  },
});

// ══ Colours ═══════════════════════════════════════════════════

const hex2 = n => n.toString(16).padStart(2, '0');
register({
  id: 'photo-colours', cat: CAT, name: 'Find the main colours in a picture', help: 'A colour palette, with codes you can copy',
  words: 'color palette extractor dominant colours picker hex codes scheme median cut', glyph: '●●●', time: 'Instant',
  verified: 'Tested: the colour counts add up to every visible pixel.',
  input: IMG1,
  fits: items => oneImg(items) ? 20 : 0,
  async run({ items }) {
    const bmp = await open(items[0]);
    const { px, w, h } = pixelsOf(bmp, 160 * 160);
    const pal = (await api()).palette(px, 8);
    const cols = [];
    for (let i = 0; i + 7 <= pal.length; i += 7) cols.push({ hex: '#' + hex2(pal[i]) + hex2(pal[i + 1]) + hex2(pal[i + 2]), n: pal[i + 3] | pal[i + 4] << 8 | pal[i + 5] << 16 | pal[i + 6] << 24 });
    if (!cols.length) throw new Error('This picture is completely see-through, so it has no colours to find.');
    const total = cols.reduce((s, c) => s + c.n, 0);
    const strip = L.canvas(800, 200), g = strip.getContext('2d');
    let x = 0; for (const c of cols) { const cw = 800 * c.n / total; g.fillStyle = c.hex; g.fillRect(x, 0, cw + 1, 200); x += cw; }
    const blob = await save(strip, 'png');
    return {
      headline: `${cols.length} main colours`, sub: 'Biggest first. Copy the codes into any design program.',
      html: `<div class="ui-row">${cols.map(c => `<span class="ui-swatch ui-swatch--lg" style="--swatch:${c.hex}" title="${c.hex}"></span>`).join('')}</div>`,
      rows: cols.map(c => [c.hex.toUpperCase(), `${Math.round(c.n / total * 100)}% of the picture`]),
      text: cols.map(c => c.hex.toUpperCase()).join('\n'),
      files: [{ blob, name: `${L.baseName(items[0].file)}-colours.png` }], preview: L.url(blob),
      view: { type: 'swatches', colours: cols.map(c => ({ hex: c.hex, share: c.n / total })) },
    };
  },
});

// ══ Info and privacy ══════════════════════════════════════════

const KIND_NAMES = { jpeg: 'JPG photo', png: 'PNG picture', heic: 'iPhone photo (HEIC)', gif: 'GIF', webp: 'WebP picture', avif: 'AVIF picture', bmp: 'BMP picture', tiff: 'TIFF picture', ico: 'Icon (ICO)', svg: 'Drawing (SVG)' };
const ratio = (w, h) => { const g = (a, b) => b ? g(b, a % b) : a, d = g(w, h); const r = [w / d, h / d]; return r[0] <= 32 && r[1] <= 32 ? `${r[0]}:${r[1]}` : `${(w / h).toFixed(2)}:1`; };
register({
  id: 'photo-info', cat: CAT, name: 'See the size of a picture', help: 'Pixels, file size, and how big it prints',
  words: 'image info dimensions resolution megapixels dpi print size file size metadata width height', glyph: 'i', time: 'Instant',
  input: IMG1,
  fits: items => oneImg(items) ? 30 : 0,
  async run({ items }) {
    const it = items[0], bmp = await open(it), w = bmp.width, h = bmp.height;
    const mp = w * h / 1e6, inch = v => v / 300, cm = v => v / 300 * 2.54;
    return {
      headline: `${w.toLocaleString()} × ${h.toLocaleString()} pixels`, sub: `${KIND_NAMES[it.kind] || 'Picture'} · ${L.size(it.size)}`, preview: it.preview,
      rows: [['Width × height', `${w} × ${h} pixels`], ['Megapixels', mp < 0.1 ? mp.toFixed(3) : mp.toFixed(1)], ['Shape', `${ratio(w, h)}${w === h ? ' (square)' : w > h ? ' (wide)' : ' (tall)'}`],
        ['File size', `${L.size(it.size)} (${it.size.toLocaleString()} bytes)`], ['Type', KIND_NAMES[it.kind] || it.kind],
        ['Sharp print size (300 dpi)', `${cm(w).toFixed(1)} × ${cm(h).toFixed(1)} cm (${inch(w).toFixed(1)} × ${inch(h).toFixed(1)} in)`],
        ['Largest OK print (150 dpi)', `${(w / 150 * 2.54).toFixed(0)} × ${(h / 150 * 2.54).toFixed(0)} cm`]],
    };
  },
});

// EXIF lines from the core → { name: value }
function parseExif(bytes) { const o = {}; for (const line of dec(bytes).split('\n')) { const i = line.indexOf('='); if (i > 0) o[line.slice(0, i)] = line.slice(i + 1); } return o; }
const rat = s => { if (!s) return NaN; const [n, d] = s.split('/').map(Number); return d ? n / d : NaN; };
function gpsOf(x) {
  const dms = s => { const p = (s || '').split(',').map(rat); return p.length === 3 && p.every(Number.isFinite) ? p[0] + p[1] / 60 + p[2] / 3600 : NaN; };
  let lat = dms(x.GPSLatitude), lon = dms(x.GPSLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
  if (x.GPSLatitudeRef === 'S') lat = -lat;
  if (x.GPSLongitudeRef === 'W') lon = -lon;
  return { lat, lon, text: `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}` };
}
const when = s => { const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(s || ''); if (!m) return s; const d = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]); return isNaN(d) ? s : d.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' }); };
const ORIENT = { 1: 'Normal', 3: 'Upside down', 6: 'Turned right', 8: 'Turned left', 2: 'Mirrored', 4: 'Mirrored, upside down', 5: 'Mirrored, turned', 7: 'Mirrored, turned' };
function exifRows(x) {
  const rows = [], add = (k, v) => v && rows.push([k, v]);
  add('Camera', [x.Make, x.Model && !(x.Make && x.Model.startsWith(x.Make)) ? x.Model : x.Model].filter(Boolean).join(' ').replace(/^(\S+) \1/, '$1'));
  add('Taken on', when(x.DateTimeOriginal || x.DateTime));
  const gps = gpsOf(x);
  if (gps) { add('Place (map position)', gps.text); add('Height above sea', x.GPSAltitude ? `${Math.round(rat(x.GPSAltitude))} m${x.GPSAltitudeRef === '1' ? ' below' : ''}` : ''); }
  add('Lens', x.LensModel);
  const et = rat(x.ExposureTime); add('Shutter speed', Number.isFinite(et) ? (et >= 1 ? `${et} s` : `1/${Math.round(1 / et)} s`) : '');
  const fn = rat(x.FNumber); add('Aperture', Number.isFinite(fn) ? `f/${fn.toFixed(1)}` : '');
  add('ISO', x.ISO?.split(',')[0]);
  const fl = rat(x.FocalLength); add('Focal length', Number.isFinite(fl) ? `${Math.round(fl)} mm${x.FocalLength35 ? ` (${x.FocalLength35} mm on 35 mm film)` : ''}` : '');
  if (x.Flash) add('Flash', (+x.Flash & 1) ? 'Fired' : 'Did not fire');
  if (x.Orientation && x.Orientation !== '1') add('Turned', ORIENT[x.Orientation] || x.Orientation);
  add('Program used', x.Software); add('Photographer', x.Artist); add('Copyright', x.Copyright); add('Description', x.Description);
  add('Camera serial number', x.SerialNumber);
  return { rows, gps };
}

register({
  id: 'photo-exif', cat: CAT, name: 'See when and where a photo was taken', help: 'The hidden details: camera, date and place',
  words: 'exif viewer metadata photo details gps location camera date taken image info reader', glyph: 'EXIF', time: 'Instant',
  verified: 'Tested: reading any file, even a damaged one, never fails or reads outside it.',
  input: IMG1,
  fits: items => oneImg(items) && ['jpeg', 'heic', 'tiff'].includes(items[0].kind) ? 45 : 0,
  async run({ items }) {
    const it = items[0];
    const x = parseExif((await api()).exifRead(await L.bytes(it.file)));
    const { rows, gps } = exifRows(x);
    if (!rows.length) return { headline: 'No hidden details', sub: 'This picture doesn’t say which camera took it, when, or where.', preview: it.preview };
    return {
      headline: gps ? 'This photo shows where it was taken' : 'Photo details', preview: it.preview,
      sub: gps ? 'Anyone you send it to can see this place. Use “Remove hidden details” before sharing it.' : 'Details saved inside the photo by the camera.',
      rows, text: gps ? `https://www.openstreetmap.org/?mlat=${gps.lat.toFixed(5)}&mlon=${gps.lon.toFixed(5)}#map=16/${gps.lat.toFixed(5)}/${gps.lon.toFixed(5)}` : undefined,
    };
  },
});

const FLAG_WORDS = [[1, 'camera details (EXIF)'], [2, 'the place it was taken (GPS)'], [4, 'editing history (XMP)'], [8, 'captions and keywords (IPTC)'], [16, 'comments'], [32, 'text notes'], [128, 'maker notes and extra pictures'], [256, 'the date it was saved']];
register({
  id: 'photo-clean', cat: CAT, name: 'Remove hidden details from a photo', help: 'Takes out the place, date and camera before you share it',
  words: 'remove exif strip metadata gps location privacy clean photo scrub anonymize', glyph: 'GPS', time: 'Instant', isNew: true,
  verified: 'Tested: after removal no camera details, place, comments or extra pictures are left, and JPG and PNG pictures keep every pixel.',
  input: IMG,
  fits: items => allImg(items) ? (items.every(i => ['jpeg', 'heic'].includes(i.kind)) ? 55 : 30) : 0,
  async run({ items, progress }) {
    const core = await api();
    const found = new Set(); let lossless = 0;
    const out = await each(items, progress, 'Cleaning', async it => {
      const b = await L.bytes(it.file);
      const flags = core.metaFound(b), x = parseExif(core.exifRead(b));
      FLAG_WORDS.forEach(([f, w]) => (flags & f) && found.add(w));
      if (gpsOf(x)) found.add('the place it was taken (GPS)');
      const turnedPhoto = x.Orientation && x.Orientation !== '1';
      if ((it.kind === 'jpeg' && !turnedPhoto) || it.kind === 'png') {
        const s = core.metaStrip(b);
        if (s.length > 0) { lossless++; return { blob: new Blob([s], { type: it.kind === 'png' ? 'image/png' : 'image/jpeg' }), name: nameFor(it, 'clean', it.kind === 'png' ? 'png' : 'jpg') }; }
      }
      // Other kinds (and turned photos): draw a fresh copy, which carries no hidden details at all.
      if (it.kind !== 'png' && it.kind !== 'jpeg') found.add('everything else the file held');
      const f = fmtFor(it);
      return { blob: await save(drawCanvas(await open(it)), f, 0.95), name: nameFor(it, 'clean', f) };
    });
    const list = [...found];
    return result(out, list.length ? 'Hidden details removed' : 'There were no hidden details',
      lossless === out.length ? 'The picture itself is exactly the same.' : lossless ? 'Some were saved as a fresh copy, which looks the same.' : 'Saved as a fresh copy, which looks the same.', null,
      { rows: list.length ? list.map(w => ['Removed', w]) : [['Found', 'nothing hidden']] });
  },
});

// ══ Backgrounds ═══════════════════════════════════════════════

const bgVerified = 'Tested: it only ever makes pixels see-through. It never changes a colour.';
async function bgTool(items, progress, fn, tag) {
  const core = await api();
  const out = await each(items, progress, 'Cutting out', async it => {
    const { px, w, h } = pixelsOf(await open(it), 16e6);
    return { blob: await save(toCanvas(fn(core, px, w, h), w, h), 'png'), name: nameFor(it, tag, 'png') };
  });
  return result(out, 'Background removed', 'Saved as PNG, so the background stays see-through.', null, { view: 'compare' });
}
register({
  id: 'photo-nowhite', cat: CAT, name: 'Remove a white background', help: 'For logos, products and drawings on white',
  words: 'remove white background transparent png logo cutout', glyph: 'PNG', time: '3 sec', verified: bgVerified,
  input: IMG,
  fits: items => allImg(items) && items.every(i => ['png', 'jpeg', 'webp', 'gif', 'bmp'].includes(i.kind)) ? 25 : 0,
  run: ({ items, progress }) => bgTool(items, progress, (c, px, w, h) => c.removeColour(px, w, h, 255, 255, 255, 24, 1), 'no-background'),
});
register({
  id: 'photo-nobg', cat: CAT, name: 'Remove a background colour', help: 'A plain background of any colour becomes see-through',
  words: 'remove background color chroma key green screen transparent solid colour', glyph: 'BG', time: '3 sec', verified: bgVerified,
  input: IMG, showOptions: true, action: 'Remove it',
  options: [
    { id: 'pick', label: 'Which colour', type: 'choice', default: 'auto', choices: [{ value: 'auto', label: 'Find it for me', help: 'The colour at the corners' }, { value: 'mine', label: 'I’ll choose' }] },
    { id: 'colour', label: 'Colour', type: 'color', default: '#00ff00' },
    { id: 'tol', label: 'How close a colour also goes', type: 'choice', default: '40', choices: [{ value: '15', label: 'Only that exact colour' }, { value: '40', label: 'Similar colours' }, { value: '80', label: 'A wide range' }] },
    { id: 'edges', label: 'Only the background around the edges (keeps the same colour inside)', type: 'check', default: true },
  ],
  run: ({ items, progress, options: o }) => bgTool(items, progress, (c, px, w, h) => {
    let rgb = hexRgb(o.colour);
    if (o.pick !== 'mine') { // average of the four corners
      const at = (x, y) => (y * w + x) * 4, cs = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
      rgb = [0, 1, 2].map(k => Math.round(cs.reduce((s, i) => s + px[i + k], 0) / 4));
    }
    return c.removeColour(px, w, h, ...rgb, Number(o.tol || 40), o.edges === false ? 0 : 1);
  }, 'no-background'),
});
register({
  id: 'photo-signature', cat: CAT, name: 'Cut out a signature', help: 'Photo of a signature on paper → see-through PNG for documents',
  words: 'signature extractor transparent signature remove paper ink scan sign', draw: 't-sign', time: '3 sec', isNew: true,
  verified: 'Tested: it only ever makes paper see-through (with “As it is”, no ink colour changes), and the crop always keeps every bit of ink: the box touches the ink on all four sides.',
  input: IMG1,
  options: [{ id: 'ink', label: 'Ink colour', type: 'choice', default: 'keep', choices: [{ value: 'keep', label: 'As it is' }, { value: 'black', label: 'Black' }, { value: 'blue', label: 'Dark blue' }] }],
  fits: items => oneImg(items) ? 15 : 0,
  async run({ items, options: o }) {
    const core = await api(), pix = await L.core('pixels');
    const { px, w, h } = pixelsOf(await open(items[0]), 16e6);
    // Paper brightness: the brightness most pixels are brighter than (80th percentile); ink is well below it.
    // The histogram, the recolouring and the ink box run in CleverLang (cores/pixels.clvr).
    const paper = pix.paperLevel(px);
    let res = core.inkOnly(px, Math.max(40, paper - 45));
    if (o?.ink && o.ink !== 'keep') { const [r, g, b] = o.ink === 'black' ? [20, 20, 20] : [18, 40, 120]; res = pix.recolour(res, r, g, b); }
    // crop to the ink, with a small margin
    const box = pix.alphaBox(res, w, 40);
    if (!box.length) throw new Error('We couldn’t find any ink. Take the photo in good light, with the signature filling most of the picture.');
    const bv = new DataView(box.buffer, box.byteOffset, 16);
    let [x0, y0, x1, y1] = [0, 4, 8, 12].map(k => bv.getUint32(k, true));
    const m = Math.round(Math.max(w, h) * 0.02); x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
    const full = toCanvas(res, w, h), c = L.canvas(x1 - x0 + 1, y1 - y0 + 1); c.getContext('2d').drawImage(full, -x0, -y0);
    return result([{ blob: await save(c, 'png'), name: 'signature.png' }], 'Your signature is ready', 'See-through PNG. Put it into Word or a PDF over the signature line.', null, { view: 'compare' });
  },
});

// ══ Make things ═══════════════════════════════════════════════

async function squarePng(bmp, size) {
  const r = cropTo(bmp, 1, 1), c = cutOut(bmp, r, size, size);
  return save(c, 'png');
}
register({
  id: 'photo-favicon', cat: CAT, name: 'Make a website icon (favicon)', help: 'A favicon.ico file, plus the icon phones use',
  words: 'favicon ico generator website icon browser tab apple touch icon convert png to ico', glyph: 'ICO', time: '2 sec',
  verified: 'Tested: the icon file’s header always matches the pictures inside it, and each picture comes back out unchanged.',
  input: IMG1,
  fits: items => oneImg(items) && ['png', 'svg', 'jpeg', 'webp'].includes(items[0].kind) ? 15 : 0,
  async run({ items }) {
    const bmp = await open(items[0]), sizes = [16, 32, 48, 64], pngs = [];
    for (const s of sizes) pngs.push(await L.bytes(await squarePng(bmp, s)));
    const table = new Uint8Array(6 * sizes.length), dv = new DataView(table.buffer);
    sizes.forEach((s, i) => { table[i * 6] = s % 256; table[i * 6 + 1] = s % 256; dv.setUint32(i * 6 + 2, pngs[i].length, true); });
    const joined = new Uint8Array(pngs.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of pngs) { joined.set(p, o); o += p.length; }
    const core = await api(), ico = core.icoPack(joined, table);
    if (!ico.length || !core.icoCheck(ico)) throw new Error('We couldn’t make the icon. Try a different picture.');
    const files = [{ blob: new Blob([ico], { type: 'image/x-icon' }), name: 'favicon.ico' }, { blob: await squarePng(bmp, 180), name: 'apple-touch-icon.png' }, { blob: await squarePng(bmp, 512), name: 'icon-512.png' }];
    return { headline: 'Your website icon is ready', sub: 'favicon.ico holds 16, 32, 48 and 64 pixel sizes.', preview: L.url(files[2].blob), files,
      text: '<link rel="icon" href="/favicon.ico" sizes="any">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">' };
  },
});

const APP_SIZES = [['ios', [1024, 180, 167, 152, 120, 87, 80, 76, 60, 58, 40, 29, 20]], ['android', [512, 192, 144, 96, 72, 48, 36]]];
register({
  id: 'photo-appicons', cat: CAT, name: 'Make app icons in every size', help: 'For iPhone, iPad and Android, in one ZIP',
  words: 'app icon generator ios android sizes resize icon set launcher', glyph: 'APP', time: '3 sec',
  input: IMG1,
  fits: items => oneImg(items) && ['png', 'svg'].includes(items[0].kind) ? 10 : 0,
  async run({ items, progress }) {
    const bmp = await open(items[0]), files = [];
    let n = 0; const total = APP_SIZES.reduce((s, [, l]) => s + l.length, 0);
    for (const [os, list] of APP_SIZES) for (const s of list) { progress(n++ / total, `Making ${s} × ${s}…`); files.push({ blob: await squarePng(bmp, s), name: `${os}/icon-${s}.png` }); }
    const z = await L.zip(files, 'app-icons.zip');
    return { headline: `${files.length} icons are ready`, sub: 'In one ZIP folder: an “ios” folder and an “android” folder.', preview: L.url(files[0].blob), files: [z] };
  },
});

// GIF89a file around LZW frames made by the CleverLang core.
async function makeGif(frames, w, h, delayCs, onFrame) {
  const core = await api(), parts = [];
  const u16 = v => [v & 255, v >> 8];
  parts.push(enc('GIF89a'), Uint8Array.from([...u16(w), ...u16(h), 0x70, 0, 0]));
  parts.push(Uint8Array.from([0x21, 0xFF, 0x0B, ...enc('NETSCAPE2.0'), 3, 1, 0, 0, 0]));
  for (const [n, px] of frames.entries()) {
    onFrame?.(n);
    await tick();
    // palette from a sample of the frame, then every pixel mapped to it
    const step = Math.max(1, Math.floor(px.length / 4 / 40000)), sample = new Uint8Array(Math.ceil(px.length / 4 / step) * 4);
    for (let i = 0, j = 0; i < px.length; i += 4 * step, j += 4) { sample[j] = px[i]; sample[j + 1] = px[i + 1]; sample[j + 2] = px[i + 2]; sample[j + 3] = 255; }
    const p7 = core.palette(sample, 256), count = p7.length / 7, pal = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) pal.set(p7.subarray(i * 7, i * 7 + 3), i * 3);
    const bits = Math.max(1, Math.ceil(Math.log2(Math.max(2, count)))), table = new Uint8Array(3 << bits); table.set(pal);
    const idx = core.mapPalette(px, pal);
    parts.push(Uint8Array.from([0x21, 0xF9, 4, 0x04, ...u16(delayCs), 0, 0]));
    parts.push(Uint8Array.from([0x2C, 0, 0, 0, 0, ...u16(w), ...u16(h), 0x80 | (bits - 1)]), table);
    parts.push(core.lzwEncode(idx, Math.max(2, bits)));
  }
  parts.push(Uint8Array.from([0x3B]));
  return new Blob(parts, { type: 'image/gif' });
}
register({
  id: 'photo-gif', cat: CAT, name: 'Make a moving picture (GIF)', help: 'Your photos one after another, as a GIF that plays by itself',
  words: 'gif maker animated gif images to gif slideshow animation loop', glyph: 'GIF', time: '10 sec',
  verified: 'Tested: the GIF compression gets back every pixel exactly, even for long animations.',
  input: { ...IMG, label: 'Choose 2 or more photos' }, showOptions: true, action: 'Make the GIF',
  options: [
    { id: 'speed', label: 'Each picture shows for', type: 'choice', default: '100', choices: [{ value: '25', label: '¼ second' }, { value: '50', label: '½ second' }, { value: '100', label: '1 second' }, { value: '200', label: '2 seconds' }] },
    { id: 'size', label: 'Size', type: 'choice', default: '480', choices: [{ value: '320', label: 'Small', help: '320 pixels' }, { value: '480', label: 'Medium', help: '480 pixels' }, { value: '720', label: 'Large', help: '720 pixels' }] },
  ],
  fits: items => allImg(items) && items.length >= 2 ? 50 : 0,
  async run({ items, options: o, progress }) {
    if (items.length < 2) throw new Error('Choose at least 2 photos to make a moving picture.');
    if (items.length > 200) throw new Error('That’s a lot of photos. Choose up to 200.');
    const bmps = [];
    for (const [n, it] of items.entries()) { progress(n / items.length * 0.3, `Opening photo ${n + 1} of ${items.length}…`); bmps.push(await open(it)); }
    const edge = Number(o.size || 480), k = edge / Math.max(bmps[0].width, bmps[0].height);
    const w = Math.round(bmps[0].width * k), h = Math.round(bmps[0].height * k);
    const frames = bmps.map(b => { const c = L.canvas(w, h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); const s = Math.min(w / b.width, h / b.height); g.imageSmoothingQuality = 'high'; g.drawImage(b, (w - b.width * s) / 2, (h - b.height * s) / 2, b.width * s, b.height * s); return new Uint8Array(g.getImageData(0, 0, w, h).data.buffer); });
    const blob = await makeGif(frames, w, h, Number(o.speed || 100), n => progress(0.3 + 0.7 * n / frames.length, `Adding picture ${n + 1} of ${frames.length}…`));
    return { headline: 'Your moving picture is ready', sub: `${frames.length} pictures · ${w} × ${h} · ${L.size(blob.size)}. It plays over and over.`, files: [{ blob, name: 'moving-picture.gif' }], preview: L.url(blob) };
  },
});

register({
  id: 'photo-base64', cat: CAT, name: 'Turn a picture into text (Base64)', help: 'For pasting a picture into code or an email template',
  words: 'image to base64 data uri data url encode embed html css', glyph: 'B64', time: 'Instant',
  verified: 'Tested: decoding the text gives back the exact file.',
  input: IMG1,
  options: [{ id: 'as', label: 'As', type: 'choice', default: 'url', choices: [{ value: 'url', label: 'Data URL (data:image/…)' }, { value: 'raw', label: 'Just the Base64 text' }] }],
  fits: items => oneImg(items) && items[0].size < 200e3 ? 10 : 0,
  async run({ items, options: o }) {
    const it = items[0];
    if (it.size > 20e6) throw new Error('This picture is too big to turn into text. Make it smaller first.');
    const b64 = dec((await api()).base64(await L.bytes(it.file)));
    const type = it.file.type || { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic', tiff: 'image/tiff' }[it.kind] || 'application/octet-stream';
    const text = o?.as === 'raw' ? b64 : `data:${type};base64,${b64}`;
    return L.textResult(text, `${L.baseName(it.file)}.txt`, `${text.length.toLocaleString()} characters`, it.size > 100e3 ? 'That’s long. Pictures over 100 KB are usually better as files.' : 'Copy it, or save it as a file.');
  },
});

register({
  id: 'photo-ascii', cat: CAT, name: 'Turn a picture into letters', help: 'ASCII art: a picture made of characters',
  words: 'ascii art text art image to text characters', glyph: '@#', time: 'Instant',
  verified: 'Tested: one character per spot and one line per row, always.',
  input: IMG1,
  options: [{ id: 'cols', label: 'Width', type: 'choice', default: '100', choices: [{ value: '60', label: 'Narrow (60 letters)' }, { value: '100', label: 'Medium (100)' }, { value: '160', label: 'Wide (160)' }] }],
  fits: items => oneImg(items) ? 5 : 0,
  async run({ items, options: o }) {
    const bmp = await open(items[0]), cols = Number(o?.cols || 100), rows = Math.max(1, Math.round(cols * bmp.height / bmp.width * 0.5));
    const c = drawCanvas(bmp, cols, rows), d = c.getContext('2d').getImageData(0, 0, cols, rows);
    const art = dec((await api()).asciiArt(new Uint8Array(d.data.buffer), cols, rows));
    return L.textResult(art, `${L.baseName(items[0].file)}-ascii.txt`, 'Your picture in letters', 'Use a fixed-width font such as Courier to see it properly.');
  },
});

register({
  id: 'photo-sprite', cat: CAT, name: 'Join pictures into a sprite sheet', help: 'Many small pictures in one, with the CSS to show each',
  words: 'sprite sheet generator css sprites game tiles atlas icons', glyph: 'CSS', time: '2 sec',
  input: { ...IMG, label: 'Choose pictures' },
  fits: items => allImg(items) && items.length >= 3 && items.every(i => i.size < 300e3 && ['png', 'gif', 'svg', 'webp', 'ico'].includes(i.kind)) ? 30 : 0,
  async run({ items, progress }) {
    const bmps = [];
    for (const [n, it] of items.entries()) { progress(n / items.length, `Opening ${n + 1} of ${items.length}…`); bmps.push(await open(it)); }
    const cw = Math.max(...bmps.map(b => b.width)), ch = Math.max(...bmps.map(b => b.height)), cols = Math.ceil(Math.sqrt(bmps.length)), rows = Math.ceil(bmps.length / cols);
    if (cw * cols * ch * rows > 100e6) throw new Error('These pictures are too big for one sheet. Use smaller pictures, such as icons.');
    const c = L.canvas(cw * cols, ch * rows), g = c.getContext('2d'), css = [];
    bmps.forEach((b, i) => {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch; g.drawImage(b, x, y);
      const cls = L.baseName(items[i].file).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `pic-${i + 1}`;
      const px = v => v ? `-${v}px` : '0';
      css.push(`.sprite-${cls} { width: ${b.width}px; height: ${b.height}px; background-position: ${px(x)} ${px(y)}; }`);
    });
    const text = `.sprite { background-image: url(sprite.png); background-repeat: no-repeat; display: inline-block; }\n${css.join('\n')}`;
    const png = await save(c, 'png');
    return { headline: `${bmps.length} pictures in one sheet`, sub: `${c.width} × ${c.height} pixels. Copy the CSS below.`, preview: L.url(png), text,
      files: [{ blob: png, name: 'sprite.png' }, { blob: L.textBlob(text, 'text/css'), name: 'sprite.css' }] };
  },
});

register({
  id: 'photo-placeholder', cat: CAT, name: 'Make a placeholder picture', help: 'A plain picture of any size with its size written on it',
  words: 'placeholder image generator dummy image mockup blank size', glyph: 'W×H', time: 'Instant',
  input: { type: 'none' }, live: true,
  options: [
    { id: 'w', label: 'Width', type: 'number', unit: 'pixels', default: 800, min: 1, max: 8000 },
    { id: 'h', label: 'Height', type: 'number', unit: 'pixels', default: 600, min: 1, max: 8000 },
    { id: 'bg', label: 'Background', type: 'color', default: '#cccccc' },
    { id: 'fg', label: 'Writing', type: 'color', default: '#555555' },
    { id: 'text', label: 'Words (leave empty for the size)', type: 'text', default: '' },
  ],
  async run({ options: o }) {
    const w = Math.round(o.w), h = Math.round(o.h);
    if (!(w >= 1 && h >= 1 && w <= 8000 && h <= 8000)) throw new Error('Type a width and height between 1 and 8000 pixels.');
    const c = L.canvas(w, h), g = c.getContext('2d');
    g.fillStyle = o.bg || '#ccc'; g.fillRect(0, 0, w, h);
    const label = (o.text || '').trim() || `${w} × ${h}`;
    let size = Math.max(8, Math.min(w, h) / 5); g.font = `600 ${size}px system-ui, sans-serif`;
    const tw = g.measureText(label).width; if (tw > w * 0.85) { size *= w * 0.85 / tw; g.font = `600 ${size}px system-ui, sans-serif`; }
    g.fillStyle = o.fg || '#555'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, w / 2, h / 2);
    const blob = await save(c, 'png');
    return { preview: L.url(blob), sub: `${w} × ${h} pixels · PNG`, files: [{ blob, name: `placeholder-${w}x${h}.png` }] };
  },
});

// ══ For printing and forms ════════════════════════════════════

const PASSPORT = {
  uk: { name: 'UK passport (35 × 45 mm)', mm: [35, 45] }, eu: { name: 'EU / Schengen (35 × 45 mm)', mm: [35, 45] },
  us: { name: 'US passport or visa (2 × 2 in)', mm: [50.8, 50.8] }, india: { name: 'India passport (35 × 45 mm)', mm: [35, 45] },
  indiaus: { name: 'India visa / OCI (2 × 2 in)', mm: [50.8, 50.8] }, canada: { name: 'Canada (50 × 70 mm)', mm: [50, 70] },
  australia: { name: 'Australia (35 × 45 mm)', mm: [35, 45] },
};
const px300 = mm => Math.round(mm / 25.4 * 300);
register({
  id: 'photo-passport', cat: CAT, name: 'Make a passport or ID photo', help: 'The right size for the form, and a sheet of copies to print at 6×4',
  words: 'passport photo id photo visa photo maker 35x45 2x2 inch biometric print sheet', glyph: 'ID', time: '3 sec', isNew: true,
  input: IMG1, showOptions: true, action: 'Make the passport photo',
  options: [
    { id: 'type', label: 'Which photo', type: 'select', default: 'uk', choices: Object.entries(PASSPORT).map(([value, p]) => ({ value, label: p.name })) },
    { id: 'area', label: 'Put the box around the head and shoulders', type: 'area', boxLabel: 'Head here', source: 'image', default: { x: 0.25, y: 0.1, w: 0.5, h: 0.6 },
      aspect: v => { const p = PASSPORT[v.type] || PASSPORT.uk; return p.mm[0] / p.mm[1]; } },
  ],
  fits: items => oneImg(items) && ['jpeg', 'heic'].includes(items[0].kind) ? 20 : 0,
  async run({ items, options: o }) {
    const p = PASSPORT[o.type] || PASSPORT.uk, [mw, mh] = p.mm, W = px300(mw), H = px300(mh);
    const bmp = await open(items[0]);
    const r = boxOf(bmp, o.area || { x: 0, y: 0, w: 1, h: 1 }, mw / mh);
    if (r.w < W * 0.5) throw new Error('This photo is too small for a passport photo. Use the original photo from your phone or camera.');
    const one = cutOut(bmp, r, W, H, '#fff');
    // 6×4 inch sheet (1800 × 1200 at 300 dpi) with as many copies as fit, and thin cutting lines
    const SW = 1800, SH = 1200, fit = gap => [Math.floor((SW + gap) / (W + gap)), Math.floor((SH + gap) / (H + gap))];
    const gap = [24, 8, 0].reduce((best, g) => fit(g)[0] * fit(g)[1] > fit(best)[0] * fit(best)[1] ? g : best, 24), [cols, rows] = fit(gap);
    const sheet = L.canvas(SW, SH), g = sheet.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, SW, SH);
    const ox = (SW - cols * W - (cols - 1) * gap) / 2, oy = (SH - rows * H - (rows - 1) * gap) / 2;
    g.strokeStyle = '#bbb'; g.lineWidth = 1;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const X = ox + x * (W + gap), Y = oy + y * (H + gap); g.drawImage(one, X, Y); g.strokeRect(X - 0.5, Y - 0.5, W + 1, H + 1); }
    // preview with a guide oval where the head should be (not on the saved photo)
    const guide = L.canvas(W, H), gg = guide.getContext('2d');
    gg.drawImage(one, 0, 0); gg.strokeStyle = 'rgba(255,255,255,0.9)'; gg.setLineDash([12, 10]); gg.lineWidth = 5;
    gg.beginPath(); gg.ellipse(W / 2, H * 0.45, W * 0.3, H * 0.36, 0, 0, Math.PI * 2); gg.stroke();
    const files = [{ blob: await withDpi(await save(one, 'jpg', 0.95), 300), name: `passport-photo-${o.type}.jpg` }, { blob: await withDpi(await save(sheet, 'jpg', 0.95), 300), name: `passport-photos-6x4-${o.type}.jpg` }];
    return { headline: 'Your passport photo is ready', preview: L.url(await save(guide, 'jpg', 0.85)), files,
      sub: `The face should fit inside the dotted oval (it isn’t saved). If it doesn’t, press “Change settings” and move or resize the box. The second file has ${rows * cols} copies to print at 6×4 inches (10×15 cm).`,
      rows: [['Size', `${mw === 50.8 ? '2 × 2 in' : `${mw} × ${mh} mm`} · ${W} × ${H} pixels (300 dpi)`], ['Copies on the 6×4 sheet', String(rows * cols)]] };
  },
});

const PRINTS = { '6x4': ['6 × 4 in (10 × 15 cm)', 152.4, 101.6], '7x5': ['7 × 5 in (13 × 18 cm)', 177.8, 127], '10x8': ['10 × 8 in (20 × 25 cm)', 254, 203.2],
  a4: ['A4 (21 × 29.7 cm)', 297, 210], a5: ['A5 (14.8 × 21 cm)', 210, 148], a6: ['A6 postcard (10.5 × 14.8 cm)', 148, 105], sq: ['Square 8 × 8 in (20 cm)', 203.2, 203.2] };
register({
  id: 'photo-print', cat: CAT, name: 'Make a photo ready to print', help: 'Exactly the right shape and pixels for the print size you choose',
  words: 'print photo 300 dpi resize for printing 6x4 7x5 a4 10x8 print size crop', glyph: 'DPI', time: '3 sec',
  input: IMG, showOptions: true, action: 'Make it ready',
  options: [
    { id: 'size', label: 'Print size', type: 'select', default: '6x4', choices: Object.entries(PRINTS).map(([value, p]) => ({ value, label: p[0] })) },
    { id: 'fit', label: 'If the shape is different', type: 'choice', default: 'fill', choices: [{ value: 'fill', label: 'Fill the paper', help: 'Trims a little from the edges' }, { value: 'fit', label: 'Show the whole photo', help: 'Adds white edges' }] },
  ],
  fits: items => allImg(items) ? 25 : 0,
  async run({ items, options: o, progress }) {
    const p = PRINTS[o.size] || PRINTS['6x4'], notes = [];
    const out = await each(items, progress, 'Preparing', async it => {
      const bmp = await open(it);
      let [a, b] = [px300(p[1]), px300(p[2])];
      const [W, H] = (bmp.width >= bmp.height) === (a >= b) ? [a, b] : [b, a];
      const c = L.canvas(W, H), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
      const k = o.fit === 'fit' ? Math.min(W / bmp.width, H / bmp.height) : Math.max(W / bmp.width, H / bmp.height);
      g.drawImage(bmp, (W - bmp.width * k) / 2, (H - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
      if (k > 2) notes.push(`${it.name} is small for this size and may look soft when printed.`);
      return { blob: await withDpi(await save(c, 'jpg', 0.95), 300), name: nameFor(it, `print-${o.size}`, 'jpg'), dims: `${W} × ${H}` };
    });
    return result(out, 'Ready to print', `${p[0]} at 300 dpi: ${out[0].dims} pixels. ${notes.join(' ')}`.trim());
  },
});
