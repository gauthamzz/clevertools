// clever-pdf 0.1.1 (CleverLang, LLVM wasm build of dist/clever_pdf.wasm): PDF structure work in place of pdf-lib.
// Reads (strict parser, xref and object streams, incremental updates, recovery, RC4/AES decryption) and writes fresh files:
// pages picked, reordered, duplicated or turned from one or more PDFs, metadata stripped, passwords taken off or put on
// (AES-256). It never draws: pdf-lib still makes and writes on pages, pdf.js still draws them.
// Every call either returns its result or throws CleverPdfError; callers fall back to pdf-lib on any CleverPdfError
// except a wrong or missing password (code 35), so a PDF this parser rejects still works as before.
// Nothing here touches the DOM, so it also runs in workers and in node (pass the wasm bytes to cleverPdf()).
import { fromModule } from '../wasmcore.js';

// Bump with the wasm (first 8 hex of its SHA-256): *.wasm is served immutable, so the address must change with it.
export const VERSION = '0.1.1-88d5d0af';

export class CleverPdfError extends Error {
  constructor(code, reason) { super(`clever pdf: ${code ? `error ${code} ` : ''}${reason}`); this.name = 'CleverPdfError'; this.code = code; }
}
// Error codes (README): 30 not a PDF, 31 no xref and no objects, 32 no catalog, 33 bad page tree, 34 filter,
// 35 password required or incorrect, 36 unsupported encryption, 37 argument out of range, 38 too large, 39 malformed object.
export const PASSWORD = 35;

// Write flags: 1 object streams + xref stream (ignored when encrypting), 2 Flate unfiltered streams,
// 4 strip metadata (Info and XMP), 8 keep the first document's other catalog entries when assembling (outlines, forms…).
export const OBJSTM = 1, FLATE = 2, STRIP = 4, KEEP = 8;

const B = 'bytes', U = 'u32';
const SIGS = {
  pdf_page_count: [[['src', B], ['pw', B]], 'u64'],
  pdf_info: [[['src', B], ['pw', B]], B],
  pdf_fonts: [[['src', B], ['pw', B]], B],
  pdf_attachments: [[['src', B], ['pw', B]], B],
  pdf_attachment: [[['src', B], ['pw', B], ['index', U]], B],
  pdf_xmp: [[['src', B], ['pw', B]], B],
  pdf_rewrite: [[['src', B], ['pw', B], ['flags', U]], B],
  pdf_assemble: [[['srcs', B], ['lens', B], ['spec', B], ['pw', B], ['flags', U]], B],
  pdf_encrypt: [[['src', B], ['pw', B], ['user', B], ['owner', B], ['p', U], ['seed', B], ['flags', U]], B],
};

const te = new TextEncoder(), td = new TextDecoder();
const str = s => te.encode(String(s ?? ''));
const u8 = x => x instanceof Uint8Array ? x : new Uint8Array(x);
const u32s = a => new Uint8Array(Uint32Array.from(a).buffer);

// A Bytes result: a PDF (%PDF-), JSON, raw data, or an error "!<code> <reason>".
function check(b) {
  if (b.length && b[0] === 33) { const m = td.decode(b.subarray(0, 200)).match(/^!(\d+)\s*(.*)/s); throw new CleverPdfError(m ? +m[1] : -1, m ? m[2] : 'error'); }
  return b;
}

function wrap(api) {
  // Any other failure (a trap, running out of memory) is a CleverPdfError too, so callers can fall back.
  const call = (name, ...args) => {
    try { return api[name](...args); }
    catch (e) { throw e instanceof CleverPdfError ? e : new CleverPdfError(-1, e?.message || String(e)); }
  };
  const json = b => JSON.parse(td.decode(check(b)));
  return {
    pageCount(src, pw = '') {
      const r = call('pdf_page_count', u8(src), str(pw));
      if (r > 0xFFFFFFFFFFFFFF00n) throw new CleverPdfError(Number(2n ** 64n - r), 'cannot read this PDF');
      return Number(r);
    },
    /** { pages, version, encrypted, recovered, objects, xmp, info: { Title, Author, … }, boxes: [{ media, crop, rotate }] } */
    info: (src, pw = '') => json(call('pdf_info', u8(src), str(pw))),
    /** [{ name, type, embedded, pages: [1-based] }] */
    fonts: (src, pw = '') => json(call('pdf_fonts', u8(src), str(pw))),
    /** [{ name, file, desc, mime, size, page }] */
    attachments: (src, pw = '') => json(call('pdf_attachments', u8(src), str(pw))),
    attachment: (src, index, pw = '') => check(call('pdf_attachment', u8(src), str(pw), index)),
    xmp: (src, pw = '') => check(call('pdf_xmp', u8(src), str(pw))),
    /** Load and save: decrypted when it was encrypted (with `pw`), metadata stripped with STRIP. */
    rewrite: (src, flags = OBJSTM, pw = '') => check(call('pdf_rewrite', u8(src), str(pw), flags)),
    /** A new PDF from pages of `docs`: spec = [[doc from 1, page from 0, extra turn in degrees], …]. */
    assemble(docs, spec, flags = OBJSTM, pw = '') {
      docs = docs.map(u8);
      const all = new Uint8Array(docs.reduce((n, d) => n + d.length, 0));
      let o = 0; for (const d of docs) { all.set(d, o); o += d.length; }
      return check(call('pdf_assemble', all, u32s(docs.map(d => d.length)), u32s(spec.flat()), str(pw), flags));
    },
    /** Saved with AES-256 (R6). p: permission bits as unsigned (0xFFFFFFFC = everything). pw: the source's own password. */
    encrypt(src, user, owner, p = 0xFFFFFFFC, flags = 0, pw = '') {
      const seed = crypto.getRandomValues(new Uint8Array(32));
      return check(call('pdf_encrypt', u8(src), str(pw), str(user), str(owner), p >>> 0, seed, flags));
    },
  };
}

let ready = null;
/** The API, loaded once. In the browser it fetches pdf.wasm next to this file; `wasmBytes` loads it from bytes (node, tests).
 *  Rejects with CleverPdfError (code 0) when WebAssembly or the file is not there. */
export function cleverPdf(wasmBytes) {
  if (wasmBytes) return Promise.resolve(wrap(fromModule(new WebAssembly.Module(wasmBytes), SIGS).instantiate().api));
  return ready ??= (async () => {
    if (typeof WebAssembly !== 'object') throw new CleverPdfError(0, 'no WebAssembly');
    const u = new URL(`./pdf.wasm?v=${VERSION}`, import.meta.url);
    let module;
    try { module = await WebAssembly.compileStreaming(fetch(u)); }
    catch { const r = await fetch(u); if (!r.ok) throw new CleverPdfError(0, `pdf.wasm: HTTP ${r.status}`); module = await WebAssembly.compile(await r.arrayBuffer()); }
    const names = new Set(WebAssembly.Module.exports(module).map(e => e.name));
    if (!Object.keys(SIGS).every(n => names.has(n))) throw new CleverPdfError(0, 'pdf.wasm lacks an export');
    return wrap(fromModule(module, SIGS).instantiate().api);
  })().catch(e => { ready = null; throw e instanceof CleverPdfError ? e : new CleverPdfError(0, e?.message || String(e)); });
}

// Permission bits of the standard security handler (ISO 32000 table 22): bits 7-8 and 13-32 are always set.
export function permissions({ print = false, printHigh = print, modify = false, copy = false, annotate = false, fillForms = false, accessibility = false, assemble = false } = {}) {
  let p = 0xFFFFF0C0;
  if (print) p |= 1 << 2;
  if (modify) p |= 1 << 3;
  if (copy) p |= 1 << 4;
  if (annotate) p |= 1 << 5;
  if (fillForms) p |= 1 << 8;
  if (accessibility) p |= 1 << 9;
  if (assemble) p |= 1 << 10;
  if (print && printHigh) p |= 1 << 11;
  return p >>> 0;
}
