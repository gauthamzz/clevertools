// Loads app/registry.js and every app/jobs/*.js in Node, with just enough browser shims for the files to register.
// Nothing runs: we only read each tool's definition (name, help, words, input, options, verified, time, ...).
import { pathToFileURL } from 'node:url';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const noop = () => {};
const el = () => ({ style: {}, dataset: {}, classList: { add: noop, remove: noop, contains: () => false }, setAttribute: noop, getAttribute: () => null, appendChild: noop, append: noop, addEventListener: noop, removeEventListener: noop, querySelector: () => null, querySelectorAll: () => [], getContext: () => null });
function shim() {
  const g = globalThis;
  if (g.__chShim) return; g.__chShim = true;
  g.window = g; g.self = g;
  const store = new Map();
  g.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  g.document = { createElement: el, createElementNS: el, documentElement: { dataset: {}, classList: { add: noop, remove: noop }, style: {} }, body: el(), head: el(), addEventListener: noop, removeEventListener: noop, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
  g.customElements = { define: noop, get: () => undefined };
  g.HTMLElement = class {};
  if (!g.location) g.location = { href: 'http://localhost/', search: '', hash: '', pathname: '/', origin: 'http://localhost' };
  g.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop });
  try { if (!g.navigator) g.navigator = { userAgent: 'node', hardwareConcurrency: 4 }; } catch {}
  g.addEventListener = noop; g.removeEventListener = noop;
  g.requestAnimationFrame = f => setTimeout(f, 0);
  g.requestIdleCallback = f => setTimeout(f, 0);
}

export async function loadRegistry(root) {
  shim();
  const app = join(root, 'app');
  const reg = await import(pathToFileURL(join(app, 'registry.js')).href);
  const jobs = readdirSync(join(app, 'jobs')).filter(f => f.endsWith('.js') && f !== 'index.js').sort();
  const warn = console.warn; console.warn = noop; // "registered twice" notices are the app's business, not the build's
  const failed = [];
  for (const f of jobs) { try { await import(pathToFileURL(join(app, 'jobs', f)).href); } catch (e) { failed.push(`${f}: ${e.message}`); } }
  console.warn = warn;
  reg.sortJobs?.(); // the same order the app uses (app/jobs/index.js)
  return { CATS: reg.CATS, JOBS: reg.JOBS, failed };
}
