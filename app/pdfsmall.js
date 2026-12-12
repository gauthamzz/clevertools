// The work behind "Make a PDF smaller" (pdf-small in app/jobs/pdf.js).
// Rule: never turn words or drawings into a picture. Only the photos and scans inside the PDF are re-saved,
// each one at the lowest JPEG quality that still measures as the same picture (SSIM ≥ 0.985, see app/quality.js),
// and only shrunk in pixels when it holds far more detail than any screen or printer shows (over ~200 dots per inch).
// Then everything else is tidied without loss: identical objects stored once, unused fonts and leftovers removed,
// hidden metadata dropped, streams packed tighter, and objects packed into object streams.
// Finally the pages are drawn before and after and compared, and the words are checked to be the same.
import * as L from './lib.js';
import * as Q from './quality.js';

export const LEVELS = {
  same: { dpi: 200, target: Q.TARGET, ok: m => Q.looksSame(m) },
  smaller: { dpi: 150, target: 0.95, ok: m => Q.looksSame(m, 0.95) },
};
const MIN_SAVING = 0.9; // a re-saved picture must be at least 10% smaller to be worth the change

// ── Reading page content (a minimal content-stream lexer: numbers, names, operators; skips strings, arrays, dicts, inline images) ──
const WS = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256); for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;
const TEXT_OPS = new Set(['Tj', 'TJ', "'", '"']);
function* ops(b) {
  let i = 0, args = [];
  const n = b.length;
  while (i < n) {
    const c = b[i];
    if (WS[c]) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; } // % comment
    if (c === 40) { let d = 1; i++; while (i < n && d) { if (b[i] === 92) i += 2; else { if (b[i] === 40) d++; else if (b[i] === 41) d--; i++; } } args.push(null); continue; }
    if (c === 60 && b[i + 1] === 60) { i += 2; args.push(null); continue; } // << (dict operands: ignored)
    if (c === 62 && b[i + 1] === 62) { i += 2; continue; }
    if (c === 60) { while (i < n && b[i] !== 62) i++; i++; args.push(null); continue; } // <hex>
    if (c === 91 || c === 93 || c === 123 || c === 125) { i++; if (c === 91) args.push(null); continue; }
    if (c === 47) { let j = i + 1; while (j < n && !WS[b[j]] && !DELIM[b[j]]) j++; args.push({ name: String.fromCharCode(...b.subarray(i + 1, j)).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) }); i = j; continue; }
    let j = i; while (j < n && !WS[b[j]] && !DELIM[b[j]]) j++;
    if (j === i) { i++; continue; }
    const tok = String.fromCharCode(...b.subarray(i, j)); i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) { args.push(+tok); continue; }
    if (tok === 'true' || tok === 'false' || tok === 'null') { args.push(null); continue; }
    if (tok === 'BI') { // inline image: skip to EI
      let k = i; while (k + 2 < n && !(b[k] === 73 && b[k + 1] === 68 && WS[b[k + 2]] && WS[b[k - 1]])) k++; // ID
      k += 3; while (k + 2 < n && !(WS[b[k - 1]] && b[k] === 69 && b[k + 1] === 73 && (k + 2 >= n || WS[b[k + 2]]))) k++; // EI
      i = k + 2; args = []; yield { op: 'BI', args: [] }; continue;
    }
    yield { op: tok, args }; args = [];
  }
}
const mul = (m, t) => [m[0] * t[0] + m[1] * t[2], m[0] * t[1] + m[1] * t[3], m[2] * t[0] + m[3] * t[2], m[2] * t[1] + m[3] * t[3], m[4] * t[0] + m[5] * t[2] + t[4], m[4] * t[1] + m[5] * t[3] + t[5]];

// ── Small pdf-lib helpers ──
function kit(P) {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, PDFStream } = P;
  const N = s => PDFName.of(s);
  const ctx = { P, N, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, PDFStream };
  ctx.num = (v) => v instanceof PDFNumber ? v.asNumber() : undefined;
  ctx.nameOf = v => v instanceof PDFName ? v.decodeText() : undefined;
  return ctx;
}
async function streamBytes(K, s) {
  const f = s.dict.get(K.N('Filter'));
  if (!f) return s.contents;
  const filters = f instanceof K.PDFArray ? f.asArray() : [f];
  if (filters.length === 1 && filters[0] === K.N('FlateDecode')) {
    try { return await (await L.zipkit()).unzlibSync(s.contents); } catch { /* fall back to pdf-lib's lenient reader */ }
  }
  return K.P.decodePDFRawStream(s).decode();
}
// Undo PNG row predictors (DecodeParms /Predictor ≥ 10), for 8-bit samples.
function unpredict(raw, colors, columns, height) {
  const row = colors * columns, out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (row + 1)], src = y * (row + 1) + 1, dst = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= colors ? out[dst + x - colors] : 0, b = y ? out[dst - row + x] : 0, c = x >= colors && y ? out[dst - row + x - colors] : 0;
      let v = raw[src + x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + x] = v & 255;
    }
  }
  return out;
}

// ── Walk every page's drawing instructions: where each picture is drawn, how big, which fonts are used, is there text ──
async function survey(K, doc) {
  const { context } = doc;
  const uses = new Map();       // image ref → largest drawn size in points { w, h }
  const fontsUsed = new Map();  // resources dict → Set of font names used
  const xobjUsed = new Map();   // resources dict → Set of XObject names used
  const parsed = new Set();     // resources dicts we fully understood (safe to prune)
  const owners = new Set();     // page and form objects whose /Resources we read
  const pages = [];
  const broken = new Set();     // resources dicts whose drawing we couldn't fully read (never pruned)
  async function run(bytesList, res, ctm, page, depth) {
    if (res) { owners.add(res); parsed.add(res); }
    const fonts = res ? (fontsUsed.get(res) || fontsUsed.set(res, new Set()).get(res)) : null;
    const xos = res ? (xobjUsed.get(res) || xobjUsed.set(res, new Set()).get(res)) : null;
    const xdict = res && context.lookupMaybe(res.get(K.N('XObject')), K.PDFDict);
    let m = ctm; const stack = [];
    for (const b of bytesList) for (const { op, args } of ops(b)) {
      if (op === 'q') stack.push(m);
      else if (op === 'Q') m = stack.pop() || ctm;
      else if (op === 'cm' && args.length >= 6 && args.slice(-6).every(x => typeof x === 'number')) m = mul(args.slice(-6), m);
      else if (TEXT_OPS.has(op)) page.text = true;
      else if (op === 'BI') page.inline = true;
      else if (op === 'Tf' && args[0]?.name) fonts?.add(args[0].name);
      else if (op === 'Do' && args[0]?.name) {
        xos?.add(args[0].name);
        const ref = xdict?.get(K.N(args[0].name));
        const xo = context.lookup(ref);
        if (!(xo instanceof K.PDFRawStream)) continue;
        const sub = xo.dict.get(K.N('Subtype'));
        if (sub === K.N('Image') && ref instanceof K.PDFRef) {
          const w = Math.hypot(m[0], m[1]), h = Math.hypot(m[2], m[3]);
          const u = uses.get(ref); uses.set(ref, { w: Math.max(w, u?.w || 0), h: Math.max(h, u?.h || 0) });
          page.images.push({ ref, area: Math.abs(m[0] * m[3] - m[1] * m[2]) });
        } else if (sub === K.N('Form') && depth < 12) {
          const fm = xo.dict.lookup(K.N('Matrix'));
          const fmat = fm instanceof K.PDFArray && fm.size() === 6 ? fm.asArray().map(K.num) : [1, 0, 0, 1, 0, 0];
          const fres = context.lookupMaybe(xo.dict.get(K.N('Resources')), K.PDFDict) || res;
          if (fres) owners.add(xo);
          try { await run([await streamBytes(K, xo)], fres, mul(fmat, m), page, depth + 1); } catch { page.unsure = true; if (fres) broken.add(fres); }
        }
      }
    }
  }
  for (const [i, pg] of doc.getPages().entries()) {
    const page = { i, text: false, images: [], area: 0, unsure: false };
    const box = pg.getCropBox(); page.area = Math.abs(box.width * box.height);
    const res = pg.node.Resources();
    const c = pg.node.Contents();
    const list = !c ? [] : c instanceof K.PDFArray ? c.asArray().map(x => context.lookup(x)) : [context.lookup(c)];
    try {
      const bytes = [];
      for (const s of list) if (s instanceof K.PDFRawStream) bytes.push(await streamBytes(K, s), new Uint8Array([10]));
      await run(bytes, res, [1, 0, 0, 1, 0, 0], page, 0);
    } catch { page.unsure = true; if (res) broken.add(res); }
    pages.push(page);
  }
  for (const r of broken) parsed.delete(r);
  return { uses, fontsUsed, xobjUsed, parsed, owners, pages };
}

// ── Every object reachable from the document's root ──
function walk(K, obj, visit) {
  if (obj instanceof K.PDFRef) { visit(obj); return; }
  if (obj instanceof K.PDFDict) { for (const [, v] of obj.entries()) walk(K, v, visit); return; }
  if (obj instanceof K.PDFArray) { for (const v of obj.asArray()) walk(K, v, visit); return; }
  if (obj instanceof K.PDFStream) walk(K, obj.dict, visit);
}
function reachable(K, context) {
  const seen = new Set(), todo = [];
  const visit = r => { const k = r.toString(); if (!seen.has(k)) { seen.add(k); todo.push(r); } };
  const t = context.trailerInfo;
  for (const v of [t.Root, t.Info, t.Encrypt]) if (v) walk(K, v, visit);
  while (todo.length) { const o = context.lookup(todo.pop()); if (o) walk(K, o, visit); }
  return seen;
}
// Replace references everywhere: map from 'n g R' string → PDFRef
function rewriteRefs(K, context, map) {
  const fix = obj => {
    if (obj instanceof K.PDFDict) { for (const [k, v] of obj.entries()) { if (v instanceof K.PDFRef && map.has(v.toString())) obj.set(k, map.get(v.toString())); else fix(v); } }
    else if (obj instanceof K.PDFArray) { const a = obj.asArray(); for (let i = 0; i < a.length; i++) { const v = a[i]; if (v instanceof K.PDFRef && map.has(v.toString())) obj.set(i, map.get(v.toString())); else fix(v); } }
    else if (obj instanceof K.PDFStream) fix(obj.dict);
  };
  for (const [, o] of context.enumerateIndirectObjects()) fix(o);
  const t = context.trailerInfo;
  for (const k of ['Root', 'Info']) if (t[k] instanceof K.PDFRef && map.has(t[k].toString())) t[k] = map.get(t[k].toString());
}
async function sha(bytes) { return L.hex(await crypto.subtle.digest('SHA-256', bytes)); }
const dictKey = (K, d) => d.entries().filter(([k]) => k !== K.N('Length')).map(([k, v]) => `${k}${v}`).sort().join('');

// Identical objects stored once (images, fonts, font programs, graphics states). Repeats until nothing changes.
async function dedupe(K, context) {
  let total = 0;
  const TYPES = new Set(['Font', 'FontDescriptor', 'ExtGState', 'Encoding']);
  for (let pass = 0; pass < 4; pass++) {
    const first = new Map(), map = new Map();
    for (const [ref, o] of context.enumerateIndirectObjects()) {
      let key;
      if (o instanceof K.PDFRawStream) {
        const type = K.nameOf(o.dict.get(K.N('Type')));
        if (type === 'XRef' || type === 'ObjStm' || type === 'Metadata') continue;
        key = 's' + dictKey(K, o.dict) + (await sha(o.contents));
      } else if (o instanceof K.PDFDict && TYPES.has(K.nameOf(o.get(K.N('Type'))))) key = 'd' + dictKey(K, o);
      else continue;
      if (first.has(key)) map.set(ref.toString(), first.get(key)); else first.set(key, ref);
    }
    if (!map.size) break;
    rewriteRefs(K, context, map);
    for (const r of map.keys()) { const [n, g] = r.split(' '); context.delete(K.PDFRef.of(+n, +g)); }
    total += map.size;
  }
  return total;
}

// ── One picture inside the PDF ──
function colourKind(K, context, cs) {
  const v = context.lookup(cs);
  if (v === K.N('DeviceRGB') || v === K.N('CalRGB')) return 3;
  if (v === K.N('DeviceGray') || v === K.N('CalGray')) return 1;
  if (v instanceof K.PDFArray && v.size() >= 1) {
    const kind = K.nameOf(context.lookup(v.get(0)));
    if (kind === 'CalRGB') return 3;
    if (kind === 'CalGray') return 1;
    if (kind === 'ICCBased') { const s = context.lookup(v.get(1)); const n = s && K.num(s.dict?.lookup(K.N('N'))); return n === 3 ? 3 : n === 1 ? 1 : 0; }
  }
  return 0; // CMYK, indexed, spot colours, Lab: left exactly as they are
}
async function readImage(K, context, s) {
  const d = s.dict, get = k => context.lookup(d.get(K.N(k)));
  const W = K.num(get('Width')), H = K.num(get('Height')), bpc = K.num(get('BitsPerComponent'));
  if (!W || !H || bpc !== 8 || get('ImageMask') || get('Decode') || get('Mask') instanceof K.PDFArray) return null;
  const comps = colourKind(K, context, d.get(K.N('ColorSpace')));
  if (!comps) return null;
  const f = get('Filter'), filters = f instanceof K.PDFArray ? f.asArray().map(x => context.lookup(x)) : f ? [f] : [];
  const kind = filters.length === 1 ? K.nameOf(filters[0]) : filters.length === 0 ? 'none' : 'other';
  let img;
  if (kind === 'DCTDecode') {
    const bmp = await createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' }).catch(() => null);
    if (!bmp || bmp.width !== W || bmp.height !== H) { bmp?.close?.(); return null; }
    img = Q.pixels(bmp); bmp.close?.();
  } else if (kind === 'FlateDecode' || kind === 'none') {
    let raw = await streamBytes(K, s);
    const parms = context.lookup(d.get(K.N('DecodeParms')));
    const pred = parms instanceof K.PDFDict ? K.num(parms.lookup(K.N('Predictor'))) || 1 : 1;
    if (pred >= 10) {
      const colors = K.num(parms.lookup(K.N('Colors'))) || 1, cols = K.num(parms.lookup(K.N('Columns'))) || 1;
      if (colors !== comps || cols !== W) return null;
      raw = unpredict(raw, comps, W, H);
    } else if (pred !== 1) return null;
    if (raw.length < W * H * comps) return null;
    img = new ImageData(W, H); const o = img.data;
    for (let p = 0, q = 0; p < W * H; p++, q += comps) { const r = raw[q]; o[p * 4] = r; o[p * 4 + 1] = comps === 3 ? raw[q + 1] : r; o[p * 4 + 2] = comps === 3 ? raw[q + 2] : r; o[p * 4 + 3] = 255; }
  } else return null;
  return { img, W, H, comps, kind };
}
// Shrink a picture the way pdf.js draws a big one on a page: halve it while it's over twice the size, then one smooth step.
function likePdfjs(img, vw, vh) {
  let c = Q.toCanvas(img);
  while (c.width >= 2 * vw && c.height >= 2 * vh) {
    const d = Q.canvas(Math.ceil(c.width / 2), Math.ceil(c.height / 2)), g = d.getContext('2d');
    g.imageSmoothingQuality = 'low'; g.drawImage(c, 0, 0, d.width, d.height); c = d;
  }
  return Q.pixels(c, vw, vh);
}
function resample(img, w, h) {
  const c = Q.toCanvas(img);
  return Q.pixels(c, w, h);
}

// Re-save one picture: the smallest JPEG that still measures as the same picture (at its new size, if it was shrunk).
// The search runs in a worker from the pool (quality.js job('find')): predicted on a sample, confirmed once on the whole picture.
async function shrinkImage(K, context, ref, s, use, level) {
  const info = await readImage(K, context, s);
  if (!info) return null;
  const { img, W, H, comps } = info;
  // Effective resolution where it is drawn largest (points are 1/72 inch).
  let w = W, h = H, dpi = 0;
  if (use && use.w > 0 && use.h > 0) {
    dpi = Math.min(W / (use.w / 72), H / (use.h / 72));
    if (dpi > level.dpi * 1.15) { const k = level.dpi / dpi; w = Math.max(1, Math.round(W * k)); h = Math.max(1, Math.round(H * k)); }
  }
  let ref0 = w === W && h === H ? img : resample(img, w, h);
  // Fewer pixels must not show where the page is checked (drawn at 144 DPI): test that first, so the page check never fails on it.
  if (ref0 !== img) {
    const vw = Math.max(8, Math.round(use.w * 2)), vh = Math.max(8, Math.round(use.h * 2));
    const m = await Q.measure(likePdfjs(img, vw, vh), likePdfjs(ref0, vw, vh), { colour: comps === 3 });
    // A margin, because pdf.js shrinks pictures a little differently from the canvas used here.
    if (!Q.looksSame(m, level.target + 0.005)) { ref0 = img; w = W; h = H; }
  }
  // Lossless choice for pictures that were stored uncompressed or loosely packed (screenshots, drawings).
  let lossless = null;
  if (info.kind !== 'DCTDecode' && w === W && h === H) {
    const raw = new Uint8Array(W * H * comps), dd = img.data;
    for (let p = 0, o = 0; p < W * H; p++) { raw[o++] = dd[p * 4]; if (comps === 3) { raw[o++] = dd[p * 4 + 1]; raw[o++] = dd[p * 4 + 2]; } }
    lossless = await (await L.zipkit()).zlibSync(raw, { level: 9 });
  }
  const opts = comps === 1 ? { color_space: 1 } : {};
  const found = await Q.job('find', { ref: ref0, fmt: 'jpg', opts, target: level.target, lo: 40, hi: 95 }, [ref0.data.buffer]);
  if (!found?.blob) return lossless ? { lossless, bytes: null, w, h, W, H, comps, dpi: Math.round(dpi), before: s.contents.length } : null;
  return { bytes: await L.bytes(found.blob), lossless, w, h, W, H, comps, dpi: Math.round(dpi), q: found.q, m: found.m, before: s.contents.length };
}
function replaceImage(K, context, ref, s, r, useLossless) {
  const d = s.dict, keep = ['ColorSpace', 'SMask', 'Mask', 'Intent', 'Interpolate', 'OC', 'StructParent', 'Name'];
  const dict = { Type: 'XObject', Subtype: 'Image', Width: useLossless ? r.W : r.w, Height: useLossless ? r.H : r.h, BitsPerComponent: 8, Filter: useLossless ? 'FlateDecode' : 'DCTDecode' };
  for (const k of keep) { const v = d.get(K.N(k)); if (v) dict[k] = v; }
  context.assign(ref, context.stream(useLossless ? r.lossless : r.bytes, dict));
}

// ── Main ──
/**
 * Make a PDF smaller. doc: a pdf-lib PDFDocument (loaded without changing its metadata). file: the original File.
 * Returns { blob, saved, changedPages, images: [...], dupes, fontsRemoved, measured: { ssim, page, text } }.
 */
export async function shrinkPdf(doc, file, { level: levelName = 'same', keepSize = false, pictures = true, progress = () => {} } = {}) {
  const P = await L.pdfLib(), K = kit(P), { context } = doc;
  const level = { ...(LEVELS[levelName] || LEVELS.same) };
  if (keepSize) level.dpi = Infinity;
  progress(0.03, 'Reading every page…');
  // Identical objects stored once (first, so a picture used twice is only checked once).
  let dupes = await dedupe(K, context);
  const sv = await survey(K, doc);

  // 1. Pictures: re-saved only when the result measures as the same picture, and is clearly smaller.
  const smasks = new Set();
  for (const [, o] of context.enumerateIndirectObjects()) if (o instanceof K.PDFRawStream) { const sm = o.dict.get(K.N('SMask')); if (sm instanceof K.PDFRef) smasks.add(sm.toString()); }
  const imgs = [];
  for (const [ref, o] of context.enumerateIndirectObjects())
    if (pictures && o instanceof K.PDFRawStream && o.dict.get(K.N('Subtype')) === K.N('Image') && !smasks.has(ref.toString()) && o.contents.length > 12_000) imgs.push([ref, o]);
  imgs.sort((a, b) => b[1].contents.length - a[1].contents.length);
  const images = [], changedRefs = new Set();
  let done = 0;
  // Several pictures at once, one per worker.
  await L.parallel(imgs, async ([ref, s]) => {
    let r = null;
    try { r = await shrinkImage(K, context, ref, s, sv.uses.get(ref), level); } catch (e) { console.warn('pdf-small: picture skipped', e); }
    progress(0.06 + 0.66 * ++done / imgs.length, imgs.length > 1 ? `Checked ${done} of ${imgs.length} pictures…` : 'Checking the picture in it…');
    if (!r) { images.push({ ref: ref.toString(), kept: true, before: s.contents.length }); return; }
    const useLossless = !!r.lossless && (!r.bytes || r.lossless.length <= r.bytes.length * 1.05) && r.lossless.length < r.before; // lossless wins near-ties
    const after = useLossless ? r.lossless.length : r.bytes?.length ?? Infinity;
    if (after < r.before * MIN_SAVING) {
      replaceImage(K, context, ref, s, r, useLossless);
      changedRefs.add(ref.toString());
      images.push({ ref: ref.toString(), before: r.before, after, ssim: useLossless ? 1 : r.m.ssim, worst: useLossless ? 1 : r.m.worst, q: useLossless ? 'lossless' : r.q, dpi: r.dpi, size: useLossless ? `${r.W}×${r.H}` : `${r.w}×${r.h}`, from: `${r.W}×${r.H}` });
    } else images.push({ ref: ref.toString(), kept: true, before: r.before, ssim: 1 });
  }, Q.poolSize);
  progress(0.72, 'Tidying up…');

  // 2. Lossless tidying.
  progress(0.74, 'Tidying up…');
  // Unused fonts and pictures in resource lists we fully read (never ones shared with form fields or annotations).
  let fontsRemoved = 0;
  const unsafe = new Set();
  const markUnsafe = o => { const r = context.lookupMaybe(o, K.PDFDict); if (r) unsafe.add(r); };
  const acro = context.lookupMaybe(doc.catalog.get(K.N('AcroForm')), K.PDFDict);
  if (acro) markUnsafe(acro.get(K.N('DR')));
  for (const [, o] of context.enumerateIndirectObjects()) {
    const d = o instanceof K.PDFStream ? o.dict : o instanceof K.PDFDict ? o : null;
    if (!d) continue;
    const r = d.get(K.N('Resources'));
    if (r && !sv.owners.has(o) && !(d.get(K.N('Type')) === K.N('Page') || d.get(K.N('Type')) === K.N('Pages'))) markUnsafe(r);
  }
  for (const res of sv.parsed) {
    if (unsafe.has(res)) continue;
    for (const [key, used] of [['Font', sv.fontsUsed.get(res)], ['XObject', sv.xobjUsed.get(res)]]) {
      const d = context.lookupMaybe(res.get(K.N(key)), K.PDFDict);
      if (!d || !used) continue;
      for (const k of d.keys()) if (!used.has(k.decodeText())) { d.delete(k); if (key === 'Font') fontsRemoved++; }
    }
  }
  // Hidden metadata: page thumbnails, editing leftovers (PieceInfo), XMP packets on pictures and fonts.
  // The document's own XMP is kept only when it says the file is PDF/A (an archive standard that requires it).
  const cat = doc.catalog;
  const xmp = context.lookup(cat.get(K.N('Metadata')));
  if (xmp instanceof K.PDFRawStream) {
    let keep = false; try { keep = /pdfaid/i.test(new TextDecoder().decode(await streamBytes(K, xmp))); } catch { keep = true; }
    if (!keep) cat.delete(K.N('Metadata'));
  }
  cat.delete(K.N('PieceInfo'));
  for (const [, o] of context.enumerateIndirectObjects()) {
    const d = o instanceof K.PDFStream ? o.dict : o instanceof K.PDFDict ? o : null;
    if (!d || o === cat) continue;
    if (d.get(K.N('Type')) === K.N('Page')) { d.delete(K.N('Thumb')); d.delete(K.N('PieceInfo')); }
    if (d.get(K.N('Metadata')) && d.get(K.N('Type')) !== K.N('Catalog')) d.delete(K.N('Metadata'));
  }
  // Identical objects stored once (again: dropping unused fonts and metadata can make more of them identical).
  dupes += await dedupe(K, context);
  // Leftovers nothing points to any more.
  const live = reachable(K, context);
  let dropped = 0;
  for (const [ref] of context.enumerateIndirectObjects()) if (!live.has(ref.toString())) { context.delete(ref); dropped++; }
  // Streams packed at the strongest setting (only when it really is smaller).
  progress(0.78, 'Packing it tighter…');
  const { zlibSync } = await L.zipkit();
  for (const [ref, o] of context.enumerateIndirectObjects()) {
    if (!(o instanceof K.PDFRawStream) || changedRefs.has(ref.toString())) continue;
    const f = o.dict.get(K.N('Filter')), parms = o.dict.get(K.N('DecodeParms'));
    const type = K.nameOf(o.dict.get(K.N('Type')));
    if (parms || type === 'XRef' || type === 'ObjStm' || type === 'Metadata') continue;
    if (f && f !== K.N('FlateDecode')) continue;
    try {
      const raw = f ? await streamBytes(K, o) : o.contents;
      const z = await zlibSync(raw, { level: 9 });
      if (z.length < o.contents.length * 0.98) { o.dict.set(K.N('Filter'), K.N('FlateDecode')); context.assign(ref, K.PDFRawStream.of(o.dict, z)); }
    } catch { /* leave it */ }
  }
  const blob = await L.savePdf(doc);
  const changedPages = sv.pages.filter(p => p.images.some(i => changedRefs.has(i.ref.toString()))).map(p => p.i + 1);
  return { blob, images, dupes, fontsRemoved, dropped, pages: sv.pages, changedRefs, changedPages, level };
}

// ── Proof: draw pages before and after, compare them, and check the words are the same ──
async function draw(pdf, n, scale) {
  const page = await pdf.getPage(n), vp = page.getViewport({ scale });
  const c = Q.canvas(vp.width, vp.height), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise;
  return g.getImageData(0, 0, c.width, c.height);
}
const words = async (pdf, n) => (await (await pdf.getPage(n)).getTextContent()).items.map(i => i.str || '').join('');
/**
 * Compare before and after: SSIM of the pages that changed (up to `max`, plus page 1) drawn at `scale`, and the words of every page
 * (up to 200 pages). Returns { ssim, page, at, before, after (ImageData of the worst page), textSame, textChars, checked }.
 */
export async function verify(beforeFile, afterBlob, pagesToCheck, { scale = 2, max = 8, progress = () => {} } = {}) {
  const A = await L.openPdf(beforeFile), B = await L.openPdf(afterBlob);
  if (A.numPages !== B.numPages) return { ssim: 0, textSame: false, checked: [] };
  const list = [...new Set([1, ...pagesToCheck])].filter(n => n >= 1 && n <= A.numPages).slice(0, max + 1);
  let worst = { ssim: 2 };
  for (const [k, n] of list.entries()) {
    progress(k / list.length);
    const a = await draw(A, n, scale), b = await draw(B, n, scale);
    const m = await Q.measure(a, b);
    if (m.ssim < worst.ssim || (n === 1 && worst.ssim === 2)) worst = { ...m, page: n, a, b };
  }
  let textSame = true, textChars = 0;
  for (let n = 1; n <= Math.min(A.numPages, 200); n++) {
    const [ta, tb] = [await words(A, n), await words(B, n)];
    textChars += ta.length; if (ta !== tb) { textSame = false; break; }
  }
  // Page 1, before and after, for the preview.
  const p1 = worst.page === 1 ? { a: worst.a, b: worst.b } : { a: await draw(A, 1, scale), b: await draw(B, 1, scale) };
  return { ssim: worst.ssim > 1 ? 1 : worst.ssim, worst: worst.worst, at: worst.at, page: worst.page, a: worst.a, b: worst.b, p1, textSame, textChars, checked: list };
}
