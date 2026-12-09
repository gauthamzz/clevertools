// Decode iPhone HEIC/HEIF pictures in a worker with libheif (WebAssembly build), so the page never freezes.
// Started by lib.decode when the browser can't open HEIC itself. Message: { id, bytes } → { id, w, h, px } or { id, err }.
const LIBHEIF = 'https://cdn.jsdelivr.net/npm/libheif-js@1.19.8/libheif-wasm/libheif-bundle.mjs';
let heif;
const lib = () => heif ??= import(LIBHEIF).then(m => { const f = m.default; return typeof f === 'function' && !f.HeifDecoder ? f() : f; });

self.onmessage = async ({ data: { id, bytes } }) => {
  try {
    const h = await lib();
    const images = new h.HeifDecoder().decode(bytes);
    if (!images?.length) throw new Error('no image');
    const img = images[0];
    const w = img.get_width(), ht = img.get_height();
    const out = { data: new Uint8ClampedArray(w * ht * 4), width: w, height: ht };
    await new Promise((ok, no) => img.display(out, d => d ? ok() : no(new Error('decode failed'))));
    for (const im of images) im.free?.();
    self.postMessage({ id, w, h: ht, px: out.data }, [out.data.buffer]);
  } catch (e) {
    self.postMessage({ id, err: e?.message || String(e) });
  }
};
