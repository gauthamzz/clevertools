// Shared helpers for every tool. Import what you need: `import * as lib from '../lib.js'` (also passed to run() as `lib`).
// Rule: nothing here sends a file anywhere. Libraries load from jsDelivr only when a tool needs them.

export const CDN = {
  pdfLib: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm',
  pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
  pdfjsWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs',
  heic2any: 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
  fflate: 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm',
};

// ── Load things once, on demand ──
const once = new Map();
export const lazy = (key, fn) => { if (!once.has(key)) once.set(key, fn().catch(e => { once.delete(key); throw e; })); return once.get(key); };

// ── Build id: cores/build.sh writes app/cores/version.json ({ v }) on every build. It is fetched once per page load
// (revalidated, never a stale copy) and added as ?v= to every core, worker and shader URL, so after an update nobody
// runs an old worker or wasm build from their browser's cache.
let buildP;
export const buildId = () => buildP ??= fetch(new URL('./cores/version.json', import.meta.url), { cache: 'no-cache' })
  .then(r => r.ok ? r.json() : {}).then(j => String(j.v || '')).catch(() => '');
export const withV = (u, v) => v ? `${u}${String(u).includes('?') ? '&' : '?'}v=${encodeURIComponent(v)}` : String(u);

// ── CleverLang cores (cores/<name>.clvr) ──
// core('text') → the typed API of that core only. It runs the WebAssembly build (app/cores/<name>.wasm,
// checked against the JS build by cores/build.sh) when there is one, else the JS build (<name>.mjs).
// Same API either way: U32 → number, U64 → BigInt, Bool → boolean, Bytes → Uint8Array.
export const coreModule = (name = 'filekit') => lazy('coremod:' + name, async () => {
  const base = new URL(`./cores/${name}`, import.meta.url).href, v = await buildId();
  const w = await import(withV('./wasmcore.js', v)).then(W => W.load(base, v)).catch(() => null);
  return w ?? import(withV(`./cores/${name}.mjs`, v));
});
export const core = (name = 'filekit') => lazy('coreapi:' + name, () => coreModule(name).then(m => m.instantiate().api));
// coreWorker('photo') → the same API, but every call runs in a pool of workers (app/coreworker.js) and returns a Promise,
// so long pixel or byte jobs never freeze the page. The pool grows to one worker per CPU core (up to 8) while calls
// overlap, so work split by file, page or tile uses every core. Arguments may themselves be Promises.
// Extra: .$file('$sha256File', file, onProgress) streams a whole File through the core inside one worker.
export const CORES = Math.max(1, Math.min(8, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4));
const workers = new Map();
export function coreWorker(name) {
  if (workers.has(name)) return workers.get(name);
  const pool = [];
  let seq = 0;
  let ver = '';
  const spawn = () => {
    const slot = { w: new Worker(new URL(withV(`./coreworker.js?core=${name}`, ver), import.meta.url), { type: 'module' }), waiting: new Map() };
    slot.w.onmessage = ({ data }) => {
      const p = slot.waiting.get(data.id);
      if (!p) return;
      if ('progress' in data) { p.onProgress?.(data.progress); return; }
      slot.waiting.delete(data.id);
      if (data.err) { const e = new Error(data.err.message); e.name = data.err.name || 'Error'; p.fail(e); } else p.ok(data.v);
    };
    slot.w.onerror = e => { e.preventDefault?.(); for (const p of slot.waiting.values()) p.fail(new Error('This tool stopped unexpectedly. Please try again.')); slot.waiting.clear(); pool.splice(pool.indexOf(slot), 1); slot.w.terminate(); };
    pool.push(slot);
    return slot;
  };
  const pick = () => {
    let best = pool[0];
    for (const s of pool) if (s.waiting.size < best.waiting.size) best = s;
    return !best || (best.waiting.size > 0 && pool.length < CORES) ? spawn() : best;
  };
  const call = async (fn, args, onProgress) => {
    args = await Promise.all(args);
    if (typeof Worker === 'undefined') { const api = await core(name); return api[fn](...args); }
    ver = await buildId();
    const slot = pick();
    return new Promise((ok, fail) => { const id = ++seq; slot.waiting.set(id, { ok, fail, onProgress }); slot.w.postMessage({ id, fn, args }); });
  };
  const proxy = new Proxy({}, { get: (_, fn) => fn === 'then' ? undefined : fn === '$file' ? (kind, file, onProgress) => call(kind, [file], onProgress) : (...args) => call(fn, args) });
  workers.set(name, proxy);
  return proxy;
}
// Run fn over items with up to `limit` at once; results keep the items' order.
export async function parallel(items, fn, limit = CORES) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const k = next++; out[k] = await fn(items[k], k); } }));
  return out;
}
export const esm = url => lazy(url, () => import(/* @vite-ignore */ url).catch(() => { throw new Error('We couldn’t load part of this tool. Check you are online, then try again.'); }));
export const script = (url, globalName) => lazy(url, () => new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = url; s.async = true;
  s.onload = () => ok(globalName ? window[globalName] : undefined);
  s.onerror = () => fail(new Error('We couldn’t load part of this tool. Check you are online, then try again.'));
  document.head.append(s);
}));
export const pdfLib = () => esm(CDN.pdfLib);
export const pdfjs = () => lazy('pdfjs', async () => { const m = await esm(CDN.pdfjs); m.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker; return m; });
export const heic2any = () => script(CDN.heic2any, 'heic2any');
export const fflate = () => esm(CDN.fflate);
// ZIP, gzip and zlib: CleverLang's (app/clever/zip.js, WebAssembly served with the site), fflate's API, fflate behind it
export const zipkit = () => lazy('zipkit', () => import('./clever/zip.js'));

// ── Words and numbers ──
export const size = n => n < 1e3 ? `${n} bytes` : n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`;
export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const baseName = f => (f?.name || 'file').replace(/\.[^.]+$/, '') || 'file';
export const ext = f => ((f?.name || '').match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
export const pct = (before, after) => Math.round((1 - after / before) * 100);
export const fail = msg => { throw new Error(msg); };

// ── Bytes ──
export const bytes = async blobOrFile => new Uint8Array(await blobOrFile.arrayBuffer());
export const readText = file => file.text();
export const blob = (data, type = 'application/octet-stream') => new Blob([data], { type });
export const textBlob = (text, type = 'text/plain') => new Blob([text], { type: `${type};charset=utf-8` });
export const toBlob = (canvas, type = 'image/jpeg', q = 0.9) => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('We couldn’t make the picture. It may be too big.')), type, q));
export const dataUrl = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
export const url = b => URL.createObjectURL(b);

// ── Images ──
export const IMAGE_KINDS = new Set(['jpeg', 'png', 'webp', 'gif', 'heic', 'bmp', 'avif', 'svg', 'ico', 'tiff']);
// Decode any picture (including iPhone HEIC) into an ImageBitmap. Accepts an analyzed item or a File/Blob.
// iPhone HEIC: libheif (WebAssembly) in a worker (app/heicworker.js), many times faster than heic2any and off the page's thread.
let heicWorker, heicSeq = 0;
const heicWaiting = new Map();
async function heicRaw(file) {
  const v = await buildId(); // before the check, so two photos at once still start one worker
  if (!heicWorker) {
    heicWorker = new Worker(new URL(withV('./heicworker.js', v), import.meta.url), { type: 'module' });
    heicWorker.onmessage = ({ data }) => { const p = heicWaiting.get(data.id); heicWaiting.delete(data.id); data.err ? p?.no(new Error(data.err)) : p?.ok(data); };
    heicWorker.onerror = () => { for (const p of heicWaiting.values()) p.no(new Error('heic worker')); heicWaiting.clear(); heicWorker = null; };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return new Promise((ok, no) => { const id = ++heicSeq; heicWaiting.set(id, { ok, no }); heicWorker.postMessage({ id, bytes }, [bytes.buffer]); });
}
async function heicDecode(file) {
  const { w, h, px } = await heicRaw(file);
  return createImageBitmap(new ImageData(px, w, h));
}
const isHeic = (kind, file) => kind === 'heic' || /\.hei[cf]$/i.test(file?.name || '');
export async function decode(itemOrFile) {
  const file = itemOrFile.file || itemOrFile;
  const kind = itemOrFile.kind;
  try { return await createImageBitmap(file); } catch { /* fall through */ }
  if (kind === 'heic' || /\.hei[cf]$/i.test(file.name || '')) {
    try { return await heicDecode(file); } catch { /* fall back to heic2any */ }
    const conv = await heic2any();
    const out = await conv({ blob: file, toType: 'image/png' });
    return createImageBitmap(Array.isArray(out) ? out[0] : out);
  }
  if (kind === 'svg' || file.type === 'image/svg+xml') {
    const img = new Image(); img.src = url(file); await img.decode();
    const c = canvas(img.naturalWidth || 1024, img.naturalHeight || 1024); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return createImageBitmap(c);
  }
  const img = new Image(); img.src = url(file);
  try { await img.decode(); return createImageBitmap(img); } catch { throw new Error('We couldn’t open this picture. It may be damaged, or a kind your browser can’t read.'); }
}
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
// Draw a bitmap onto a new canvas, optionally scaled so its long edge is at most maxEdge. White fill for formats without transparency.
export function draw(bmp, { maxEdge = 0, scale = 0, fill = null } = {}) {
  const k = scale || (maxEdge ? Math.min(1, maxEdge / Math.max(bmp.width, bmp.height)) : 1);
  const c = canvas(bmp.width * k, bmp.height * k);
  const g = c.getContext('2d');
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
export const toJpeg = (bmp, maxEdge = 0, q = 0.9) => toBlob(draw(bmp, { maxEdge, fill: '#fff' }), 'image/jpeg', q);
export const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };

// ── Pictures off the page's thread (app/imageworker.js) ──
// Decoding, getImageData, putImageData and encoding a 24 MP photo each take 100–400 ms; done here they never freeze the page.
// Same browser decoder and encoder as a page canvas, so the pixels and files are byte-for-byte the same.
let imgPool = null, imgSeq = 0;
function imageWorker() {
  if (imgPool) return imgPool;
  const pool = [], n = Math.min(3, CORES);
  let ver = '';
  const spawn = () => {
    const s = { w: new Worker(new URL(withV('./imageworker.js', ver), import.meta.url), { type: 'module' }), waiting: new Map() };
    s.w.onmessage = ({ data }) => { const p = s.waiting.get(data.id); s.waiting.delete(data.id); data.err ? p?.no(new Error(data.err)) : p?.ok(data); };
    s.w.onerror = e => { e.preventDefault?.(); for (const p of s.waiting.values()) p.no(new Error('image worker')); s.waiting.clear(); pool.splice(pool.indexOf(s), 1); };
    pool.push(s); return s;
  };
  imgPool = async (msg, transfer = []) => {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas');
    ver = await buildId();
    let s = pool[0]; for (const x of pool) if (x.waiting.size < s.waiting.size) s = x;
    if (!s || (s.waiting.size > 0 && pool.length < n)) s = spawn();
    return new Promise((ok, no) => { const id = ++imgSeq; s.waiting.set(id, { ok, no }); s.w.postMessage({ id, ...msg }, transfer); });
  };
  return imgPool;
}
// imagePixels(fileOrBlobOrBitmap, { maxPixels, maxEdge }) → { w, h, px: Uint8Array RGBA, scaled }.
// Files the worker can't open (HEIC, SVG, TIFF…) are opened with decode() here first, then the bitmap goes to the worker.
export async function imagePixels(src, { maxPixels = 0, maxEdge = 0, open = decode } = {}) {
  const file = src?.file || src;
  if (!(file instanceof ImageBitmap)) {
    try { return await imageWorker()({ op: 'pixels', src: file, maxPixels, maxEdge }); } catch { /* not a kind the worker can open */ }
    if (isHeic(src?.kind, file)) try { // iPhone photos: libheif's pixels go straight to the picture worker, never through the page
      const { w, h, px } = await heicRaw(file);
      const id = new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, w * h * 4), w, h);
      return await imageWorker()({ op: 'pixels', src: id, maxPixels, maxEdge }, [px.buffer]);
    } catch { /* fall back to decode() below */ }
  }
  const bmp = file instanceof ImageBitmap ? file : await open(src);
  try { return await imageWorker()({ op: 'pixels', src: bmp, maxPixels, maxEdge }, [bmp]); }
  catch { // no OffscreenCanvas: on the page, as before
    const k = Math.min(1, maxPixels ? Math.sqrt(maxPixels / (bmp.width * bmp.height)) : 1, maxEdge ? maxEdge / Math.max(bmp.width, bmp.height) : 1);
    const c = canvas(bmp.width * k, bmp.height * k), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
    return { w: c.width, h: c.height, px: new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer), scaled: k < 1 };
  }
}
// encodeImage(source, { type, quality, background }) → Blob. The hook for every picture a tool saves.
//   source: { px: Uint8Array RGBA, w, h } | ImageBitmap | HTMLCanvasElement | OffscreenCanvas
//   type: 'image/jpeg' (default) | 'image/png' | 'image/webp' | 'image/avif'; quality 0–1 (default 0.9)
//   background: colour drawn under see-through parts (default white for JPEG, none for others)
// By default the browser's own encoder runs in a worker. To use another encoder for a type, set
// imageEncoders['image/jpeg'] = async ({ px, w, h }, { quality, background }) => Blob  (return null to fall back).
// Don't change px in place: it may be the caller's.
export const imageEncoders = {};
export async function encodeImage(source, { type = 'image/jpeg', quality = 0.9, background } = {}) {
  let { px, w, h } = source;
  if (!px) {
    const s = source; w = s.width; h = s.height;
    if (typeof ImageBitmap !== 'undefined' && s instanceof ImageBitmap) ({ px } = await imagePixels(s));
    else px = new Uint8Array(s.getContext('2d').getImageData(0, 0, w, h).data.buffer);
  }
  const custom = imageEncoders[type];
  if (custom) { const b = await custom({ px, w, h }, { quality, background }); if (b) return b; }
  try {
    const copy = px.slice(); // the worker takes its own copy, so the caller's pixels stay usable
    return (await imageWorker()({ op: 'encode', px: copy, w, h, type, quality, background }, [copy.buffer])).blob;
  } catch {
    let c = canvas(w, h);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, w * h * 4), w, h), 0, 0);
    const bg = background ?? (type === 'image/jpeg' ? '#fff' : null);
    if (bg) { const b = canvas(w, h), g = b.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.drawImage(c, 0, 0); c = b; }
    return toBlob(c, type, quality);
  }
}
// imageBitmap(fileOrItem, { maxEdge, maxPixels, open }) → ImageBitmap, decoded (and shrunk) in the worker. For drawing many photos small.
export async function imageBitmap(src, { maxEdge = 0, maxPixels = 0, open = decode } = {}) {
  const file = src?.file || src;
  try { return (await imageWorker()({ op: 'bitmap', src: file, maxEdge, maxPixels })).bmp; } catch { /* a kind the worker can't open */ }
  const bmp = await open(src);
  if (!maxEdge && !maxPixels) return bmp;
  try { return (await imageWorker()({ op: 'bitmap', src: bmp, maxEdge, maxPixels }, [bmp])).bmp; } catch { return bmp; }
}
// cutImage(bitmap, { sx, sy, sw, sh, w, h, fill, type, quality }) → Blob: that part of the picture, drawn at w × h and saved
// (JPEG on white), in the picture worker. The bitmap is handed over (no copy); the page can't use it afterwards.
export const cutImage = async (bmp, o) => (await imageWorker()({ op: 'cut', src: bmp, ...o }, typeof ImageBitmap !== 'undefined' && bmp instanceof ImageBitmap ? [bmp] : [])).blob;
// A small picture of a big one, made in the worker: imageThumb(blob, 900) → PNG Blob.
export const imageThumb = (src, maxEdge = 900, type = 'image/png', quality = 0.85) =>
  imageWorker()({ op: 'thumb', src, maxEdge, type, quality }).then(r => r.blob)
    .catch(async () => toBlob(draw(await createImageBitmap(src), { maxEdge }), type));

// ── PDFs ──
export const loadPdf = async file => (await pdfLib()).PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false });
export const openPdf = async file => (await pdfjs()).getDocument({ data: await bytes(file) }).promise; // pdf.js, for drawing and text
// The next task (not a microtask), so the page can draw a frame and answer a tap in between. A MessageChannel rather
// than setTimeout: background tabs don't slow it to one step a second.
let nextCh = null; const nextQ = [];
export const nextTask = () => new Promise(r => {
  if (typeof MessageChannel === 'undefined') return setTimeout(r, 0);
  if (!nextCh) { nextCh = new MessageChannel(); nextCh.port1.onmessage = () => nextQ.shift()?.(); }
  nextQ.push(r); nextCh.port2.postMessage(0);
});
// Draw a pdf.js page. pdf.js works in ~15 ms slices but chains them as microtasks, one long task (100–400 ms for a
// busy page); onContinue starts each slice in a new task, so the page stays smooth. Same drawing steps: same pixels.
// 'print' doesn't wait for screen frames, so it works in background tabs.
export function paintPage(page, g, viewport) {
  const task = page.render({ canvasContext: g, viewport, intent: 'print' });
  task.onContinue = go => { nextTask().then(go); };
  return task.promise;
}
export async function pageCanvas(doc, n, scale) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale });
  const c = canvas(vp.width, vp.height);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await paintPage(page, g, vp);
  return c;
}
export async function renderPage(doc, n, width) {
  const page = await doc.getPage(n);
  const c = await pageCanvas(doc, n, width / page.getViewport({ scale: 1 }).width);
  return url(await toBlob(c, 'image/jpeg', 0.8));
}
// Many pages at once. pdf.js reads a document in one worker, so a long PDF is opened `lanes` times
// (one pdf.js worker each) and the pages are shared out: the reading and font/picture work of several
// pages runs on several cores while this thread paints. Same pdf.js, same pixels as pageCanvas.
//   renderPages(fileOrBlobOrBytes, pages, { scale | width, type, quality, onPage(i, blob), lanes }) → Blob[] in page order
//   pages: page numbers counted from 1 (default: all). type: 'image/jpeg' (default), 'image/png', 'image/webp'.
export async function renderPages(src, pages, { scale = 0, width = 0, type = 'image/jpeg', quality = 0.85, onPage, lanes = 0 } = {}) {
  const data = src instanceof Uint8Array ? src : await bytes(src);
  const lib = await pdfjs();
  const first = await lib.getDocument({ data: data.slice() }).promise;
  pages ??= Array.from({ length: first.numPages }, (_, i) => i + 1);
  const n = Math.max(1, Math.min(lanes || Math.max(1, Math.floor(CORES / 2)), 4, Math.ceil(pages.length / 2)));
  const docs = [first, ...await Promise.all(Array.from({ length: n - 1 }, () => lib.getDocument({ data: data.slice() }).promise))];
  let done = 0, next = 0;
  const out = new Array(pages.length);
  try {
    await Promise.all(docs.map(async doc => {
      while (next < pages.length) {
        const k = next++, p = pages[k];
        const s = scale || width / (await doc.getPage(p)).getViewport({ scale: 1 }).width;
        const c = await pageCanvas(doc, p, s);
        out[k] = await toBlob(c, type, quality);
        c.width = c.height = 1;
        onPage?.(++done, out[k], p);
      }
    }));
  } finally { for (const d of docs) d.destroy?.(); }
  return out;
}
// Page thumbnails for result views: pageThumbs(pdfFileOrBlob, { width = 240, pages }) → object URLs (JPEG), in page order.
export const pageThumbs = async (pdf, { width = 240, pages, quality = 0.8 } = {}) =>
  (await renderPages(pdf, pages, { width, quality })).map(url);
export const savePdf = async doc => new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' });
// "1-3, 5" → [1,2,3,5]
export function parsePages(text, count) {
  const out = new Set();
  const bad = () => fail(`This PDF has ${count} pages. Type page numbers from 1 to ${count}, like “1-3, 5”.`);
  const parts = String(text || '').replace(/\bto\b/gi, '-').replace(/\s*-\s*/g, '-').split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) bad();
  for (const part of parts) {
    const m = part.match(/^(\d+)(?:-(\d+|end|last))?$/i);
    if (!m) bad();
    const a = +m[1], b = m[2] ? (/\d/.test(m[2]) ? +m[2] : count) : a;
    if (a < 1 || b > count || a > b) bad();
    for (let i = a; i <= b; i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

// ── Results (see Result in registry.js) ──
export async function pdfResult(b, name, headline = 'Your PDF is ready', sub, compare) {
  let preview = null, pages;
  try { const doc = await openPdf(b); pages = doc.numPages; preview = await renderPage(doc, 1, 420); } catch {}
  return { headline, sub: sub ?? (pages ? `${plural(pages, 'page')} · ${size(b.size)}` : size(b.size)), files: [{ blob: b, name }], preview, compare };
}
export async function imageResult(files, headline = 'Done', sub, compare) {
  let preview = null;
  try { preview = url(await imageThumb(files[0].blob, 900)); } catch {}
  if (compare && !sub) { const p = pct(compare.before, compare.after); sub = p > 2 ? `It’s ${p}% smaller.` : p < -2 ? `It’s ${-p}% bigger.` : 'About the same size.'; }
  return { headline, sub, files, preview, compare };
}
export const textResult = (text, name = 'text.txt', headline = 'Done', sub = 'Copy it, or save it as a file.') =>
  ({ headline, sub, text, files: [{ blob: textBlob(text), name }] });

// ── Zip several outputs into one file (used when there are many) ──
export async function zip(files, name = 'files.zip') {
  const Z = await zipkit();
  const entries = {};
  for (const f of files) { let n = f.name, i = 2; while (entries[n]) n = f.name.replace(/(\.[^.]+)?$/, `-${i++}$1`); entries[n] = [await bytes(f.blob), { level: 0 }]; }
  return { blob: new Blob(await Z.zip(entries), { type: 'application/zip' }), name };
}

// ── Saving and sending ──
export async function saveAll(files) {
  // Let the press show first: starting a download holds the page's thread for ~50–90 ms, which made the Save press feel stuck
  await new Promise(r => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 100); }); // (the timeout: a hidden tab has no frames)
  for (const [n, f] of files.entries()) {
    const a = document.createElement('a');
    a.href = url(f.blob); a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    if (n < files.length - 1) await new Promise(r => setTimeout(r, 400));
  }
}
const asFiles = files => files.map(f => new File([f.blob], f.name, { type: f.blob.type }));
export function canSend(files) { try { return !!navigator.canShare?.({ files: asFiles(files) }); } catch { return false; } }
export const sendAll = files => navigator.share({ files: asFiles(files) });
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { // no clipboard permission (or an old browser): copy the old way
    const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true }); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    const had = document.activeElement; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); had?.focus?.({ preventScroll: true });
    if (!ok) throw new Error('We couldn’t copy it. Select the words and press Ctrl+C.');
  }
}

// ── Randomness that is safe for passwords ──
export function randomInt(max) { // 0 ≤ n < max, no modulo bias
  const lim = Math.floor(0x1_0000_0000 / max) * max, a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= lim);
  return a[0] % max;
}
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
