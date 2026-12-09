// Photo filters on the GPU (WebGPU). The shaders are app/cores/photo.wgsl, compiled by `clever wgsl` from the
// `par(gpu)` kernels in cores/photo.clvr; laws there check every kernel gives exactly the CPU filter's pixels.
// gpuPhoto() → null when WebGPU is missing or fails; then callers use the wasm core.
// Methods mirror the photo core and return Promise<Uint8Array> (RGBA): grayscale, sepia, invert, applyCurve,
// threshold, gradientMap, hueShift, blur, sharpen, edges, emboss, sketch, pixelate, halftone, vignette. Any GPU error or trap rejects, so callers can fall back.
const WG = 64, MAX_GROUPS = 65535, PER_DISPATCH = WG * MAX_GROUPS;
const ENTRY = { gray: 'grayK', sepia: 'sepiaK', invert: 'invertK', curve: 'curveK', lumaMap: 'lumaMapK', hue: 'hueK', boxH: 'boxHK', boxV: 'boxVK', sharp: 'sharpK',
  edges: 'edgesK', emboss: 'embossK', dodge: 'dodgeK', blockAvg: 'blockAvgK', pixel: 'pixelK', dotLim: 'dotLimK', dot: 'dotK', vignette: 'vignetteK' };

// One WebGPU device for the page; each core's shaders (app/cores/<name>.wgsl) compiled once on it.
let dev;
const gpuDevice = () => dev ??= (async () => {
  if (typeof navigator === 'undefined' || !navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;
  const lim = adapter.limits;
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize, maxBufferSize: lim.maxBufferSize } });
  device.lost.then(() => { dev = null; ready = null; qready = null; });
  return { device, lim };
})().catch(() => null);
// → (key → pipeline) for the kernels named in `entry` ({ key: 'clvrFunctionName' }), or null when any is missing.
async function kernels(name, entry) {
  const d = await gpuDevice();
  if (!d) return null;
  const L = await import('./lib.js');
  const code = await fetch(new URL(L.withV(`./cores/${name}.wgsl`, await L.buildId()), import.meta.url)).then(r => { if (!r.ok) throw new Error('no shaders'); return r.text(); });
  const module = d.device.createShaderModule({ code });
  const info = await module.getCompilationInfo?.();
  if (info?.messages?.some(m => m.type === 'error')) return null;
  const names = Object.fromEntries([...code.matchAll(/fn (clever_wgsl_(\w+?)_k\d+)\(/g)].map(m => [m[2], m[1]]));
  for (const k in entry) if (!names[entry[k]]) return null;
  const pipes = {};
  return { ...d, pipe: k => pipes[k] ??= d.device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: names[entry[k]] } }) };
}

let ready, qready;
export function gpuPhoto() {
  return ready ??= kernels('photo', ENTRY).then(k => k && makeApi(k.device, k.pipe, k.lim)).catch(() => null);
}

function makeApi(device, pipe, lim) {
  const S = GPUBufferUsage;
  const buf = (bytes, usage) => device.createBuffer({ size: Math.max(16, Math.ceil(bytes / 4) * 4), usage });
  const upload = (u32) => { const b = buf(u32.byteLength, S.STORAGE | S.COPY_DST); device.queue.writeBuffer(b, 0, u32.buffer, u32.byteOffset, u32.byteLength); return b; };
  const words = px => { if (px.byteOffset % 4) px = px.slice(); return new Uint32Array(px.buffer, px.byteOffset, px.length >> 2); };

  // One kernel over n pixels: out ← entry(inputs...). inputs: [GPUBuffer, lengthInWords]
  function encode(enc, k, out, inputs, n, trap) {
    const p = pipe(k);
    for (let base = 0; base < n; base += PER_DISPATCH) {
      const count = Math.min(PER_DISPATCH, n - base);
      const params = new Uint32Array(Math.ceil((3 + inputs.length * 2) / 4) * 4);
      params[0] = count; params[1] = base; params[2] = 0;
      inputs.forEach(([, len], i) => { params[3 + i * 2] = len; params[4 + i * 2] = 0; });
      const ub = buf(params.byteLength, S.UNIFORM | S.COPY_DST);
      device.queue.writeBuffer(ub, 0, params);
      const entries = [{ binding: 0, resource: { buffer: out } }, ...inputs.map(([b], i) => ({ binding: i + 1, resource: { buffer: b } })),
        { binding: inputs.length + 1, resource: { buffer: ub } }, { binding: inputs.length + 2, resource: { buffer: trap } }];
      const pass = enc.beginComputePass();
      pass.setPipeline(p);
      pass.setBindGroup(0, device.createBindGroup({ layout: p.getBindGroupLayout(0), entries }));
      pass.dispatchWorkgroups(Math.ceil(count / WG));
      pass.end();
    }
  }
  // Run a chain of steps on the GPU and read back the last output. steps: (enc, ctx) => outBuffer
  async function run(px, steps, outBytes = px.length) {
    if (px.length % 4 || px.length > lim.maxStorageBufferBindingSize || px.length > lim.maxBufferSize) throw new Error('too big for the GPU');
    const n = px.length >> 2;
    const src = upload(words(px));
    const trap = buf(16, S.STORAGE | S.COPY_SRC | S.COPY_DST);
    const made = [src, trap];
    const tmp = (bytes = px.length) => { const b = buf(bytes, S.STORAGE | S.COPY_SRC); made.push(b); return b; };
    const small = u32 => { const b = upload(u32); made.push(b); return [b, u32.length]; };
    const enc = device.createCommandEncoder();
    const last = steps({ enc, n, src: [src, n], tmp, small, k: (k, out, inputs, count = n) => encode(enc, k, out, inputs, count, trap) });
    const read = device.createBuffer({ size: Math.max(16, outBytes), usage: S.MAP_READ | S.COPY_DST });
    const tread = device.createBuffer({ size: 16, usage: S.MAP_READ | S.COPY_DST });
    enc.copyBufferToBuffer(last, 0, read, 0, Math.ceil(outBytes / 4) * 4);
    enc.copyBufferToBuffer(trap, 0, tread, 0, 16);
    device.queue.submit([enc.finish()]);
    try {
      await Promise.all([read.mapAsync(GPUMapMode.READ), tread.mapAsync(GPUMapMode.READ)]);
      if (new Uint32Array(tread.getMappedRange())[0] !== 0) throw new Error('GPU kernel trapped');
      return new Uint8Array(read.getMappedRange().slice(0, outBytes));
    } finally {
      for (const b of [...made, read, tread]) b.destroy();
    }
  }
  const point = (k, extra) => px => run(px, ({ src, tmp, small, k: K }) => { const o = tmp(); K(k, o, extra ? [src, small(extra)] : [src]); return o; });
  const lumaMap = (px, map768) => run(px, ({ src, tmp, small, k: K }) => { const o = tmp(); K('lumaMap', o, [src, small(map768)]); return o; });
  const boxes = (ctx, cur, w, h, r, times) => {
    const par = ctx.small(Uint32Array.of(w, r, h));
    const x = ctx.tmp(), y = ctx.tmp(); // ping-pong: two picture-sized buffers however many passes
    let a = cur;
    for (let t = 0; t < times; t++) { ctx.k('boxH', x, [a, par]); ctx.k('boxV', y, [[x, ctx.n], par]); a = [y, ctx.n]; }
    return a;
  };
  const sized = (px, w, h, steps) => w * h * 4 !== px.length || !w || !h ? Promise.reject(new Error('size')) : run(px, steps);
  // block filters: one thread per block (kernel a, into a small buffer), then one per pixel (kernel b)
  const blocks = (px, w, h, bs, a, b) => sized(px, w, h, ctx => {
    const bx = Math.ceil(w / bs), nb = bx * Math.ceil(h / bs);
    const par = ctx.small(Uint32Array.of(w, h, bs, bx)), bl = ctx.tmp(nb * 4), o = ctx.tmp();
    ctx.k(a, bl, [ctx.src, par], nb); ctx.k(b, o, [ctx.src, [bl, nb], par]); return o;
  });
  return {
    backend: 'webgpu', run,
    grayscale: point('gray'), sepia: point('sepia'), invert: point('invert'),
    applyCurve: (px, lut) => {
      if (lut.length < 256) return Promise.resolve(px.slice());
      const t = new Uint32Array(768);
      for (let i = 0; i < 768; i++) t[i] = lut.length >= 768 ? lut[i] : lut[i & 255];
      return point('curve', t)(px);
    },
    threshold: (px, th) => { const m = new Uint32Array(768); for (let y = 0; y < 256; y++) m[y * 3] = m[y * 3 + 1] = m[y * 3 + 2] = y >= th ? 255 : 0; return lumaMap(px, m); },
    // map768: the colour for each brightness, from the wasm core's gradientMap of a grey ramp (exactly its table)
    gradientMapWith: (px, map768) => lumaMap(px, map768),
    hueShift: (px, deg) => point('hue', Uint32Array.of(((deg >>> 0) % 360) * 1536 / 360 | 0))(px),
    blur: (px, w, h, r) => w * h * 4 !== px.length ? Promise.reject(new Error('size')) : r === 0 ? Promise.resolve(px.slice()) : run(px, ctx => boxes(ctx, ctx.src, w, h, Math.min(r, 400), 3)[0]),
    edges: (px, w, h) => sized(px, w, h, ctx => { const o = ctx.tmp(); ctx.k('edges', o, [ctx.src, ctx.small(Uint32Array.of(w, h))]); return o; }),
    emboss: (px, w, h) => sized(px, w, h, ctx => { const o = ctx.tmp(); ctx.k('emboss', o, [ctx.src, ctx.small(Uint32Array.of(w, h))]); return o; }),
    // pencil sketch: grey, its negative blurred three times, then colour dodge (the CPU filter's steps exactly)
    sketch: (px, w, h) => sized(px, w, h, ctx => {
      const g = ctx.tmp(), ig = ctx.tmp(), o = ctx.tmp();
      ctx.k('gray', g, [ctx.src]); ctx.k('invert', ig, [[g, ctx.n]]);
      const b = boxes(ctx, [ig, ctx.n], w, h, Math.min(Math.max(2, Math.floor(Math.min(w, h) / 150)), 400), 3);
      ctx.k('dodge', o, [[g, ctx.n], b]); return o;
    }),
    pixelate: (px, w, h, bs) => bs < 2 || bs > 4000 ? Promise.reject(new Error('cpu')) : blocks(px, w, h, bs, 'blockAvg', 'pixel'),
    halftone: (px, w, h, cell) => cell < 3 || cell > 4000 ? Promise.reject(new Error('cpu')) : blocks(px, w, h, cell, 'dotLim', 'dot'),
    // ax, ay: the photo core's vignetteAxis(w), vignetteAxis(h) as U32s
    vignetteWith: (px, w, h, s, ax, ay) => sized(px, w, h, ctx => {
      const o = ctx.tmp(); ctx.k('vignette', o, [ctx.src, ctx.small(ax), ctx.small(ay), ctx.small(Uint32Array.of(w, h, Math.min(s, 100)))]); return o;
    }),
    sharpen: (px, w, h, amount, r) => w * h * 4 !== px.length ? Promise.reject(new Error('size')) : run(px, ctx => {
      const b = boxes(ctx, ctx.src, w, h, Math.min(Math.max(r, 1), 50), 1);
      const o = ctx.tmp(); ctx.k('sharp', o, [ctx.src, b, ctx.small(Uint32Array.of(Math.min(amount, 500)))]); return o;
    }),
  };
}

// The photo core with the GPU in front: the filters above run on the GPU when there is one (same pixels,
// proven by the laws), and everything else, or any GPU failure, goes to `cpu` (lib.coreWorker('photo')).
// Arguments may be Promises (from other calls); every method returns a Promise.
const ON_GPU = new Set(['grayscale', 'sepia', 'invert', 'applyCurve', 'threshold', 'gradientMap', 'hueShift', 'blur', 'sharpen',
  'edges', 'emboss', 'sketch', 'pixelate', 'halftone', 'vignette']);
const u32s = b => new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
export function photoFast(cpu) {
  const ramp = new Uint8Array(1024);
  for (let y = 0; y < 256; y++) ramp.set([y, y, y, 255], y * 4);
  async function onGpu(g, fn, args) {
    if (fn === 'vignette') { const [px, w, h, s] = args; return g.vignetteWith(px, w, h, s, u32s(await cpu.vignetteAxis(w)), u32s(await cpu.vignetteAxis(h))); }
    if (fn !== 'gradientMap') return g[fn](...args);
    const stops = args[1];
    if (!stops || stops.length < 6) throw new Error('no-op');
    const m = await cpu.gradientMap(ramp, stops), map = new Uint32Array(768); // a grey keeps its brightness (proven), so this is the table
    for (let y = 0; y < 256; y++) { map[y * 3] = m[y * 4]; map[y * 3 + 1] = m[y * 4 + 1]; map[y * 3 + 2] = m[y * 4 + 2]; }
    return g.gradientMapWith(args[0], map);
  }
  return new Proxy({}, {
    get: (_, fn) => fn === 'then' ? undefined : async (...args) => {
      args = await Promise.all(args);
      if (ON_GPU.has(fn) && args[0]?.length >= 4 << 16) {
        const g = await gpuPhoto();
        if (g) try { return await onGpu(g, fn, args); } catch { /* fall back to wasm */ }
      }
      return cpu[fn](...args);
    },
  });
}

// ── SSIM on the GPU (cores/quality.clvr: blockK → windowK → tileK, then ssimCombine in the core) ──
// The law gpu_ssim_is_ssimStats checks this chain gives exactly ssimStats' bytes. For app/quality.js:
//   ssimGpu(a, b, ch) → { mean, worst, x, y } like its stats(), or null (no GPU, or too small) so it uses wasm.
const QENTRY = { block: 'blockK', window: 'windowK', tile: 'tileK' };
export async function ssimGpu(a, b, ch, combine) {
  const w = a.width, h = a.height;
  if (w < 8 || h < 8 || b.width !== w || b.height !== h) return null;
  const g = await (qready ??= kernels('quality', QENTRY).then(k => k && makeApi(k.device, k.pipe, k.lim)).catch(() => null));
  if (!g) return null;
  const A = new Uint8Array(a.data.buffer, a.data.byteOffset, w * h * 4), B = new Uint8Array(b.data.buffer, b.data.byteOffset, w * h * 4);
  const bw = w >> 2, bh = h >> 2, tw = Math.ceil(bw / 16), th = Math.ceil(bh / 16), nt = tw * th;
  const word = x => { const c = x.byteOffset % 4 ? x.slice() : x; return new Uint32Array(c.buffer, c.byteOffset, c.length >> 2); };
  const tiles = await g.run(A, ctx => {
    const bb = ctx.small(word(B));
    const sums = ctx.tmp(bw * bh * 16), wins = ctx.tmp((bw - 1) * (bh - 1) * 4), t = ctx.tmp(nt * 4);
    ctx.k('block', sums, [ctx.src, bb, ctx.small(Uint32Array.of(w, bw, ch))], bw * bh * 4);
    ctx.k('window', wins, [[sums, bw * bh * 4], ctx.small(Uint32Array.of(bw))], (bw - 1) * (bh - 1));
    ctx.k('tile', t, [[wins, (bw - 1) * (bh - 1)], ctx.small(Uint32Array.of(bw, bh, tw))], nt);
    return t;
  }, nt * 4);
  const o = await combine(tiles, w, h);
  const u = i => (o[i] | (o[i + 1] << 8) | (o[i + 2] << 16) | (o[i + 3] << 24)) >>> 0;
  return { mean: u(0) / 1e6, worst: u(4) / 1e6, x: u(8), y: u(12) };
}
// Ready for app/quality.js: setGpu(qualityGpu). Small pictures (under 1 MP) stay on wasm, where the GPU's round trip costs more.
export const qualityGpu = async (a, b, ch) => a.width * a.height < 1e6 ? null
  : ssimGpu(a, b, ch, async (tiles, w, h) => (await (await import('./lib.js')).core('quality')).ssimCombine(tiles, w, h));
