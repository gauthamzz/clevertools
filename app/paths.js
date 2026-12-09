// Page addresses. Pages built by seo/build.mjs (site/) carry <body data-page> and use clean addresses: /pdf/compress/.
// The plain app (app/index.html, no data-page) keeps the old #tool=… addresses, so nothing changes there.
const PAGE = document.body?.dataset.page || '';
// Built pages keep the views they don't show in <template>s, so search engines read one page, not four. Put them back for the app.
// (a view can hold another, like the recent shelf inside home, so repeat until none are left)
// (their markup comes as JSON in <script data-views>, so the page's HTML holds only its own view and one h1)
const VIEWS = (() => { try { return JSON.parse(document.querySelector('script[data-views]')?.textContent || '{}'); } catch { return {}; } })();
for (let t; (t = document.querySelector('template[data-view]'));) { if (VIEWS[t.dataset.view] != null) t.outerHTML = VIEWS[t.dataset.view]; else t.replaceWith(t.content); }
export const ROUTES = PAGE ? await fetch('/routes.json').then(r => (r.ok ? r.json() : null)).catch(() => null) : null;
export const on = !!ROUTES;
export const page = PAGE;

const byPath = new Map();
if (ROUTES) {
  for (const [id, p] of Object.entries(ROUTES.tools)) byPath.set(p, { page: 'tool', id });
  for (const [cat, p] of Object.entries(ROUTES.hubs)) byPath.set(p, { page: 'hub', id: cat });
  for (const [name, p] of Object.entries(ROUTES.pages)) byPath.set(p, { page: name });
  // Preset pages: a tool opened already set up, with its own heading (/numbers/stone-to-kg/, /photos/png-to-jpg/)
  for (const [p, x] of Object.entries(ROUTES.presets || {})) byPath.set(p, { page: 'tool', id: x.tool, preset: x });
}
export const tool = id => (ROUTES ? ROUTES.tools[id] || '/' : `#tool=${id}`);
export const hub = cat => (ROUTES ? (cat === 'all' ? '/' : ROUTES.hubs[cat] || '/') : `#cat=${cat}`);
export const named = n => (ROUTES ? ROUTES.pages[n] || '/' : `#${n}`);
// The words most people search for, when the plain name doesn't use them ("Make a PDF smaller" → "Compress a PDF"): shown under the name
export const aka = id => ROUTES?.aka?.[id] || '';
// What page an address is: { page: 'tool'|'hub'|'home'|'all'|'recent'|'help'|…, id } or null
export function parse(pathname = location.pathname) {
  const p = pathname.endsWith('/') ? pathname : `${pathname}/`;
  return byPath.get(p) || null;
}
// This page's preset ({ tool, set: { option: value }, name, sub }), or null
export const preset = (pathname = location.pathname) => parse(pathname)?.preset || null;
// An old #… address (bookmarks, shared links) → its clean address, or null if it has none
export function fromHash(hash = location.hash) {
  const h = decodeURIComponent(hash.replace(/^#/, ''));
  if (!ROUTES || !h) return null;
  if (h.startsWith('tool=')) return ROUTES.tools[h.slice(5)] || '/';
  if (h.startsWith('cat=')) return ROUTES.hubs[h.slice(4)] || '/';
  if (h === 'all') return '/all-tools/';
  if (h === 'help') return '/help/';
  if (h === 'recent') return ROUTES.pages.recent || '/';
  if (h === 'home') return '/';
  return null;
}

// Each built page has its own title, description, canonical, social tags, structured data and helpful text.
// Moving between pages inside the app, we take them from the real page, so there is one source for all of it.
const cache = new Map();
export function fetchPage(path) {
  if (!cache.has(path)) cache.set(path, fetch(path).then(r => (r.ok ? r.text() : null)).then(t => (t ? new DOMParser().parseFromString(t, 'text/html') : null)).catch(() => null));
  return cache.get(path);
}
const HEAD = ['meta[name="description"]', 'link[rel="canonical"]', 'meta[name="robots"]', 'meta[property^="og:"]', 'meta[name^="twitter:"]', 'script[type="application/ld+json"]'];
export async function swapHead(path, still) {
  const seo = document.querySelector('[data-seo]');
  if (seo) seo.hidden = true; // the last page's text must not show under this one while we fetch
  const oldLede = document.querySelector('[data-lede]'); if (oldLede && document.body.dataset.path !== path) oldLede.hidden = true;
  const doc = await fetchPage(path);
  if (!doc || !still()) return;
  document.title = doc.title;
  for (const s of HEAD) document.head.querySelectorAll(s).forEach(e => e.remove());
  const anchor = document.head.querySelector('title');
  for (const s of HEAD) doc.head.querySelectorAll(s).forEach(e => anchor.after(document.importNode(e, true)));
  const hero = doc.getElementById('hero-title'); if (hero) document.getElementById('hero-title').innerHTML = hero.innerHTML; // plain words and, on Discover, one small line
  const crumbs = document.querySelector('[data-crumbs]'), nextCrumbs = doc.querySelector('[data-crumbs]');
  if (crumbs && nextCrumbs) { crumbs.innerHTML = nextCrumbs.innerHTML; crumbs.hidden = nextCrumbs.hidden; }
  const lede = document.querySelector('[data-lede]'), nextLede = doc.querySelector('[data-lede]');
  if (lede && nextLede) { lede.textContent = nextLede.textContent; lede.hidden = nextLede.hidden; }
  const next = doc.querySelector('[data-seo]');
  if (seo && next) { seo.innerHTML = next.innerHTML; seo.hidden = false; }
  document.body.dataset.page = doc.body.dataset.page || ''; document.body.dataset.path = path;
  if (doc.body.dataset.id) document.body.dataset.id = doc.body.dataset.id; else delete document.body.dataset.id;
}
