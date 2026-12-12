// Picture decode and encode off the page's thread (used by lib.imagePixels and lib.encodeImage).
// {id, op:'pixels', src: File|Blob|ImageBitmap, maxPixels}      → {id, w, h, px (transferred), scaled}
// {id, op:'encode', px, w, h, type, quality, background}         → {id, blob}
// {id, op:'bitmap', src, maxEdge}                                 → {id, bmp (transferred)}
// {id, op:'cut', src, sx, sy, sw, sh, w, h, fill, type, quality} → {id, blob}   part of a picture drawn at w × h and saved (JPEG on white)
// The same browser decoder as a page canvas, so the pixels are the same; only the thread differs. JPEG files are
// written by clever-jpeg (same pixels as the browser's encoder at the same quality, smaller files), PNG/WebP by the browser.
const fit = (w, h, maxPixels, maxEdge) => {
  let k = 1;
  if (maxPixels) k = Math.min(k, Math.sqrt(maxPixels / (w * h)));
  if (maxEdge) k = Math.min(k, maxEdge / Math.max(w, h));
  return k;
};
const canvas = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
// JPEG files come from clever-jpeg (app/clever/codecs.js): the same pixels as the browser's encoder at the same quality
// (libjpeg-turbo's tables, 4:2:0), in a smaller progressive file. If it can't load or fails, the browser's encoder.
let codecs = null, warned = false;
const jpegQ = q => Math.round((q >= 0 && q <= 1 ? q : 0.92) * 100); // as the browser reads canvas quality
async function cleverJpeg(px, w, h, quality) {
  try {
    const { jpegEncode } = await (codecs ??= import('./clever/codecs.js'));
    return new Blob([(await jpegEncode({ data: px, width: w, height: h }, jpegQ(quality))).bytes], { type: 'image/jpeg' });
  } catch (e) { if (!warned) { warned = true; console.warn('clever jpeg unavailable, using the browser encoder:', e?.message || e); } return null; }
}
const opaque = px => { for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) return false; return true; };
const canvasPx = c => new Uint8Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer);
async function bitmapOf(src) { return src instanceof ImageBitmap ? src : createImageBitmap(src); }

async function pixels({ src, maxPixels = 0, maxEdge = 0 }) {
  const bmp = await bitmapOf(src);
  const k = fit(bmp.width, bmp.height, maxPixels, maxEdge);
  // a GPU-backed canvas: one readback is 3–4× faster than drawing on a CPU canvas (willReadFrequently)
  const c = canvas(bmp.width * k, bmp.height * k), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const d = g.getImageData(0, 0, c.width, c.height);
  return { v: { w: c.width, h: c.height, px: new Uint8Array(d.data.buffer), scaled: k < 1 }, t: [d.data.buffer] };
}

async function encode({ px, w, h, type = 'image/jpeg', quality = 0.9, background }) {
  const bg = background ?? (type === 'image/jpeg' ? '#fff' : null); // JPG can't be see-through: put it on white, as the page does
  if (type === 'image/jpeg' && opaque(px)) { const b = await cleverJpeg(px, w, h, quality); if (b) return { v: { blob: b }, t: [] }; }
  let c = canvas(w, h);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, w * h * 4), w, h), 0, 0);
  if (bg) {
    const b = canvas(w, h), g = b.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.drawImage(c, 0, 0);
    c = b;
  }
  const blob = (type === 'image/jpeg' && await cleverJpeg(canvasPx(c), w, h, quality)) || await c.convertToBlob({ type, quality });
  return { v: { blob }, t: [] };
}

async function bitmap({ src, maxPixels = 0, maxEdge = 0 }) {
  const bmp = await bitmapOf(src);
  const k = fit(bmp.width, bmp.height, maxPixels, maxEdge);
  if (k >= 1) return { v: { bmp }, t: [bmp] };
  const out = await createImageBitmap(bmp, { resizeWidth: Math.max(1, Math.round(bmp.width * k)), resizeHeight: Math.max(1, Math.round(bmp.height * k)), resizeQuality: 'high' });
  bmp.close?.();
  return { v: { bmp: out }, t: [out] };
}

// A small picture of a big one (result previews, thumbnails): decode, shrink and encode, all here.
async function thumb({ src, maxEdge = 900, type = 'image/png', quality = 0.85 }) {
  const { v } = await pixels({ src, maxEdge });
  return encode({ px: v.px, w: v.w, h: v.h, type, quality, background: type === 'image/jpeg' ? '#fff' : null });
}

// Crop: the same steps as photo.js's cutOut() + save() on a page canvas (draw the part, put a JPEG on white, encode),
// here, so a 36 MP crop never stalls the page.
async function cut({ src, sx, sy, sw, sh, w, h, fill = null, type = 'image/jpeg', quality = 0.92 }) {
  const bmp = await bitmapOf(src);
  let c = canvas(w, h);
  const g = c.getContext('2d');
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close?.();
  if (type === 'image/jpeg') {
    const b = canvas(c.width, c.height), bg = b.getContext('2d');
    bg.fillStyle = '#fff'; bg.fillRect(0, 0, b.width, b.height); bg.drawImage(c, 0, 0);
    c = b;
  }
  const blob = (type === 'image/jpeg' && await cleverJpeg(canvasPx(c), c.width, c.height, quality)) || await c.convertToBlob({ type, quality });
  return { v: { blob }, t: [] };
}

const OPS = { pixels, encode, bitmap, thumb, cut };
self.onmessage = async ({ data }) => {
  try {
    const { v, t } = await OPS[data.op](data);
    self.postMessage({ id: data.id, ...v }, t);
  } catch (e) {
    self.postMessage({ id: data.id, err: String(e?.message || e) });
  }
};
