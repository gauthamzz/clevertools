// The work behind "Make a photo smaller" (photo-small) and "Make a photo fit under a size" (photo-target) in app/jobs/photo.js.
// Rule: keep the pixel size and the kind of file unless asked; find the smallest file that still measures as the same picture
// (SSIM ≥ 0.985 on brightness, plus colour and worst-area checks: app/quality.js). Keep the camera details people want
// (date, camera, colour profile, which way up), drop the ones they don't (location, serial numbers, hidden XMP/IPTC blocks).
import * as L from './lib.js';
import * as Q from './quality.js';

const photoCore = () => L.core('photo');

// ── Opening ──
// JPEG/PNG/WebP: decoded without colour conversion when we'll copy the colour profile across (JPEG → JPEG), so colours stay exact.
export async function decodeFor(it, open, keepProfile) {
  if (['jpeg', 'png', 'webp', 'bmp', 'gif', 'avif'].includes(it.kind)) {
    try { return await createImageBitmap(it.file, keepProfile ? { colorSpaceConversion: 'none' } : {}); } catch { /* fall back */ }
  }
  return open(it);
}
const hasAlpha = img => { const d = img.data; for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true; return false; };

// ── JPEG metadata: keep what people want, drop what they'd want dropped ──
const segments = b => { // JPEG marker segments before the image data: [{ m, start, end }]
  const out = []; if (b[0] !== 0xFF || b[1] !== 0xD8) return out;
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xFF) {
    const m = b[p + 1]; if (m === 0xDA || m === 0xD9) break;
    if (m === 0xFF) { p++; continue; }
    const len = (b[p + 2] << 8) | b[p + 3]; out.push({ m, start: p, end: p + 2 + len }); p += 2 + len;
  }
  return out;
};
const ascii = (b, s, n) => String.fromCharCode(...b.subarray(s, s + n));
const DROP_TAGS = new Set([0x8825 /* GPS */, 0xA005 /* interoperability */, 0x927C /* maker note */, 0xA430 /* owner */, 0xA431 /* body serial */, 0xA435 /* lens serial */, 0xA002, 0xA003 /* pixel size (changes) */, 0x02BC /* XMP inside EXIF */, 0x83BB /* IPTC */, 0x8649 /* Photoshop */]);
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
// Rebuild the EXIF block: IFD0 + Exif IFD only (no GPS, no thumbnail, no maker notes), orientation set to "upright"
// because the pixels are already turned the right way.
export function cleanExif(tiff) {
  const le = tiff[0] === 0x49, dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  if (u16(2) !== 42) return null;
  const readIfd = off => {
    if (off + 2 > tiff.length) return [];
    const n = u16(off), list = [];
    for (let k = 0; k < n; k++) {
      const e = off + 2 + 12 * k; if (e + 12 > tiff.length) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4), size = (TYPE_SIZE[type] || 0) * count;
      if (!TYPE_SIZE[type] || size > 65536) continue;
      const at = size <= 4 ? e + 8 : u32(e + 8);
      if (at + size > tiff.length) continue;
      list.push({ tag, type, count, val: tiff.slice(at, at + size) });
    }
    return list;
  };
  const ifd0 = readIfd(u32(4)), exifPtr = ifd0.find(e => e.tag === 0x8769);
  const exif = exifPtr ? readIfd(le ? exifPtr.val[0] | exifPtr.val[1] << 8 | exifPtr.val[2] << 16 | exifPtr.val[3] << 24 : exifPtr.val[0] << 24 | exifPtr.val[1] << 16 | exifPtr.val[2] << 8 | exifPtr.val[3]).filter(e => !DROP_TAGS.has(e.tag)) : [];
  const main = ifd0.filter(e => !DROP_TAGS.has(e.tag) && e.tag !== 0x8769 && !(e.tag >= 0x0100 && e.tag <= 0x0103) && e.tag !== 0x0111 && e.tag !== 0x0117)
    .map(e => e.tag === 0x0112 ? { ...e, type: 3, count: 1, val: new Uint8Array(le ? [1, 0] : [0, 1]) } : e);
  if (exif.length) main.push({ tag: 0x8769, type: 4, count: 1, val: new Uint8Array(4), ptr: true });
  main.sort((a, b) => a.tag - b.tag); exif.sort((a, b) => a.tag - b.tag);
  const ifdSize = l => 2 + 12 * l.length + 4 + l.reduce((s, e) => s + (e.val.length > 4 ? e.val.length + (e.val.length & 1) : 0), 0);
  const out = new Uint8Array(8 + ifdSize(main) + (exif.length ? ifdSize(exif) : 0)), o = new DataView(out.buffer);
  out[0] = out[1] = le ? 0x49 : 0x4D; o.setUint16(2, 42, le); o.setUint32(4, 8, le);
  const write = (list, off) => {
    o.setUint16(off, list.length, le);
    let data = off + 2 + 12 * list.length + 4;
    list.forEach((e, k) => {
      const p = off + 2 + 12 * k; o.setUint16(p, e.tag, le); o.setUint16(p + 2, e.type, le); o.setUint32(p + 4, e.count, le);
      if (e.val.length <= 4) out.set(e.val, p + 8); else { o.setUint32(p + 8, data, le); out.set(e.val, data); data += e.val.length + (e.val.length & 1); }
    });
    o.setUint32(off + 2 + 12 * list.length, 0, le); // no next IFD: the thumbnail is gone
    return data;
  };
  const end0 = write(main, 8);
  if (exif.length) { const p = main.findIndex(e => e.ptr); o.setUint32(8 + 2 + 12 * p + 8, end0, le); write(exif, end0); }
  return out;
}
// What to carry over from the original JPEG: a clean EXIF block and the colour profile (APP2 ICC_PROFILE).
export function keptMetadata(orig) {
  const out = []; let gps = false;
  for (const s of segments(orig)) {
    const len = s.end - s.start;
    if (s.m === 0xE1 && ascii(orig, s.start + 4, 6) === 'Exif\0\0') {
      const tiff = orig.subarray(s.start + 10, s.end);
      try { gps = /* GPS pointer present */ cleanExifHasGps(tiff); const t = cleanExif(tiff); if (t) out.push(segment(0xE1, [...new TextEncoder().encode('Exif'), 0, 0], t)); } catch { /* drop a broken block */ }
    } else if (s.m === 0xE2 && ascii(orig, s.start + 4, 12) === 'ICC_PROFILE\0') out.push(orig.slice(s.start, s.end));
    void len;
  }
  return { segs: out, gps };
}
function cleanExifHasGps(tiff) {
  const le = tiff[0] === 0x49, dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength), off = dv.getUint32(4, le), n = dv.getUint16(off, le);
  for (let k = 0; k < n; k++) if (dv.getUint16(off + 2 + 12 * k, le) === 0x8825) return true;
  return false;
}
function segment(marker, head, body) {
  const len = 2 + head.length + body.length; if (len > 65535) return new Uint8Array(0);
  const s = new Uint8Array(2 + len); s[0] = 0xFF; s[1] = marker; s[2] = len >> 8; s[3] = len & 255; s.set(head, 4); s.set(body, 4 + head.length); return s;
}
// Put segments right after the JFIF header of a JPEG made by the encoder.
export function withSegments(jpeg, segs) {
  if (!segs.length) return jpeg;
  const first = segments(jpeg)[0], at = first && first.m === 0xE0 ? first.end : 2;
  const total = segs.reduce((s, x) => s + x.length, 0), out = new Uint8Array(jpeg.length + total);
  out.set(jpeg.subarray(0, at)); let p = at; for (const s of segs) { out.set(s, p); p += s.length; } out.set(jpeg.subarray(at), p);
  return out;
}

// ── Finding the smallest file that still looks the same ──
async function check(ref, blob, colour = true) { return Q.measure(ref, await Q.decodePixels(blob, ref.width, ref.height), { colour }); }
// The lowest JPEG/WebP quality that passes, found in a worker (quality.js findQuality: predict on a sample, confirm once).
// The pixels are handed over (transferred), not copied. With a colour profile: encode `ref` (colours as stored),
// measure against `shown` (as a screen shows them) after adding the profile segments `icc`.
export async function lossy(ref, fmt, { progress, shown = null, icc = null, maxBytes = Infinity, q = null, hi = 95 } = {}) {
  const transfer = [ref.data.buffer, ...(shown ? [shown.data.buffer] : [])];
  return Q.job('find', { ref, shown, fmt, wrap: icc, crop: 240, maxBytes, progress, hi, ...(q ? { lo: q, hi: q } : {}) }, transfer);
}
const opaqueInPlace = img => { const d = img.data; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a !== 255) { for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] * a + 255 * (255 - a) + 127) / 255; d[i + 3] = 255; } } return img; };
// PNG: the smallest lossless PNG, and a 256-colour PNG if that still measures as the same picture (screenshots, drawings).
async function pngs(ref, { ok = Q.looksSame } = {}) {
  const lossless = await Q.encode(ref, 'png');
  let best = { blob: lossless, m: { ssim: 1, worst: 1, colour: 1 }, q: 'lossless' };
  try {
    const core = await photoCore(), px = new Uint8Array(ref.data.buffer, ref.data.byteOffset, ref.data.byteLength);
    const k = Math.min(1, Math.sqrt(1e6 / (ref.width * ref.height)));
    const sample = k < 1 ? new Uint8Array(Q.pixels(Q.toCanvas(ref), ref.width * k, ref.height * k).data.buffer) : px;
    const p7 = core.palette(sample, 256), count = p7.length / 7, pal = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) pal.set(p7.subarray(i * 7, i * 7 + 3), i * 3);
    if (count) {
      const idx = core.mapPalette(px, pal), q = new ImageData(ref.width, ref.height), d = q.data;
      for (let p = 0; p < idx.length; p++) { const c = idx[p] * 3; d[p * 4] = pal[c]; d[p * 4 + 1] = pal[c + 1]; d[p * 4 + 2] = pal[c + 2]; d[p * 4 + 3] = px[p * 4 + 3]; }
      const blob = await Q.encode(q, 'png'), m = await check(ref, blob);
      if (ok(m) && blob.size < best.blob.size) best = { blob, m, q: '256 colours' };
    }
  } catch (e) { console.warn('photo-small: colour reduction skipped', e); }
  return best;
}

const KIND_OUT = { jpeg: 'jpg', png: 'png', webp: 'webp', heic: 'jpg', avif: 'jpg', tiff: 'png', bmp: 'png' };
/**
 * Make one picture smaller without visible loss. it: analyzed item; open(it) → ImageBitmap (photo.js's opener, for HEIC/TIFF).
 * opts: { maxEdge (0 = keep the size), to ('same'|'jpg'|'webp'), progress }.
 * Returns { blob, ext, m, ref, out (ImageData), kept, notes, gps, w, h }.
 */
export async function shrinkPhoto(it, open, { maxEdge = 0, to = 'same', fallbackQ = 0, emailIfKept = 0, progress = () => {} } = {}) {
  let fmt0 = to === 'same' ? KIND_OUT[it.kind] : to;
  if (!fmt0) return { kept: true, blob: it.file, notes: ['We left this kind of picture as it was.'] };
  const jpegIn = it.kind === 'jpeg';
  const meta = jpegIn ? keptMetadata(await L.bytes(it.file)) : { segs: [], gps: false };
  const icc = meta.segs.filter(x => x[1] === 0xE2), keepProfile = icc.length > 0 && fmt0 === 'jpg';
  // Decoded once; both bitmaps are freed as soon as the last size we need has been drawn from them.
  let bmp = await decodeFor(it, open, keepProfile), sb = keepProfile ? await createImageBitmap(it.file) : null;
  const W0 = bmp.width, H0 = bmp.height;
  const free = () => { bmp?.close?.(); sb?.close?.(); bmp = sb = null; };
  // The drawing at each size runs in a quality worker (prepPixels): a 36 MP drawImage + getImageData took 0.5–2 s on the page.
  // The bitmaps are handed over, and handed back when another size is still to come. (Not copies: a copy of a
  // colour-converted bitmap draws differently in a worker.)
  const prep = async (o, last) => {
    const B = bmp, S = sb;
    bmp = sb = null;
    const r = await Q.job('prep', { bmp: B, sb: S, back: !last, ...o }, [B, S].filter(Boolean));
    if (!last) ({ bmp, sb } = r);
    return r;
  };
  const attempt = async (edge, fallback, last, step, vsFull = false) => {
    let fmt = fmt0;
    const k = edge ? Math.min(1, edge / Math.max(W0, H0)) : 1, w = Math.round(W0 * k), h = Math.round(H0 * k);
    // ref: the pixels to encode (made opaque for JPG). shown: measured as the screen shows it, through the photo's own colour profile.
    // full, for vsFull (the email-size offer): also score it against the original at full detail (up to 16 MP), so the match shown counts the lost pixels too.
    // keep (fallback, the email-size copy): copies of ref and shown, in case nothing meets the bar.
    const vk = Math.min(1, Math.sqrt(16e6 / (W0 * H0))), vw = Math.round(W0 * vk), vh = Math.round(H0 * vk);
    let { ref, shown, full, keep } = await prep({ w, h, full: vsFull && k < 1 ? [vw, vh] : null, opaque: fmt === 'jpg', keep: !!fallback && fmt !== 'png' }, last);
    if (last) free();
    const notes = [];
    let best = null;
    if (fmt === 'png') {
      let alpha; // the PNG search (clever-png's optimizer, the 256-colour try) runs in a quality worker too; ref comes back
      ({ best, ref, alpha } = await Q.job('png', { ref }, [ref.data.buffer]));
      // A photo saved as PNG: JPEG is far smaller at the same look. Only switch when there's nothing see-through and it at least halves the size.
      if (best.q === 'lossless' && !alpha && to === 'same') {
        const j = await lossy(ref, 'jpg', { progress: step });
        if (j?.blob && j.blob.size < best.blob.size * 0.5) { best = j; fmt = 'jpg'; notes.push('Saved as JPG: it’s a photo, and JPG is much smaller.'); }
      }
    } else {
      // (made opaque for JPG in prepPixels)
      // At full size there's no point in a file that isn't smaller than the original.
      const maxBytes = k === 1 && (to === 'same' || to === L.ext(it.file)) ? it.size * 0.98 : Infinity;
      // fallback (the email-size copy): if nothing meets the bar, still make it at that quality and report its real match.
      // A new kind of file at full size (an iPhone photo as JPG) may need the top of the range to look the same: search up to 98,
      // so we can say plainly how big it would be.
      const newKind = maxBytes < Infinity && fmt !== L.ext(it.file) && !(fmt === 'jpg' && jpegIn);
      best = await lossy(ref, fmt, { progress: step, shown, icc: keepProfile ? icc : null, maxBytes, hi: newKind ? 98 : 95 });
      if (!best?.blob && keep) best = await lossy(keep[0], fmt, { shown: keep[1], icc: keepProfile ? icc : null, q: fallback });
    }
    ref = shown = null;
    if (!best?.blob) return { kept: true, blob: it.file, notes: [], w: W0, h: H0, gpsKept: meta.gps, est: best?.est, estExt: fmt };
    let blob = best.blob, gps = false;
    if (fmt === 'jpg' && jpegIn) {
      gps = meta.gps;
      blob = new Blob([withSegments(await L.bytes(blob), keepProfile ? meta.segs : meta.segs.filter(x => x[1] === 0xE1))], { type: 'image/jpeg' });
    }
    if (k === 1 && blob.size >= it.size * 0.98 && (to === 'same' || to === L.ext(it.file))) return { kept: true, blob: it.file, notes: [], w: W0, h: H0, gpsKept: meta.gps, est: blob.size, estExt: fmt };
    let m = best.m, crop = best.crop;
    if (full) {
      ({ m, crop } = await Q.job('versus', { full, blob, w: vw, h: vh, convert: !!sb }, [full.data.buffer])); full = null; // decode + measure in a worker
    }
    return { blob, ext: fmt, m, q: best.q, crop, notes, gps, w, h, resized: k < 1 };
  };
  const wantEmail = emailIfKept && !maxEdge && Math.max(W0, H0) > emailIfKept;
  try {
    const r = await attempt(maxEdge, fallbackQ, !wantEmail, f => progress(wantEmail ? f * 0.6 : f));
    // A big photo that can't shrink at full size: also make the email-size copy, from the same decoded picture.
    if (r.kept && wantEmail) r.email = await attempt(emailIfKept, 90, true, f => progress(0.6 + f * 0.4), true);
    return r;
  } finally { free(); }
}

// ── In a quality worker (qualityworker.js ops prep, png, versus); the same steps the page used to run, so the same pixels ──
// $transfer: the pixel buffers to hand back without copying.
// back: hand the bitmaps back (another size is still to come), else close them.
export function prepPixels({ bmp, sb, w, h, full = null, opaque = false, keep = false, back = false }) {
  try {
    const ref = Q.pixels(bmp, w, h), shown = sb ? Q.pixels(sb, w, h) : null, all = full ? Q.pixels(sb || bmp, full[0], full[1]) : null;
    if (opaque) opaqueInPlace(ref);
    const copies = keep ? [new ImageData(new Uint8ClampedArray(ref.data), w, h), shown && new ImageData(new Uint8ClampedArray(shown.data), w, h)] : null;
    const px = [ref, shown, all, ...(copies || [])].filter(Boolean).map(i => i.data.buffer);
    return { ref, shown, full: all, keep: copies, ...(back ? { bmp, sb } : {}), $transfer: back ? [...px, bmp, sb].filter(Boolean) : px };
  } finally { if (!back) { bmp?.close?.(); sb?.close?.(); } }
}
export async function pngBest(ref) {
  ref = Q.asImage(ref);
  const best = await pngs(ref);
  const after = await Q.decodePixels(best.blob, ref.width, ref.height);
  best.crop = Q.cropData(ref, after, best.m.at || { x: 0, y: 0 }, 240);
  return { best, ref, alpha: hasAlpha(ref), $transfer: [ref.data.buffer, best.crop.before.data.buffer, best.crop.after.data.buffer] };
}
export async function versus({ full, blob, w, h, convert }) {
  full = Q.asImage(full);
  const after = await Q.decodePixels(blob, w, h, { convert });
  const m = await Q.measure(full, after);
  return { m, crop: Q.cropData(full, after, m.at, 240) };
}

/**
 * Fit under `limit` bytes as a JPEG with the best measured quality. Decodes here, then hands the bitmap to a worker (fitBitmap).
 * Returns { blob, w, h, m, scale, q, tried, crop }.
 */
export async function fitUnder(it, open, limit, { progress = () => {} } = {}) {
  const bmp = await decodeFor(it, open, false);
  const exif = it.kind === 'jpeg' ? keptMetadata(await L.bytes(it.file)).segs.filter(s => s[1] === 0xE1) : [];
  const r = await Q.job('fit', { bmp, limit, exif, progress }, [bmp]);
  if (!r) throw new Error('We couldn’t get this picture that small. Try a bigger size.');
  return r;
}

// Evenly spread 256×256 areas (not the most detailed ones): their bytes per pixel predict the whole picture's file size.
const grid = (img, n = 4, tile = 256) => {
  const cols = Math.floor(img.width / tile), rows = Math.floor(img.height / tile), pick = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pick.push({ tx: Math.floor((i + 0.5) * cols / n), ty: Math.floor((j + 0.5) * rows / n) });
  return pick;
};
/**
 * In a worker: of every way to fit under `limit` (lower quality at full size first, then fewer pixels), keep the one that
 * matches the original best (a smaller size must win by 0.2%). Quality is predicted from an evenly spread sample's bytes per pixel, then confirmed with one
 * or two real encodes. Matches are measured with both pictures shown at up to 8 megapixels, as a screen shows them.
 */
export async function fitBitmap(bmp, limit, { exif = [], progress = () => {} } = {}) {
  const W = bmp.width, H = bmp.height;
  const km = Math.min(1, Math.sqrt(8e6 / (W * H))), mW = Math.max(8, Math.round(W * km)), mH = Math.max(8, Math.round(H * km));
  const refM = Q.pixels(bmp, mW, mH, '#fff');
  const tried = [];
  let best = null;
  const hdrCache = new Map();
  // fast: clever-jpeg without the decode in the same call (only sizes are needed here; the browser decodes to measure).
  // Same pixels as the browser's own encoder at the same quality, in a smaller (progressive) file, so more quality fits.
  const enc = (img, q) => Q.encode(img, 'jpg', q, { fast: true });
  const header = async q => { if (!hdrCache.has(q)) hdrCache.set(q, (await enc(new ImageData(16, 16), q)).size); return hdrCache.get(q); };
  const fitAt = async scale => {
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    let img = Q.pixels(bmp, w, h, '#fff');
    const sample = w * h > 1.5e6 && w >= 1024 && h >= 1024 ? Q.mosaic(img, 256, 16, grid(img), 0) : img;
    const ratio = (w * h) / (sample.width * sample.height);
    const est = async q => { const hd = await header(q); return (Math.max(0, (await enc(sample, q)).size - hd)) * ratio + hd; };
    let lo = 3, hi = 96, qf = 0;
    if (await est(hi) <= limit * 0.97) qf = hi;
    else { while (hi - lo > 1) { const q = (lo + hi) >> 1; if (await est(q) <= limit * 0.97) lo = qf = q; else hi = q; } }
    if (!qf) qf = 3;
    // Confirm with the real encode; step down until it fits, then one step up if there's clear room.
    let got = null;
    for (let q = qf, n = 0; q >= 3 && n < 6; n++) {
      const blob = await enc(img, q);
      if (blob.size <= limit) { got = { blob, q }; break; }
      q -= Math.max(2, Math.round(q * Math.min(0.5, Math.log(blob.size / limit) * 0.8)));
    }
    if (!got) { img = null; return null; }
    if (got.blob.size < limit * 0.88 && got.q < 96) { const b = await enc(img, Math.min(96, got.q + 3)); if (b.size <= limit) got = { blob: b, q: Math.min(96, got.q + 3) }; }
    img = null;
    const bm = await createImageBitmap(got.blob, { resizeWidth: mW, resizeHeight: mH, resizeQuality: 'high' });
    const back = Q.pixels(bm, mW, mH); bm.close?.();
    const m = await Q.measure(refM, back);
    return { ...got, w, h, m, scale, back };
  };
  const scales = [1, 0.85, 0.7, 0.6, 0.5, 0.4, 0.32, 0.25, 0.2, 0.15, 0.1, 0.07, 0.05];
  for (const [n, s] of scales.entries()) {
    if (Math.max(W, H) * s < 64) break;
    progress(Math.min(0.95, n / 5));
    const r = await fitAt(s);
    tried.push(r ? { scale: s, q: r.q, ssim: r.m.ssim, bytes: r.blob.size } : { scale: s, fits: false });
    if (!r) continue;
    // Fewer pixels only when clearly better: at the same score, keep the bigger picture.
    if (!best || r.m.ssim > best.m.ssim + 0.002) best = r;
    else if (r.m.ssim <= best.m.ssim) break; // scores have started to fall: smaller sizes only lose more
  }
  bmp.close?.();
  if (!best) return null;
  let blob = best.blob;
  if (exif.length) { const withMeta = new Blob([withSegments(new Uint8Array(await blob.arrayBuffer()), exif)], { type: 'image/jpeg' }); if (withMeta.size <= limit) blob = withMeta; }
  const crop = Q.cropData(refM, best.back, best.m.at, 240);
  return { blob, w: best.w, h: best.h, m: best.m, scale: best.scale, q: best.q, tried, crop };
}
