// Worker for the "smallest file that still looks the same" searches (started by quality.js job()).
//   prep / png / versus: photosmall.js prepPixels / pngBest / versus (drawing, the PNG search, the last measure), off the page
// Pixels and bitmaps arrive transferred (no copies); results go back with their pixel buffers transferred.
//   find: { ref, shown?, fmt, opts?, target?, lo?, hi?, wrap?: Uint8Array[] (JPEG segments to add before measuring), crop? }
//         → { blob, q, m, crop? } | null
//   fit:  { bmp: ImageBitmap, limit, exif?: Uint8Array[] } → see photosmall.js fitBitmap
import * as Q from './quality.js';

export const ops = {
  async find({ ref, shown, fmt, opts = {}, target, lo, hi, wrap, crop, maxBytes }, progress) {
    ref = Q.asImage(ref); shown = shown ? Q.asImage(shown) : null;
    let wrapFn = null;
    if (wrap?.length) {
      const { withSegments } = await import('./photosmall.js');
      wrapFn = async b => new Blob([withSegments(new Uint8Array(await b.arrayBuffer()), wrap)], { type: 'image/jpeg' });
    }
    const r = await Q.findQuality(ref, fmt, { target, lo, hi, opts, shown, wrap: wrapFn, maxBytes, progress });
    if (!r?.blob) return r;
    if (crop) {
      const view = shown || ref;
      const after = await Q.decodePixels(wrapFn ? await wrapFn(r.blob) : r.blob, view.width, view.height, { convert: !!wrapFn });
      r.crop = Q.cropData(view, after, r.m.at, crop);
    }
    return r;
  },
  // photosmall.js shrinkPhoto's drawing, PNG search and final measure (see prepPixels, pngBest, versus there)
  async prep(args) { return (await import('./photosmall.js')).prepPixels(args); },
  async png(args) { return (await import('./photosmall.js')).pngBest(args.ref); },
  async versus(args) { return (await import('./photosmall.js')).versus(args); },
  async fit(args, progress) {
    const P = await import('./photosmall.js');
    return P.fitBitmap(args.bmp, args.limit, { exif: args.exif, progress });
  },
};

if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function' && !self.window) {
  self.onmessage = async ({ data: { id, op, args } }) => {
    try {
      const v = await ops[op](Q.images(args), f => self.postMessage({ id, progress: f }));
      const transfer = [];
      if (v?.crop) transfer.push(v.crop.before.data.buffer, v.crop.after.data.buffer);
      if (v?.$transfer) { transfer.push(...v.$transfer); delete v.$transfer; }
      self.postMessage({ id, v: Q.plain(v) }, transfer); // pixels moved, not copied (see quality.js plain)
    } catch (e) { self.postMessage({ id, err: e?.message || String(e) }); }
  };
}
