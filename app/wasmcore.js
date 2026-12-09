// Run a CleverLang core as WebAssembly with the same typed API as `clever js` output.
//   cores/build.sh writes app/cores/<name>.wasm (`clever wasm --via-c` through clang -O3 -msimd128, else `--direct`)
//   and app/cores/<name>.wasm.json ({ sigs, wasm: true|false }) next to app/cores/<name>.mjs.
// ABI (SPEC-v3 §11.2 / tools/wasm_run.mjs): U8/U32/Bool are i32, U64/I64 are i64 (BigInt),
// `&Bytes` is (ptr i32, len i64), a Bytes result is a handle read with clv_bytes_data/len and
// released with clv_drop. Typed results match the JS build: U8/U32 → number, U64/I64 → BigInt,
// Bool → boolean, Bytes → Uint8Array (a copy).
// Nothing here touches the DOM, so it also runs in workers and in node.

export class CleverTrap extends Error {
  constructor(reason) { super(`trap: ${reason}`); this.name = 'CleverTrap'; this.reason = reason; }
}

const toU32 = x => typeof x === 'bigint' ? Number(BigInt.asUintN(32, x)) : x >>> 0;
const toU8 = x => (typeof x === 'bigint' ? Number(BigInt.asUintN(8, x)) : x) & 0xff;
const toI64 = x => typeof x === 'bigint' ? x : BigInt(x); // like the JS build: a fraction throws

// One typed-API function for export `name` with signature [[[pname, ty], ...], ret].
function method(st, name, [params, ret]) {
  const n = params.length;
  const tys = params.map(p => p[1]);
  return function (...args) {
    const ex = st.ex;
    const f = ex[name];
    const wargs = [];
    const handles = [];
    try {
      for (let i = 0; i < n; i++) {
        const ty = tys[i], x = args[i];
        if (ty === 'bytes') {
          const len = x.length;
          const h = ex.clv_bytes_new(BigInt(len));
          handles.push(h);
          const d = ex.clv_bytes_data(h);
          if (len) new Uint8Array(ex.memory.buffer, d, len).set(x);
          wargs.push(d, BigInt(len));
        } else if (ty === 'u32') wargs.push(toU32(x));
        else if (ty === 'u8') wargs.push(toU8(x));
        else if (ty === 'bool') wargs.push(x ? 1 : 0);
        else if (ty === 'u64' || ty === 'i64') wargs.push(toI64(x));
        else throw new Error(`clever wasm: parameter type ${ty}`);
      }
      const r = f(...wargs);
      switch (ret) {
        case 'u32': case 'u8': return r >>> 0;
        case 'bool': return r !== 0;
        case 'u64': return BigInt.asUintN(64, r);
        case 'i64': return r;
        case 'bytes': {
          const len = Number(ex.clv_bytes_len(r));
          const out = len ? new Uint8Array(ex.memory.buffer, ex.clv_bytes_data(r), len).slice() : new Uint8Array(0);
          ex.clv_drop(r);
          return out;
        }
        default: return r;
      }
    } catch (e) {
      if (e instanceof WebAssembly.RuntimeError) {
        st.reset(); // a trap leaves the heap and stack pointer behind; start a fresh instance
        throw new CleverTrap(/unreachable/.test(e.message) ? 'a checked operation failed' : e.message);
      }
      throw e;
    } finally {
      if (!st.dead) for (const h of handles) ex.clv_drop(h);
      st.dead = false;
    }
  };
}

/** A module object shaped like the `clever js` output: `{ instantiate() → { exports, memory, api } }`. */
export function fromModule(module, sigs) {
  return {
    backend: 'wasm',
    instantiate() {
      const st = { ex: null, dead: false };
      st.reset = () => { st.ex = new WebAssembly.Instance(module, {}).exports; st.dead = true; };
      st.ex = new WebAssembly.Instance(module, {}).exports;
      const api = {};
      for (const [name, sig] of Object.entries(sigs)) api[name] = method(st, name, sig);
      return { get exports() { return st.ex; }, get memory() { return st.ex.memory; }, api };
    },
  };
}

/** Load `<base>.wasm.json` and `<base>.wasm` (build id v); resolves null when wasm is off or missing for this core. */
// v: the build id (lib.buildId), added as ?v= so a browser never mixes an old cached build with a new one.
export async function load(base, v = '') {
  if (typeof WebAssembly !== 'object') return null;
  const q = v ? `?v=${encodeURIComponent(v)}` : '';
  const meta = await fetch(`${base}.wasm.json${q}`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!meta?.wasm) return null;
  const res = fetch(`${base}.wasm${q}`);
  let module;
  try { module = await WebAssembly.compileStreaming(res); }
  catch { const r = await fetch(`${base}.wasm${q}`); if (!r.ok) return null; module = await WebAssembly.compile(await r.arrayBuffer()); }
  // A core needs the bytes runtime (clv_bytes_new/data/len, clv_drop) to take or give Bytes. cores/build.sh always
  // keeps it in; a wasm built some other way may lack it, and then the JS build is used rather than crashing.
  const names = new Set(WebAssembly.Module.exports(module).map(e => e.name));
  const usesBytes = Object.values(meta.sigs).some(([ps, r]) => r === 'bytes' || ps.some(p => p[1] === 'bytes'));
  if (usesBytes && !['clv_bytes_new', 'clv_bytes_data', 'clv_bytes_len', 'clv_drop'].every(n => names.has(n))) return null;
  if (!Object.keys(meta.sigs).every(n => names.has(n))) return null;
  return fromModule(module, meta.sigs);
}
