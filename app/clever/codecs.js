// JPEG and PNG codecs written in CleverLang (memory-safe, no traps on any input), self-hosted as WebAssembly:
//   app/clever/jpeg.wasm  clever-jpeg 0.4.0 (pkg.cleverlang.org; dist/clever_jpeg.wasm, the LLVM build)
//   app/clever/png.wasm   clever-png 0.6.1  (pkg.cleverlang.org; dist/clever_png.wasm, the LLVM build)
// Plain C-ABI modules: pointers are i32, lengths and results u64 (BigInt); a result is a size or an error code.
// Buffers come from a bump allocator that is reset at the start of every call (each call is synchronous).
// Every function throws when the module can't load or returns an error: callers fall back to the old encoder.
//
//   await jpegEncode(img, q, { gray, flags, subsamp, decode })  → { bytes, pixels? }   img: ImageData-like RGBA; q 1..100
//       flags 2 (default): progressive with optimal Huffman tables per scan; 1: baseline, optimal tables; 0: Annex K tables;
//       + 4: trellis quantisation; + 8: MozJPEG's quant table 3 (15 = all: the smallest files, no longer libjpeg-turbo's pixels).
//       subsamp: 2 (default) 4:2:0, 1 4:2:2, 0 4:4:4. Same quantised coefficients (so the same pixels) as libjpeg-turbo
//       at that quality and subsampling (the browser's canvas encoder: 4:2:0).
//       decode: also return the file's pixels (RGBA, as libjpeg-turbo decodes it), from the same call.
//   await jpegDecode(bytes)                            → ImageData-like RGBA (no EXIF rotation, no colour profile)
//   await pngOptimize(img, level = 2)                  → PNG bytes: the smallest found for exactly these RGBA pixels
//   await pngOptimizeFile(bytes, level = 2)            → PNG bytes (never larger than the input)
//   await pngDecode(bytes)                             → ImageData-like RGBA (no gamma or colour profile applied)
import * as L from '../lib.js';

const BIG = 256 << 20; // after a call that grew memory past this, drop the instance so a worker doesn't keep it
const modules = {};
// Compiled once per page or worker. A failure is kept too: every later call falls back at once instead of fetching again.
const compiled = {};
const compile = name => compiled[name] ??= (async () => {
  const url = L.withV(new URL(`./${name}.wasm`, import.meta.url), await L.buildId());
  const r = await fetch(url);
  if (!r.ok) throw new Error(`clever ${name}: HTTP ${r.status}`);
  return WebAssembly.compileStreaming ? WebAssembly.compileStreaming(r).catch(async () => WebAssembly.compile(await (await fetch(url)).arrayBuffer()))
    : WebAssembly.compile(await r.arrayBuffer());
})();
async function open(name) {
  if (modules[name]) return modules[name];
  const ex = (await WebAssembly.instantiate(await compile(name), {})).exports;
  const base = Math.ceil(Number(ex.__heap_base.value) / 16) * 16;
  let top = base;
  const m = {
    ex,
    reset() { top = base; },
    alloc(n) {
      const at = top;
      top = Math.ceil((top + Number(n) + 16) / 16) * 16;
      const need = Math.ceil(top / 65536) - ex.memory.buffer.byteLength / 65536;
      if (need > 0) ex.memory.grow(need);
      return at;
    },
    put(bytes) { const at = m.alloc(bytes.length); new Uint8Array(ex.memory.buffer, at, bytes.length).set(bytes); return at; },
    get(at, n) { return new Uint8Array(ex.memory.buffer, at, Number(n)).slice(); },
    done() { if (ex.memory.buffer.byteLength > BIG) delete modules[name]; },
  };
  return (modules[name] = m);
}
const bytesOf = d => d instanceof Uint8Array ? d : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
const check = (m, pre, what) => r => { if (m.ex[`${pre}_is_error`](r)) throw new Error(`clever ${what}: error ${m.ex[`${pre}_error_code`](r)}`); return r; };
const image = (data, width, height) => typeof ImageData !== 'undefined' ? new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height)
  : { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height };

// Greyscale as libjpeg converts RGB (jccolor.c rgb_gray: 0.299 R + 0.587 G + 0.114 B, 16-bit fixed point)
function grey(rgba, n) {
  const g = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) g[p] = (19595 * rgba[i] + 38470 * rgba[i + 1] + 7471 * rgba[i + 2] + 32768) >>> 16;
  return g;
}

export async function jpegEncode(img, q, { gray = false, flags = 2, subsamp = 2, decode = false } = {}) {
  const m = await open('jpeg'), { ex } = m, ok = check(m, 'clever_jpeg', 'jpeg encode');
  const w = img.width, h = img.height, n = w * h, fmt = gray ? 2 : 1, sub = gray ? 0 : subsamp;
  const quality = Math.max(1, Math.min(100, Math.round(q)));
  try {
    m.reset();
    const src = gray ? grey(bytesOf(img.data), n) : bytesOf(img.data);
    const px = m.put(src), pn = BigInt(src.length);
    const cap = ok(ex.clever_jpeg_encode2_bound(w, h, fmt, sub, flags));
    const wsn = ok(decode ? ex.clever_jpeg_encode2_roundtrip_ws_size(w, h, fmt, sub, flags) : ex.clever_jpeg_encode2_ws_size(w, h, fmt, sub, flags));
    const out = m.alloc(cap), ws = m.alloc(wsn), dec = decode ? m.alloc(src.length) : 0;
    const size = ok(decode ? ex.clever_jpeg_encode2_roundtrip(out, cap, dec, pn, px, pn, w, h, fmt, quality, sub, flags, ws, wsn)
      : ex.clever_jpeg_encode2(out, cap, px, pn, w, h, fmt, quality, sub, flags, ws, wsn));
    const bytes = m.get(out, size);
    if (!decode) return { bytes };
    let pixels;
    if (gray) { const g = new Uint8Array(ex.memory.buffer, dec, n); pixels = new Uint8Array(n * 4); for (let p = 0, i = 0; p < n; p++, i += 4) { pixels[i] = pixels[i + 1] = pixels[i + 2] = g[p]; pixels[i + 3] = 255; } }
    else pixels = m.get(dec, src.length);
    return { bytes, pixels: image(pixels, w, h) };
  } finally { m.done(); }
}

export async function jpegDecode(bytes) {
  const m = await open('jpeg'), { ex } = m, ok = check(m, 'clever_jpeg', 'jpeg decode');
  try {
    m.reset();
    const s = m.put(bytes), sn = BigInt(bytes.length), info = m.alloc(64);
    ok(ex.clever_jpeg_info(s, sn, info, 64n));
    const iv = new BigUint64Array(ex.memory.buffer.slice(info, info + 64)), w = Number(iv[0]), h = Number(iv[1]), size = w * h * 4;
    const wsn = ok(ex.clever_jpeg_decode_ws_size(s, sn)), ws = m.alloc(wsn), dst = m.alloc(size);
    ok(ex.clever_jpeg_decode(dst, BigInt(size), s, sn, 1, ws, wsn));
    return image(m.get(dst, size), w, h);
  } finally { m.done(); }
}

export async function pngOptimize(img, level = 2) {
  const m = await open('png'), { ex } = m, ok = check(m, 'clever_png', 'png optimize');
  const w = img.width, h = img.height, src = bytesOf(img.data);
  try {
    m.reset();
    const px = m.put(src), cap = ok(ex.clever_png_optimize_bound(w, h)), wsn = ok(ex.clever_png_optimize_ws_size(w, h));
    const out = m.alloc(cap), ws = m.alloc(wsn);
    return m.get(out, ok(ex.clever_png_optimize(out, cap, px, BigInt(src.length), w, h, level, ws, wsn)));
  } finally { m.done(); }
}

export async function pngOptimizeFile(bytes, level = 2) {
  const m = await open('png'), { ex } = m, ok = check(m, 'clever_png', 'png optimize');
  try {
    m.reset();
    const s = m.put(bytes), sn = BigInt(bytes.length);
    const cap = ok(ex.clever_png_optimize_png_bound(s, sn)), wsn = ok(ex.clever_png_optimize_png_ws_size(s, sn));
    const out = m.alloc(cap), ws = m.alloc(wsn);
    return m.get(out, ok(ex.clever_png_optimize_png(out, cap, s, sn, level, ws, wsn)));
  } finally { m.done(); }
}

export async function pngDecode(bytes) {
  const m = await open('png'), { ex } = m, ok = check(m, 'clever_png', 'png decode');
  try {
    m.reset();
    const s = m.put(bytes), sn = BigInt(bytes.length), info = m.alloc(64);
    ok(ex.clever_png_info(s, sn, info, 64n));
    const iv = new BigUint64Array(ex.memory.buffer.slice(info, info + 64)), w = Number(iv[0]), h = Number(iv[1]), size = w * h * 4;
    const wsn = ok(ex.clever_png_decode_ws_size(s, sn, 1)), ws = m.alloc(wsn), dst = m.alloc(size);
    ok(ex.clever_png_decode(dst, BigInt(size), s, sn, 1, ws, wsn));
    return image(m.get(dst, size), w, h);
  } finally { m.done(); }
}

/** Load and compile a codec ahead of use (warm.js). */
export const warm = name => compile(name);
