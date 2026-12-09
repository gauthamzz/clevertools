// Check a core's wasm build against its JS build, and write app/cores/<name>.wasm.json.
//   node cores/wasmcheck.mjs <name> [--bench]
// 1. Reads the typed signatures (clvSigs) from app/cores/<name>.mjs.
// 2. Differential test: every export is called on the same random inputs through the JS build
//    and the wasm build (app/wasmcore.js); results, and whether it traps, must agree.
// 3. Writes { wasm: true, sigs } when they agree and cores/wasm-off.txt does not list the core,
//    else { wasm: false, why }. The app then loads the JS build for that core.
// --bench also times each export on large inputs, JS against wasm.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fromModule } from '../app/wasmcore.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv[2];
const bench = process.argv.includes('--bench');
const N = Number(process.env.WASMCHECK_N || 60);
const out = join(root, 'app/cores', name);
const write = obj => writeFileSync(`${out}.wasm.json`, JSON.stringify(obj) + '\n');

const src = readFileSync(`${out}.mjs`, 'utf8');
const m = src.match(/^const clvSigs = (\{[\s\S]*?\n\});/m);
if (!m) { write({ wasm: false, why: 'no signatures' }); console.log(`wasm ${name}: off (no signatures)`); process.exit(0); }
const sigs = JSON.parse(m[1].replace(/,\n\}$/, '\n}'));
const off = existsSync(join(root, 'cores/wasm-off.txt')) &&
  readFileSync(join(root, 'cores/wasm-off.txt'), 'utf8').split('\n').map(l => l.replace(/#.*/, '').trim().split(/\s+/)[0]).includes(name);

const jsMod = await import(pathToFileURL(`${out}.mjs`).href + `?t=${Date.now()}`);
const wasmMod = fromModule(new WebAssembly.Module(readFileSync(`${out}.wasm`)), sigs);
let js = jsMod.instantiate().api, wa = wasmMod.instantiate().api;

// deterministic random
let seed = 0x9e3779b9;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };
const pick = a => a[Math.floor(rnd() * a.length)];
const TEXT = 'Hello, World! 12.50,3\n"a","b"\t{"k":[1,2]}\r\n<p>x</p> café — ünï 0x1F #fff 2026-12-09 ';
function bytesArg(k) {
  const len = pick([0, 1, 2, 3, 4, 8, 16, 33, 64, 100, 257, 1000, 4096]);
  const b = new Uint8Array(len);
  const mode = k % 3;
  const enc = new TextEncoder().encode(TEXT);
  for (let i = 0; i < len; i++) b[i] = mode === 0 ? Math.floor(rnd() * 256) : mode === 1 ? enc[(i + k) % enc.length] : (rnd() < 0.5 ? 48 + Math.floor(rnd() * 10) : pick([44, 46, 10, 32, 45]));
  return b;
}
function arg(ty, k) {
  switch (ty) {
    case 'bytes': return bytesArg(k);
    case 'u8': return pick([0, 1, 2, 3, 10, 50, 100, 127, 128, 200, 255, Math.floor(rnd() * 256)]);
    case 'u32': return pick([0, 1, 2, 3, 4, 7, 8, 10, 16, 50, 100, 255, 256, 1000, 4096, Math.floor(rnd() * 5000)]);
    case 'bool': return rnd() < 0.5;
    case 'u64': return pick([0n, 1n, 2n, 10n, 99n, 100n, 1000n, 12345n, 1000000n, 2n ** 32n, 2n ** 53n, 2n ** 64n - 1n, BigInt(Math.floor(rnd() * 1e9))]);
    case 'i64': return pick([0n, 1n, -1n, 2n, -100n, 100n, 12345n, -999999n, 2n ** 40n, -(2n ** 40n), BigInt(Math.floor(rnd() * 2e9) - 1e9)]);
  }
}
const show = v => v instanceof Uint8Array ? `bytes[${v.length}]:${Buffer.from(v).toString('hex').slice(0, 80)}` : typeof v === 'bigint' ? v + 'n' : String(v);
const same = (a, b) => a instanceof Uint8Array ? b instanceof Uint8Array && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0 : a === b;
const call = (api, fn, args, isJs) => {
  try { return { v: api[fn](...args) }; } catch (e) {
    if (e?.name === 'CleverTrap' || e instanceof RangeError) { if (isJs) js = jsMod.instantiate().api; return { trap: true }; }
    throw e;
  }
};

let bad = [], calls = 0;
for (const [fn, [params]] of Object.entries(sigs)) {
  for (let k = 0; k < N; k++) {
    const args = params.map(([, ty]) => arg(ty, k));
    const a = call(js, fn, args, true), b = call(wa, fn, args, false);
    calls++;
    if (a.trap !== b.trap || (!a.trap && !same(a.v, b.v))) {
      bad.push(`${fn}(${args.map(show).join(', ')}): js=${a.trap ? 'trap' : show(a.v)} wasm=${b.trap ? 'trap' : show(b.v)}`);
      break;
    }
  }
}

if (bench) {
  const big = n => { const enc = new TextEncoder().encode(TEXT.repeat(Math.ceil(n / TEXT.length))); return enc.subarray(0, n); };
  const time = f => { let n = 1; for (;;) { const t = performance.now(); for (let i = 0; i < n; i++) f(); const dt = performance.now() - t; if (dt > 150) return dt / n; n *= 2; } };
  const rows = [];
  for (const [fn, [params]] of Object.entries(sigs)) {
    if (!params.some(p => p[1] === 'bytes')) continue;
    const args = params.map(([, ty]) => ty === 'bytes' ? big(256 * 1024) : ty === 'u8' ? 3 : ty === 'u32' ? 3 : ty === 'bool' ? true : 3n);
    let ok = true;
    try { js[fn](...args); wa[fn](...args); } catch { ok = false; }
    if (!ok) continue;
    const tj = time(() => js[fn](...args)), tw = time(() => wa[fn](...args));
    rows.push([fn, tj, tw]);
    console.log(`  ${fn.padEnd(24)} js ${tj.toFixed(3).padStart(9)} ms  wasm ${tw.toFixed(3).padStart(9)} ms  ${(tj / tw).toFixed(2)}x`);
  }
  if (rows.length) {
    const g = Math.exp(rows.reduce((s, r) => s + Math.log(r[1] / r[2]), 0) / rows.length);
    console.log(`  ${name}: geomean wasm speed-up on 256 KB inputs ${g.toFixed(2)}x over ${rows.length} exports`);
  }
}

if (bad.length) {
  write({ wasm: false, why: 'wasm and js disagree', sigs });
  console.log(`✗ wasm ${name}: off, the wasm and JS builds disagree (${bad.length} exports):\n  ` + bad.slice(0, 5).join('\n  '));
} else if (off) {
  write({ wasm: false, why: 'listed in cores/wasm-off.txt', sigs });
  console.log(`wasm ${name}: off (cores/wasm-off.txt); ${calls} differential calls agree`);
} else {
  write({ wasm: true, sigs });
  console.log(`✓ wasm ${name}: on, ${calls} differential calls agree with the JS build`);
}
