// Loads every category of tools. Each file registers its tools with app/registry.js.
// A broken category never takes the others down: it is skipped and reported in the console.
const FILES = ['pdf', 'photo', 'text', 'data', 'dev', 'design', 'calc', 'money', 'files', 'safety', 'media', 'social'];
export async function loadAll() {
  const res = await Promise.allSettled(FILES.map(f => import(`./${f}.js`)));
  res.forEach((r, i) => { if (r.status === 'rejected' && !/Failed to fetch|404|Importing a module script failed/.test(String(r.reason))) console.error(`Tools in jobs/${FILES[i]}.js failed to load:`, r.reason); });
}
