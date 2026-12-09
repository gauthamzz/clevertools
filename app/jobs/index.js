// Loads the tools. Each category file registers its tools with app/registry.js.
// A broken category never takes the others down: it is skipped and reported in the console.
// Pages don't load all of them up front (about 1 MB): a tool's page loads only its own file (where.js says which),
// lists use the small manifest (manifest.js: names, help, search words), and the rest load when the page is idle.
// manifest.js and where.js are made by make-manifest.mjs.
import { JOBS, CATS, sortJobs } from '../registry.js';
import { FILES, WHERE } from './where.js';
export { WHERE };
const loaded = new Map(); // file → Promise
const report = (f, e) => { if (!/Failed to fetch|404|Importing a module script failed/.test(String(e))) console.error(`Tools in jobs/${f}.js failed to load:`, e); };
export function loadFile(f) {
  if (!loaded.has(f)) loaded.set(f, import(`./${f}.js`).then(() => true, e => { report(f, e); loaded.delete(f); return false; }));
  return loaded.get(f);
}
let all = null;
export function loadAll() {
  return all ??= Promise.all(FILES.map(loadFile)).then(() => { sortJobs(); });
}
export const allLoaded = () => !!all && FILES.every(f => loaded.has(f));
// The full definition of one tool (its file loaded), or null if no file has it.
export async function ensureJob(id) {
  const j = JOBS.get(id);
  if (j && !j.$stub) return j;
  const w = WHERE[id];
  if (w) await loadFile(FILES[w[0]]);
  const k = JOBS.get(id);
  if (k && !k.$stub) return k;
  await loadAll(); // a tool the lists don't know yet (where.js out of date): it is in one of the files
  const x = JOBS.get(id);
  return x && !x.$stub ? x : null;
}
// Every tool as a list entry (manifest.js), until its file loads and register() puts the real one in its place.
let listed = null;
export function loadList() {
  return listed ??= import('./manifest.js').then(({ TOOLS }) => {
    for (const [f, id, cat, name, help, words, glyph, draw, time, isNew, live, [type, kinds, multiple]] of TOOLS) {
      if (JOBS.has(id) || !CATS[cat]) continue;
      JOBS.set(id, { $stub: true, $file: FILES[f], id, cat, name, help, words, ...(glyph ? { glyph } : {}), ...(draw ? { draw } : {}), time, ...(isNew ? { isNew: true } : {}), ...(live ? { live: true } : {}),
        input: { type, ...(kinds ? { kinds: kinds.split(' ') } : {}), ...(multiple ? { multiple: true } : {}) }, options: [], auto: true });
    }
    sortJobs();
  });
}
// How many tools of each kind (for the side bar), without loading them.
export function counts() { const c = {}; for (const [, k] of Object.values(WHERE)) c[k] = (c[k] || 0) + 1; return c; }
