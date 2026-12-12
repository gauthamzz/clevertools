// ZIP, gzip and zlib for every tool, in CleverLang (WebAssembly served from this folder), with fflate behind it.
//   zip.wasm: clever-zip 0.1.0 (pkg.cleverlang.org): ZIP read and write (zip64, data descriptors), gzip (RFC 1952), raw DEFLATE.
//   png.wasm: clever-png 0.6.0: zlib streams (RFC 1950), for PDF streams and PNG pictures.
// The calls are fflate's (zipSync, unzipSync, inflateSync, gunzipSync, zlibSync, unzlibSync, strFromU8), but async, plus
// zip(), which gives the archive in pieces for a Blob. If the WebAssembly can't load, or our reader turns a file down
// (it is stricter than fflate: no self-extracting prefix, nothing after a gzip or zlib stream), the same call runs in
// fflate, so nobody sees a new failure. Every call is one synchronous run on a bump heap that is reset afterwards.
import { fflate } from '../lib.js';

// ?h= is the file's SHA-256 (first 10 hex digits): *.wasm is cached as immutable, so a new build needs a new address
const WASM = { zip: './zip.wasm?h=707208e659', png: './png.wasm?h=f6c7bd6410' };
const KEEP = 64 << 20; // WebAssembly memory never shrinks: a heap grown past this is dropped after the call
const te = new TextEncoder(), td = new TextDecoder();

// What ran, for tests and the console: calls done by CleverLang, calls that fell back to fflate, and the last reason
export const stats = { clever: 0, fflate: 0, why: '' };

const mods = {};
const compile = kind => mods[kind] ??= (async () => {
  const u = new URL(WASM[kind], import.meta.url);
  try { return await WebAssembly.compileStreaming(fetch(u)); }
  catch { const r = await fetch(u); if (!r.ok) throw new Error(`${kind}.wasm: ${r.status}`); return WebAssembly.compile(await r.arrayBuffer()); }
})().catch(e => { delete mods[kind]; throw e; });
export const warm = (kind = 'zip') => compile(kind).then(() => true, () => false);

// ── A bump heap per module: workspaces stay at the bottom, everything above `mark` is freed after each call ──
const heaps = {};
async function heap(kind) {
  if (heaps[kind]) return heaps[kind];
  const ex = new WebAssembly.Instance(await compile(kind), {}).exports;
  const base = Math.ceil(Number(ex.__heap_base.value) / 16) * 16;
  const isErr = ex.clever_zip_is_error || ex.clever_png_is_error, code = ex.clever_zip_error_code || ex.clever_png_error_code;
  return heaps[kind] = { kind, ex, mark: base, top: base, ws: {}, isErr, code };
}
function alloc(h, n) {
  const at = h.top;
  h.top = Math.ceil((at + Number(n) + 16) / 16) * 16;
  const need = Math.ceil(h.top / 65536) - h.ex.memory.buffer.byteLength / 65536;
  if (need > 0) h.ex.memory.grow(need); // past 4 GB this throws, and fflate gets its turn
  return at;
}
const put = (h, b) => { const at = alloc(h, b.length); if (b.length) new Uint8Array(h.ex.memory.buffer, at, b.length).set(b); return at; };
const get = (h, at, n) => new Uint8Array(h.ex.memory.buffer, at, Number(n)).slice();
const view = (h, at, n) => new Uint8Array(h.ex.memory.buffer, at, Number(n));
// A workspace: made once per heap, below the mark. Call before any other allocation of the call.
function workspace(h, key, n) {
  if (h.ws[key] == null) { h.top = h.mark; h.ws[key] = alloc(h, n); h.mark = h.top; }
  return h.ws[key];
}
class Refused extends Error {}
function ok(h, r, what) {
  if (h.isErr(r)) { const e = new Refused(`${what}: error ${h.code(r)}`); e.code = Number(h.code(r)); throw e; }
  return Number(r);
}

async function clever(kind, fn, fallback) {
  let h = null;
  try {
    h = await heap(kind);
    h.top = h.mark;
    const r = fn(h);
    stats.clever++;
    return r;
  } catch (e) {
    if (h && !(e instanceof Refused)) delete heaps[kind]; // a trap or a failed grow: start a fresh instance next time
    stats.why = String(e?.message || e);
  } finally {
    if (h) { h.top = h.mark; if (h.ex.memory.buffer.byteLength > KEEP) delete heaps[kind]; }
  }
  stats.fflate++;
  return fallback(await fflate());
}
// Output of unknown size: try a guess, and a bigger one while the answer is "doesn't fit" (error 1)
function growing(h, first, run) {
  for (let cap = first; ; cap *= 4) {
    try { return run(cap); } catch (e) { if (!(e instanceof Refused) || e.code !== 1 || cap > 2 ** 31) throw e; }
  }
}

// ── ZIP ──
// MS-DOS time as fflate writes it: the local date and time (1980–2099)
const dosOf = (h, t) => { const d = new Date(t); return h.ex.clever_zip_dos_pack(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()); };
// entries: { name: Uint8Array | [Uint8Array, { level = 6, mtime = now }] } (fflate's zipSync shape) → the archive in pieces.
// One entry at a time is in WebAssembly memory, so the heap stays near the size of the biggest file.
export async function zip(entries) {
  return clever('zip', h => {
    const ex = h.ex, wsn = ex.clever_zip_deflate_ws_size(), ws = workspace(h, 'deflate', wsn);
    const list = Object.entries(entries).map(([name, v]) => {
      const [data, o = {}] = v instanceof Uint8Array ? [v] : v;
      return { name: te.encode(name), data, level: o.level ?? 6, dos: dosOf(h, o.mtime ?? Date.now()) };
    });
    const n = list.length, infos = alloc(h, 128 * n), names = list.map(e => put(h, e.name)), mark = h.top, parts = [];
    let off = 0;
    for (const [i, e] of list.entries()) {
      h.top = mark;
      const src = put(h, e.data), cap = ex.clever_zip_entry_bound(BigInt(e.data.length), BigInt(e.name.length)), dst = alloc(h, cap);
      // flags 1: write any name, as fflate does (the path rule is for reading)
      const r = ok(h, ex.clever_zip_write_entry(dst, cap, src, BigInt(e.data.length), names[i], BigInt(e.name.length), e.level, e.dos, BigInt(off), 1, infos + 128 * i, 128n, ws, wsn), 'zip entry');
      parts.push(get(h, dst, r));
      off += r;
    }
    h.top = mark;
    let cap = Number(ex.clever_zip_end_bound(0n));
    for (const e of list) cap += Number(ex.clever_zip_central_bound(BigInt(e.name.length)));
    const dst = alloc(h, cap);
    let p = 0;
    for (const [i, e] of list.entries()) p += ok(h, ex.clever_zip_write_central(dst + p, BigInt(cap - p), names[i], BigInt(e.name.length), infos + 128 * i, 128n), 'zip central');
    p += ok(h, ex.clever_zip_write_end(dst + p, BigInt(cap - p), BigInt(n), BigInt(off), BigInt(p), 0, 0n), 'zip end');
    parts.push(get(h, dst, p));
    return parts;
  }, f => [f.zipSync(entries)]);
}
export async function zipSync(entries) {
  const parts = await zip(entries);
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const latin1 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
export const strFromU8 = (b, asLatin1) => asLatin1 ? latin1(b) : td.decode(b);
// The whole archive → { name: bytes } (directories too, empty), like fflate's unzipSync. Every entry's CRC-32 is checked.
export async function unzipSync(bytes) {
  return clever('zip', h => {
    const ex = h.ex, wsn = ex.clever_zip_inflate_ws_size(), ws = workspace(h, 'inflate', wsn);
    const n = BigInt(bytes.length), s = put(h, bytes), st = alloc(h, 64), info = alloc(h, 128), mark = h.top, out = {};
    const count = ok(h, ex.clever_zip_open(s, n, st, 64n), 'zip open');
    let pos = ex.clever_zip_first(st, 64n);
    for (let i = 0; i < count; i++) {
      h.top = mark;
      pos = BigInt(ok(h, ex.clever_zip_next(s, n, st, 64n, pos, 1, info, 128n), 'zip entry')); // flags 1: names are only keys here
      const iv = new BigUint64Array(ex.memory.buffer, info, 16), us = Number(iv[7]), nb = view(h, s + Number(iv[1]), iv[2]);
      const name = strFromU8(nb, !(iv[4] & 0x800n));
      const dst = alloc(h, us + 1024); // room past the end lets the inflater's fast loop run to the end
      out[name] = get(h, dst, ok(h, ex.clever_zip_extract(dst, BigInt(us + 1024), s, n, info, 128n, ws, wsn), 'zip extract'));
    }
    return out;
  }, f => f.unzipSync(bytes));
}

// Raw DEFLATE (a ZIP entry's data). opts.out: a buffer of the expected size (as fflate); without it, any size.
export async function inflateSync(raw, opts) {
  return clever('zip', h => {
    const ex = h.ex, wsn = ex.clever_zip_inflate_ws_size(), ws = workspace(h, 'inflate', wsn), s = put(h, raw), mark = h.top;
    const run = cap => { h.top = mark; const d = alloc(h, cap); return [d, ok(h, ex.clever_zip_inflate(d, BigInt(cap), s, BigInt(raw.length), ws, wsn), 'inflate')]; };
    const want = opts?.out;
    if (!want) { const [d, r] = growing(h, raw.length * 4 + 65536, run); return get(h, d, r); }
    const [d, r] = run(want.length + 1024);
    if (r > want.length) throw new Refused('inflate: longer than expected');
    want.set(view(h, d, r));
    return r === want.length ? want : want.subarray(0, r);
  }, f => f.inflateSync(raw, opts));
}

// ── gzip: every member, concatenated (as gzip -d does) ──
export async function gunzipSync(bytes) {
  return clever('zip', h => {
    const ex = h.ex, wsn = ex.clever_zip_inflate_ws_size(), ws = workspace(h, 'inflate', wsn), n = BigInt(bytes.length), s = put(h, bytes), mark = h.top;
    const hint = Number(ex.clever_gzip_isize(s, n)); // the last member's size, mod 4 GB: only a first guess
    const [d, r] = growing(h, hint + 1024, cap => { h.top = mark; const d = alloc(h, cap); return [d, ok(h, ex.clever_gunzip(d, BigInt(cap), s, n, ws, wsn), 'gunzip')]; });
    return get(h, d, r);
  }, f => f.gunzipSync(bytes));
}

// ── zlib (clever-png) ──
export async function zlibSync(data, opts) {
  const level = opts?.level ?? 6;
  return clever('png', h => {
    const ex = h.ex, wsn = ex.clever_deflate_ws_size(), ws = workspace(h, 'deflate', wsn);
    const s = put(h, data), cap = Number(ex.clever_deflate_bound(BigInt(data.length))) + 64, d = alloc(h, cap);
    return get(h, d, ok(h, ex.clever_zlib_compress(d, BigInt(cap), s, BigInt(data.length), level, ws, wsn), 'zlib'));
  }, f => f.zlibSync(data, opts));
}
export async function unzlibSync(data) {
  return clever('png', h => {
    const ex = h.ex, wsn = ex.clever_inflate_ws_size(), ws = workspace(h, 'inflate', wsn), s = put(h, data), mark = h.top;
    const [d, r] = growing(h, data.length * 8 + 65536, cap => { h.top = mark; const d = alloc(h, cap); return [d, ok(h, ex.clever_zlib_decompress(d, BigInt(cap), s, BigInt(data.length), ws, wsn), 'unzlib')]; });
    return get(h, d, r);
  }, f => f.unzlibSync(data));
}
