// CleverLang libraries from pkg.cleverlang.org, self-hosted (LLVM wasm builds and their JS wrappers, copied
// unchanged from each package's dist/; js/ for clever-passwd):
//   markdown 0.1.0  CommonMark 0.31.2 + GFM to HTML (commonmark.js's HTML)   clever-markdown.mjs, markdown(.simd).wasm
//   yaml 0.1.0      YAML ↔ JSON with js-yaml 4.1.0's results                  clever_yaml.mjs, yaml.wasm
//   passwd 0.1.0    zxcvbn 4.4.2's strength estimate, EFF passphrases       clever_passwd.mjs, passwd.wasm, passwd-lists.txt
// Each loader resolves to the library, or to null when it could not load (old browser, a failed download):
// the tools then use the library they used before (marked, js-yaml, @zxcvbn-ts, the EFF lists from the CDN).
// A failed load is remembered, so a live tool does not fetch again on every key press.
// *.wasm is served as immutable (deploy.sh), so every file is fetched with ?v=<first 10 hex of its SHA-256>:
// after replacing a file, put its new hash here (shasum -a 256 app/clever/<file>).
import { lazy } from '../lib.js';

const V = {
  'markdown.wasm': '7e99b0be0e', 'markdown.simd.wasm': 'd0cad9c63d', 'yaml.wasm': '32d0105c0f',
  'passwd.wasm': '9cc3151de1', 'passwd-lists.txt': '95517f83b5',
};
const fetchOk = async f => {
  const r = await fetch(new URL(`./${f}?v=${V[f]}`, import.meta.url));
  if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
  return r;
};
const compile = async f => WebAssembly.compile(await (await fetchOk(f)).arrayBuffer());
const once = (name, fn) => lazy(`clever:${name}`, () => fn().catch(e => { console.info(`clever ${name}: not loaded (${e?.message || e}); using the previous library`); return null; }));
// Run fn(lib), or give undefined when the library is missing or fails (the caller then uses the old one)
export const tryLib = (name, lib, fn) => {
  if (!lib) return undefined;
  try { return fn(lib); } catch (e) { console.info(`clever ${name}: ${e?.message || e}; using the previous library`); return undefined; }
};

// { toHtml(text, { gfm, safe, breaks }), outline(text) }. The SIMD build where the browser has wasm SIMD.
export const markdown = () => once('markdown', async () => {
  const [{ loadMarkdown }, mod] = await Promise.all([import('./clever-markdown.mjs'),
    compile('markdown.simd.wasm').catch(() => compile('markdown.wasm'))]);
  return loadMarkdown(mod);
});

// { toJson, toYaml, validate, tidy, load, dump } (README of clever-yaml)
export const yaml = () => once('yaml', async () => {
  const [{ createYaml }, mod] = await Promise.all([import('./clever_yaml.mjs'), compile('yaml.wasm')]);
  return createYaml(mod);
});

// { estimate(password, userInputs) } → zxcvbn 4.4.2's result object. The word lists come as text (349 KB with
// brotli, smaller than the prebuilt trie) and the trie is built here (about 30 ms).
export const passwd = () => once('passwd', async () => {
  const [{ createPasswd }, wasm, lists] = await Promise.all([import('./clever_passwd.mjs'), compile('passwd.wasm'),
    fetchOk('passwd-lists.txt').then(r => r.arrayBuffer())]);
  return createPasswd({ wasm, lists: new Uint8Array(lists) });
});

// EFF passphrases alone: the same wasm, without the strength estimator's word lists (no 349 KB download).
// passphrase({ words, list: 'large' | 'short', sep: one character or '', caps, digit }) → string.
// Random bytes from crypto.getRandomValues; rejection sampling in the core (proven: no modulo bias).
export const passphrases = () => once('passphrase', async () => {
  const ex = (await WebAssembly.instantiate(await compile('passwd.wasm'), {})).exports;
  const out = Math.ceil(Number(ex.__heap_base.value) / 16) * 16, rnd = out + 1024, end = rnd + 1024;
  const need = Math.ceil(end / 65536) - ex.memory.buffer.byteLength / 65536;
  if (need > 0) ex.memory.grow(need);
  return {
    passphrase({ words = 5, list = 'large', sep = '-', caps = false, digit = false } = {}) {
      const sepCode = sep === '' ? 256 : sep.charCodeAt(0);
      if (sep.length > 1 || sepCode > 256) throw new Error('the separator is one byte or none');
      if (!(words >= 1 && words <= 64)) throw new Error('1 to 64 words');
      const bound = Number(ex.clever_passwd_passphrase_bound(words));
      if (bound > 1024) throw new Error('too many words');
      for (let tries = 0; tries < 8; tries++) {
        const r8 = crypto.getRandomValues(new Uint8Array(Math.min(1024, words * 4 + 32)));
        new Uint8Array(ex.memory.buffer, rnd, r8.length).set(r8);
        const r = BigInt.asUintN(64, ex.clever_passwd_passphrase(out, 1024n, rnd, BigInt(r8.length), words,
          list === 'short' ? 1 : 0, sepCode, (caps ? 1 : 0) | (digit ? 2 : 0)));
        if (r < (1n << 63n)) return new TextDecoder().decode(new Uint8Array(ex.memory.buffer, out, Number(r)));
        if ((r & 0xffn) !== 6n) throw new Error(`error ${r & 0xffn}`);
      }
      throw new Error('the random source kept running out');
    },
  };
});
