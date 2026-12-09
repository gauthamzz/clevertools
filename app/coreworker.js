// A worker that runs one CleverLang core (wasm when built, else the JS build), so long jobs never freeze the page.
// Started by lib.coreWorker(name): new Worker('coreworker.js?core=<name>', { type: 'module' }).
// Messages: { id, fn, args } → { id, v } or { id, err }. Results that are bytes are transferred, not copied.
// Special calls: fn '$sha256File' / '$md5File' / '$crc32File' with args [File|Blob] stream it here in 4 MB pieces
// and post { id, progress } along the way.
const params = new URL(self.location.href).searchParams;
const name = params.get('core'), v = params.get('v') || ''; // v: the build id, so nothing here comes from a stale cache
const withV = u => v ? `${u}${u.includes('?') ? '&' : '?'}v=${encodeURIComponent(v)}` : u;
const ready = (async () => {
  const { load } = await import(withV('./wasmcore.js'));
  const base = new URL(`./cores/${name}`, import.meta.url).href;
  const m = (await load(base, v).catch(() => null)) ?? await import(withV(`./cores/${name}.mjs`));
  return m.instantiate().api;
})();

const CHUNK = 4 << 20;
async function streamHash(api, file, start, feed, done, id) {
  let ctx = api[start]();
  for (let off = 0; off < file.size || off === 0; off += CHUNK) {
    ctx = api[feed](ctx, new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer()));
    self.postMessage({ id, progress: Math.min(1, (off + CHUNK) / Math.max(1, file.size)) });
    if (file.size === 0) break;
  }
  return api[done](ctx);
}

// CRC-32 of a File or Blob, 4 MB at a time (files core: crc32More), so a big file is never in memory at once.
async function streamCrc(api, file, id) {
  let crc = 0;
  for (let off = 0; off < file.size; off += CHUNK) {
    crc = api.crc32More(crc, new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer()));
    if (file.size > CHUNK) self.postMessage({ id, progress: Math.min(1, (off + CHUNK) / file.size) });
  }
  return crc >>> 0;
}

self.onmessage = async ({ data: { id, fn, args } }) => {
  try {
    const api = await ready;
    let v;
    if (fn === '$sha256File') v = await streamHash(api, args[0], 'sha256Start', 'sha256Feed', 'sha256Done', id);
    else if (fn === '$md5File') v = await streamHash(api, args[0], 'md5Start', 'md5Feed', 'md5Done', id);
    else if (fn === '$crc32File') v = await streamCrc(api, args[0], id);
    else if (typeof api[fn] !== 'function') throw new Error(`No ${fn} in the ${name} core`);
    else v = api[fn](...args);
    self.postMessage({ id, v }, v instanceof Uint8Array ? [v.buffer] : []);
  } catch (e) {
    self.postMessage({ id, err: { message: e?.message || String(e), name: e?.name } });
  }
};
