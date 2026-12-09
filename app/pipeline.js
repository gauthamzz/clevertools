// Many files through several steps at once, as a pipeline instead of one stage after another.
// While picture 1 is being put into the PDF, pictures 2–4 are being decoded and squeezed in the picture workers.
import * as L from './lib.js';

const WORKER_KINDS = new Set(['jpeg', 'png', 'gif', 'webp', 'bmp']); // what the picture workers open by themselves

// For each item, a Promise of a JPEG Blob (long edge at most maxEdge). At most `ahead` are being made at once,
// so 200 photos never sit in memory together. Kinds the workers can't open (HEIC, TIFF, SVG…) use open() on the page.
export function jpegsAhead(items, { maxEdge = 2480, quality = 0.85, open = L.decode, ahead = L.CORES } = {}) {
  const out = items.map(() => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); p.catch(() => {}); return { p, ok, no }; });
  L.parallel(items, async (it, k) => {
    try {
      const blob = WORKER_KINDS.has(it.kind)
        ? await L.imageThumb(it.file, maxEdge, 'image/jpeg', quality).catch(async () => L.toJpeg(await open(it), maxEdge, quality))
        : await L.toJpeg(await open(it), maxEdge, quality);
      out[k].ok(blob);
    } catch (e) { out[k].no(e); }
  }, ahead);
  return out.map(x => x.p);
}
