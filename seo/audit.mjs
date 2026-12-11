#!/usr/bin/env node
// CleverTools SEO audit: crawls the built site WITHOUT JavaScript (as Bing, AI search and link previews see it) and scores
// 11 categories from research/seo.md section 5. Run the build first, and serve site/ (python3 -m http.server 4792 -d site).
//   node seo/audit.mjs [--base http://localhost:4792] [--max 2000] [--json] [--min 80] [--quiet]
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SEO, SITE, config } from './lib/site.mjs';
import * as H from './lib/html.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const flag = k => process.argv.includes(`--${k}`);
const BASE = (arg('base', `http://localhost:${config.devPort || 4792}`)).replace(/\/$/, '');
const MAX = +arg('max', 2000);
const toBase = u => u.startsWith(SITE) ? BASE + u.slice(SITE.length) : u;
const toSite = u => u.startsWith(BASE) ? SITE + u.slice(BASE.length) : u;
const BUDGET = { tool: 60e3, hub: 120e3, home: 120e3, all: 250e3, help: 60e3, '404': 60e3, info: 60e3, family: 60e3 };

async function get(url, opts = {}) {
  try {
    const r = await fetch(url, { redirect: 'manual', ...opts });
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, headers: Object.fromEntries(r.headers), body: buf, text: buf.toString('utf8'), location: r.headers.get('location') };
  } catch (e) { return { status: 0, error: e.message, headers: {}, body: Buffer.alloc(0), text: '' }; }
}

// ── Crawl ──
const pages = new Map(); // path → { status, html, ... }
const linkedFrom = new Map(); // path → Set(from paths)
const out = new Map(); // path → Set(linked paths)
const sitemapUrls = new Set();
const probe = await get(BASE + '/');
if (!probe.status) { console.error(`Nothing is serving ${BASE}. Run: node seo/build.mjs && python3 -m http.server ${config.devPort || 4792} -d ${config.out || 'site'}`); process.exit(2); }

const robots = await get(BASE + '/robots.txt');
const smIndex = await get(BASE + '/sitemap.xml');
const smChildren = [];
const locs = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
if (smIndex.status === 200) {
  if (/<sitemapindex/.test(smIndex.text)) for (const u of locs(smIndex.text)) { const c = await get(toBase(u)); smChildren.push({ url: u, ...c }); for (const x of locs(c.text)) sitemapUrls.add(x); }
  else for (const x of locs(smIndex.text)) sitemapUrls.add(x);
}
const queue = ['/'];
for (const u of sitemapUrls) { const p = new URL(toBase(u)).pathname; if (!queue.includes(p)) queue.push(p); }
const seen = new Set(queue);
async function visit(path) {
  const r = await get(BASE + path);
  const page = { path, status: r.status, location: r.location, html: r.status === 200 ? r.text : '', bytes: r.body.length, ctype: r.headers['content-type'] || '' };
  pages.set(path, page);
  if (r.status !== 200 || !/html/.test(page.ctype)) return;
  for (const l of H.links(page.html)) {
    if (!l.href) continue;
    let u; try { u = new URL(l.href, BASE + path); } catch { continue; }
    if (u.origin !== BASE || /\.(xml|txt|json|png|jpe?g|webp|svg|ico|js|css|pdf|webmanifest)$/i.test(u.pathname)) continue;
    const p = u.pathname;
    if (p !== path) { (linkedFrom.get(p) || linkedFrom.set(p, new Set()).get(p)).add(path); }
    (out.get(path) || out.set(path, new Set()).get(path)).add(p);
    if (!seen.has(p) && seen.size < MAX) { seen.add(p); queue.push(p); }
  }
}
while (queue.length) await Promise.all(queue.splice(0, 16).map(visit));
// clicks from home, by plain links only
const depth = new Map([['/', 0]]);
for (let front = ['/']; front.length;) { const next = []; for (const p of front) for (const q of out.get(p) || []) if (!depth.has(q)) { depth.set(q, depth.get(p) + 1); next.push(q); } front = next; }

// ── Facts per page ──
const info = [];
for (const p of pages.values()) {
  if (p.status !== 200 || !p.html) continue;
  const html = p.html, hd = H.head(html);
  const body = (html.match(/<body\b([^>]*)>/i) || [])[1] || '';
  const type = H.attrs(body)['data-page'] || (p.path === '/' ? 'home' : 'other');
  const canon = H.rawTags(hd, 'link').filter(l => (l.rel || '').split(/\s+/).includes('canonical')).map(l => l.href);
  const robotsMeta = H.meta(hd, 'name', 'robots') || '';
  const main = H.element(html, /<main\b[^>]*>/i);
  // the page's own words: main, without the shared chip bar and tool cards
  const ownMain = main.replace(/<ul class="chips[^"]*"[\s\S]*?<\/ul>/gi, ' ').replace(/<a class="card[\s\S]*?<\/a>/gi, ' ').replace(/<a class="btn[\s\S]*?<\/a>/gi, ' ');
  const seo = H.element(html, /<div data-seo\b[^>]*>/i);
  info.push({
    ...p, type, canon, robotsMeta, index: !/noindex/i.test(robotsMeta) && type !== '404' && type !== 'legacy',
    title: H.title(hd), desc: H.meta(hd, 'name', 'description'), lang: (html.match(/<html\b[^>]*\blang="([^"]*)"/i) || [])[1],
    keywords: H.meta(hd, 'name', 'keywords') != null,
    h: H.headings(main || html), main, ownText: H.text(ownMain), seoHtml: seo,
    links: H.links(html), ld: H.jsonld(html), og: Object.fromEntries(H.rawTags(hd, 'meta').filter(m => m.property?.startsWith('og:') || m.name?.startsWith('twitter:')).map(m => [m.property || m.name, m.content])),
    imgs: H.tags(html, 'img'), headTags: hd,
  });
}
const byPath = new Map(info.map(x => [x.path, x]));
const indexable = info.filter(x => x.index);

// ── Checks ──
const W = { crawl: 12, index: 12, titles: 10, content: 14, unique: 10, links: 10, schema: 8, social: 5, files: 8, perf: 7, a11y: 4 };
const NAMES = { crawl: 'Crawlability and URLs', index: 'Indexability and canonicals', titles: 'Titles and descriptions', content: 'Headings and helpful content', unique: 'Uniqueness', links: 'Internal linking', schema: 'Structured data', social: 'Social cards', files: 'Sitemaps, robots, site files', perf: 'Performance budget', a11y: 'Accessibility and semantics' };
const results = Object.fromEntries(Object.keys(W).map(k => [k, new Map()])); // cat → check → { pass, fail, examples }
function check(cat, name, pass, url = '', w = 1) {
  const m = results[cat]; const r = m.get(name) || m.set(name, { pass: 0, fail: 0, w, examples: [] }).get(name);
  if (pass) r.pass++; else { r.fail++; if (r.examples.length < 10 && url) r.examples.push(url); }
}
const abs = p => `${SITE}${p}`;

// 1. Crawl
for (const p of pages.values()) {
  check('crawl', 'linked or sitemapped page returns 200', p.status === 200, p.path, 3);
  check('crawl', 'URL lowercase, hyphens, no underscore', p.path === p.path.toLowerCase() && !/_/.test(p.path.replace(/\/404\.html$/, '')), p.path);
}
const nf = await get(BASE + '/this-page-does-not-exist/');
check('crawl', 'unknown path returns 404 with a body', nf.status === 404 && nf.body.length > 100, '/this-page-does-not-exist/', 2);
const ns = await get(BASE + '/pdf');
check('crawl', 'no-slash form 301s to slash', ns.status === 301 && /\/pdf\/$/.test(ns.location || ''), '/pdf', 1);
check('crawl', 'root is a real page, not a directory listing', probe.status === 200 && !/Directory listing for/i.test(probe.text), '/', 2);
for (const x of info) {
  check('crawl', 'no #tool= / #cat= / /app/# links', !x.links.some(l => /#(tool|cat)=|\/app\/#/.test(l.href || '')), x.path, 2);
  if (x.index) check('crawl', 'indexable page within 3 clicks of home', (depth.get(x.path) ?? 99) <= 3, x.path, 1);
}
const app = await get(BASE + '/app/');
check('crawl', '/app/ has canonical to home', new RegExp(`rel="canonical" href="${SITE}/"`).test(app.text), '/app/', 1);

// 2. Index
for (const x of info) {
  if (x.type === '404') { check('index', '404 page is noindex', /noindex/.test(x.robotsMeta), x.path); continue; }
  check('index', 'exactly one canonical', x.canon.length === 1, x.path, 2);
  const c = x.canon[0] || '';
  check('index', 'canonical absolute on config.site', c.startsWith(SITE + '/'), x.path);
  if (x.type !== 'legacy') check('index', 'canonical is the page itself', c === abs(x.path), x.path, 2);
  const t = byPath.get(c.replace(SITE, ''));
  if (x.index || x.type === 'legacy') check('index', 'canonical target is 200 and indexable', !!t && t.index, x.path);
  check('index', 'html lang set', !!x.lang, x.path);
  check('index', 'no meta keywords', !x.keywords, x.path);
}
for (const u of sitemapUrls) { const x = byPath.get(new URL(toBase(u)).pathname); check('index', 'sitemap URL is not noindex', !!x && x.index, u, 2); }

// 3. Titles
const count = (xs, f) => { const m = new Map(); for (const x of xs) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
const tCount = count(indexable, x => x.title), dCount = count(indexable, x => x.desc);
for (const x of indexable) {
  const t = x.title || '', d = x.desc || '';
  check('titles', 'title present', !!t, x.path, 2);
  check('titles', 'title 30-65 chars', t.length >= 30 && t.length <= 65, x.path);
  check('titles', 'title ends with | CleverTools', /\| CleverTools$/.test(t) || x.type === 'home', x.path);
  check('titles', 'description 110-160 chars', d.length >= 110 && d.length <= 160, x.path);
  check('titles', 'title unique', tCount.get(t) === 1, x.path, 2);
  check('titles', 'description unique', dCount.get(d) === 1, x.path, 2);
  const wc = count(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3), w => w);
  check('titles', 'no word 3+ times in title', ![...wc.values()].some(n => n >= 3), x.path);
  check('titles', 'no ALL CAPS or hype words', !/\b(best|#1|ultimate|top-rated)\b/i.test(t) && !/\b[A-Z]{6,}\b/.test(t.replace(/CleverTools/g, '')), x.path);
  // the words people search for: a tool's title must share a word with its address (/pdf/compress/ → "Compress a PDF…")
  if (x.type === 'tool') { const sw = x.path.split('/').filter(Boolean).join('-').split('-').filter(w => w.length > 2 || (w.length === 2 && !['to', 'of', 'in', 'on', 'or', 'an', 'by', 'at', 'up', 'it', 'is', 'my'].includes(w))); check('titles', 'tool title contains a word from its address (the search phrase)', sw.some(w => t.toLowerCase().includes(w)), x.path, 2); }
  check('titles', 'product names keep their capitals (PDF, JPG, HEIC, MP3…)', !/\b(pdf|pdfs|jpg|jpeg|png|heic|mp3|mp4|csv|bmi|qr|gif|zip)\b/.test(`${t} ${d}`.replace(/https?:\S+|\.[a-z0-9]+\b/g, '')), x.path);
  check('titles', 'description is full sentences (starts with a capital, ends with a full stop)', /^[A-Z0-9“"]/.test(d) && /[.!?]$/.test(d), x.path);
  if (/id="seo-private"/.test(x.seoHtml)) check('titles', 'file tool description says the file stays on the device', /never leaves?|leaves? your device|nothing uploaded|not uploaded|never uploaded|nothing is uploaded|no upload|stays on|on your (device|computer)|never sent|is (never )?sent/i.test(d), x.path);
}

// 4. Content
const GATE = { tool: config.gate?.toolWords ?? 120, hub: config.gate?.hubWords ?? 80, family: 180 };
for (const x of indexable) {
  const h1 = x.h.filter(h => h.level === 1);
  check('content', 'exactly one non-empty h1', h1.length === 1 && !!h1[0].text, x.path, 2);
  check('content', 'h1 is not the whole title', !h1[0] || h1[0].text !== x.title, x.path);
  let ok = true; for (let i = 1; i < x.h.length; i++) if (x.h[i].level > x.h[i - 1].level + 1) ok = false;
  check('content', 'no skipped heading levels', ok, x.path);
  if (GATE[x.type]) check('content', `own words in main ≥ gate (${x.type})`, H.words(x.ownText).length >= GATE[x.type], x.path, 3);
  if (x.type === 'tool') {
    const ol = H.element(x.seoHtml, /<ol\b[^>]*>/i), n = (ol.match(/<li\b/gi) || []).length;
    check('content', 'tool page has 3-5 steps', n >= 3 && n <= 5, x.path, 2);
    check('content', 'answer line near the top', /class="(about__top|shead__sub)"/.test(x.main), x.path); // the line under the h1 (store look: .shead__sub)
  }
  if (x.type === 'hub') check('content', 'hub has its own “which one do I need?” guide', /id="seo-hub"/.test(x.seoHtml), x.path, 2);
  const secs = [...x.seoHtml.matchAll(/<section\b[\s\S]*?<\/section>/gi)].map(m => H.words(H.text(m[0])).length);
  check('content', 'no helpful-text section under 15 words', !secs.some(n => n < 15), x.path);
}

// no heading without words under it in the static HTML (crawlers read hidden sections too)
for (const x of info) {
  const empty = [...H.element(x.html, /<main\b[^>]*>/i).replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, ' ').matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)]
    .filter(m => /<h[1-6]\b/i.test(m[1]) && !H.text(m[1].replace(/<h([1-6])\b[\s\S]*?<\/h\1>/gi, ' ')) && !/<(ul|ol|div|form|img|input|button)\b/i.test(m[1].replace(/<h([1-6])\b[\s\S]*?<\/h\1>/gi, '')));
  check('content', 'no heading over an empty section in static HTML', !empty.length, x.path);
}

// coverage: every tool should earn its place in the index (the gate keeps thin pages out until they are written)
for (const x of info) if (x.type === 'tool') check('content', 'tool page passes the content gate (indexable)', x.index, x.path, 3);

// 5. Uniqueness: 5-word shingles of each indexable page's own words
const shingles = new Map();
for (const x of indexable) { const w = H.words(x.ownText.toLowerCase()); const s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(' ')); shingles.set(x.path, s); }
const worst = [], maxSim = new Map(), list = [...shingles];
for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
  const [pa, a] = list[i], [pb, b] = list[j]; if (!a.size || !b.size) continue;
  let inter = 0; const [s, l] = a.size < b.size ? [a, b] : [b, a]; for (const k of s) if (l.has(k)) inter++;
  const sim = inter / (a.size + b.size - inter);
  if (sim > (maxSim.get(pa) || 0)) maxSim.set(pa, sim); if (sim > (maxSim.get(pb) || 0)) maxSim.set(pb, sim);
  if (sim >= 0.3) worst.push([sim, pa, pb]);
}
worst.sort((a, b) => b[0] - a[0]);
const h1Count = count(indexable, x => x.h.find(h => h.level === 1)?.text), ansCount = count(indexable.filter(x => x.type === 'tool'), x => H.text(H.element(x.main, /<p class="(?:about__top|shead__sub)"[^>]*>/i)));
for (const x of indexable) {
  check('unique', 'shingle similarity to every other page < 0.5', (maxSim.get(x.path) || 0) < 0.5, x.path, 3);
  check('unique', 'h1 unique', h1Count.get(x.h.find(h => h.level === 1)?.text) === 1, x.path);
  if (x.type === 'tool') check('unique', 'answer line unique', ansCount.get(H.text(H.element(x.main, /<p class="(?:about__top|shead__sub)"[^>]*>/i))) === 1, x.path);
}

// 6. Links
const routes = await get(BASE + '/routes.json').then(r => { try { return r.status === 200 ? JSON.parse(r.text) : {}; } catch { return {}; } });
for (const x of info) {
  const internal = x.links.filter(l => l.href && (l.href.startsWith('/') || l.href.startsWith(BASE)));
  check('links', 'links per page 20-600', x.links.length >= 20 && x.links.length <= 600, x.path);
  check('links', 'anchor text present, not "click here"', !x.links.some(l => !l.text || /^(click here|here|more|read more)$/i.test(l.text)), x.path);
  const broken = internal.filter(l => { const p = new URL(l.href, BASE).pathname; const t = pages.get(p); return t && t.status !== 200 && t.status !== 301; });
  check('links', 'all internal links resolve', !broken.length, x.path, 2);
  if (x.index) check('links', 'indexable page has ≥ 2 inbound links', (linkedFrom.get(x.path)?.size || 0) >= 2, x.path, 2);
  if (x.type === 'tool') {
    const toolLinks = new Set(internal.map(l => new URL(l.href, BASE).pathname).filter(p => p !== x.path && byPath.get(p)?.type === 'tool'));
    check('links', 'tool page links to ≥ 6 other tools', toolLinks.size >= 6, x.path);
    check('links', 'visible breadcrumb', /<nav\b[^>]*aria-label="Breadcrumb"/i.test(x.html), x.path);
  }
  if (x.type === 'hub') check('links', 'visible breadcrumb', /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>\s*<ol/i.test(x.html), x.path);
  if (routes.hubs && x.type !== '404') { const foot = H.element(x.html, /<footer\b[^>]*>/i); check('links', 'footer links to every kind of tool, All tools and Help', Object.values(routes.hubs).every(p => foot.includes(`href="${p}"`)) && foot.includes('href="/all-tools/"') && foot.includes('href="/help/"'), x.path); }
  if (x.type === 'hub' && routes.tools) {
    const cat = (x.html.match(/data-id="([^"]+)"/) || [])[1];
    const want = Object.entries(routes.tools).filter(([id]) => id.startsWith(`${cat}-`)).map(([, p]) => p);
    const have = new Set(internal.map(l => new URL(l.href, BASE).pathname));
    check('links', 'hub links to all its tools', want.every(p => have.has(p)), x.path, 2);
  }
  if (x.type === 'all') { const have = new Set(internal.map(l => new URL(l.href, BASE).pathname)); check('links', '/all-tools/ links every indexable tool', indexable.filter(t => t.type === 'tool').every(t => have.has(t.path)), x.path, 2); }
}

// 7. Structured data
const FORBIDDEN = ['AggregateRating', 'Review', 'FAQPage', 'HowTo', 'SearchAction'];
const NEED = { home: ['Organization', 'WebSite'], hub: ['CollectionPage', 'BreadcrumbList'], tool: ['WebPage', 'BreadcrumbList', 'WebApplication'], all: ['CollectionPage', 'BreadcrumbList'], help: ['WebPage', 'BreadcrumbList'] };
const typesOf = o => { const out = []; const walk = v => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (v['@type']) out.push(...[].concat(v['@type'])); Object.values(v).forEach(walk); } }; walk(o); return out; };
for (const x of info) {
  if (x.type === '404') { check('schema', 'no JSON-LD on 404', !x.ld.length, x.path); continue; }
  if (!x.index) continue;
  check('schema', 'JSON-LD present and parses', x.ld.length > 0 && x.ld.every(l => l.ok), x.path, 2);
  const g = x.ld.find(l => l.ok)?.data;
  check('schema', 'one @graph', x.ld.length === 1 && Array.isArray(g?.['@graph']), x.path);
  const types = g ? typesOf(g) : [];
  check('schema', 'required types for the page type', (NEED[x.type] || []).every(t => types.includes(t)), x.path, 2);
  check('schema', 'no rating, review, FAQ, HowTo or SearchAction', !types.some(t => FORBIDDEN.includes(t)), x.path, 2);
  const ids = []; const walk = v => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (v['@id']) ids.push(v['@id']); Object.values(v).forEach(walk); } }; walk(g);
  check('schema', '@ids absolute on config.site', ids.every(i => i.startsWith(SITE + '/')), x.path);
  if (x.type === 'tool') {
    const appNode = (g?.['@graph'] || []).find(n => n['@type'] === 'WebApplication');
    check('schema', 'WebApplication is free (price "0") and named as the h1', appNode?.offers?.price === '0' && appNode?.name === x.h.find(h => h.level === 1)?.text, x.path);
    const bc = (g?.['@graph'] || []).find(n => n['@type'] === 'BreadcrumbList');
    const vis = H.element(x.html, /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>/i);
    check('schema', 'BreadcrumbList matches the visible breadcrumb', !!bc && !!vis && bc.itemListElement.every(i => vis.includes(i.name.replace(/&/g, '&amp;'))), x.path);
  }
}

// 8. Social
const ogImgs = new Map();
for (const x of indexable) {
  const o = x.og;
  check('social', 'og:title, og:description, og:site_name', !!o['og:title'] && !!o['og:description'] && !!o['og:site_name'], x.path);
  check('social', 'og:url equals canonical', !!o['og:url'] && o['og:url'] === x.canon[0], x.path);
  check('social', 'twitter:card summary_large_image', o['twitter:card'] === 'summary_large_image', x.path);
  check('social', 'og:image:alt', !!o['og:image:alt'], x.path);
  let imgOk = false;
  if (o['og:image']?.startsWith(SITE)) {
    if (!ogImgs.has(o['og:image'])) {
      const r = await get(toBase(o['og:image'])), b = r.body; let w = 0, h = 0;
      if (b[0] === 0x89 && b[1] === 0x50) { w = b.readUInt32BE(16); h = b.readUInt32BE(20); }
      else if (b[0] === 0xff && b[1] === 0xd8) { for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) break; const mk = b[i + 1], len = b.readUInt16BE(i + 2); if (mk >= 0xc0 && mk <= 0xc3) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; } i += 2 + len; } }
      ogImgs.set(o['og:image'], r.status === 200 && w === 1200 && h === 630 && b.length <= 300e3);
    }
    imgOk = ogImgs.get(o['og:image']);
  }
  check('social', 'og:image absolute, 1200x630 PNG/JPEG, ≤ 300 KB', imgOk, x.path, 2);
}

// 9. Site files
const SITEFILE = (name, pass, w = 1) => check('files', name, pass, '', w);
SITEFILE('robots.txt 200', robots.status === 200, 2);
SITEFILE('robots.txt has Sitemap: on config.site', new RegExp(`^Sitemap:\\s*${SITE}/`, 'mi').test(robots.text), 2);
SITEFILE('robots.txt does not block app, design, js, css, wasm', !/^Disallow:\s*\/(app|design)\b|^Disallow:.*\.(js|css|wasm)/mi.test(robots.text));
SITEFILE('sitemap.xml is a sitemap index', /<sitemapindex/.test(smIndex.text), 2);
SITEFILE('child sitemaps parse, no nesting, ≤ 50,000 URLs', smChildren.length > 0 && smChildren.every(c => c.status === 200 && /<urlset/.test(c.text) && !/<sitemapindex/.test(c.text) && locs(c.text).length <= 50000), 2);
const smAll = smChildren.flatMap(c => [...c.text.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => m[1]));
SITEFILE('no priority or changefreq', !smAll.some(u => /<(priority|changefreq)>/.test(u)));
const lm = smAll.map(u => (u.match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1]);
SITEFILE('lastmod on every URL, W3C with time zone', lm.length > 0 && lm.every(d => d && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(d)), 2);
SITEFILE('lastmod not all identical (honest dates)', new Set(lm).size > 1 || lm.length < 3);
for (const u of sitemapUrls) { const x = byPath.get(new URL(toBase(u)).pathname); check('files', 'every sitemap URL is 200, canonical and indexable', !!x && x.index && x.canon[0] === u, u, 2); }
for (const x of indexable) check('files', 'every indexable page is in a sitemap', sitemapUrls.has(abs(x.path)), x.path, 2);
for (const [f, test] of [['/llms.txt', r => r.status === 200 && /^# /m.test(r.text)], ['/manifest.webmanifest', r => { try { const m = JSON.parse(r.text); return r.status === 200 && m.icons?.some(i => /192/.test(i.sizes)) && m.icons?.some(i => /512/.test(i.sizes)); } catch { return false; } }], ['/favicon.ico', r => r.status === 200 && r.body.length > 0], ['/apple-touch-icon.png', r => r.status === 200]]) SITEFILE(`${f} present`, test(await get(BASE + f)));

// 10. Performance (static)
const jsBytes = new Map();
async function moduleGraph(url, seenM = new Set()) {
  if (seenM.has(url)) return 0; seenM.add(url);
  const r = await get(url); if (r.status !== 200) return 0;
  let n = r.body.length;
  for (const m of r.text.matchAll(/^\s*import\s+(?:[^'"]*?from\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm)) n += await moduleGraph(new URL(m[1], url).href, seenM);
  if (/^await loadAll\(\)/m.test(r.text)) for (const f of ['pdf', 'photo', 'text', 'data', 'dev', 'design', 'calc', 'money', 'files', 'safety', 'media', 'social', 'check', 'measure', 'skill', 'paper', 'puzzles', 'plan']) n += await moduleGraph(new URL(`./jobs/${f}.js`, url).href, seenM);
  return n;
}
for (const x of info) {
  check('perf', 'HTML size within budget for its type', x.bytes <= (BUDGET[x.type] || 60e3), `${x.path} (${Math.round(x.bytes / 1024)} KB)`, 2);
  const srcs = [...H.rawTags(x.html, 'link').map(l => l.href), ...H.rawTags(x.html, 'script').map(s => s.src), ...x.imgs.map(i => i.src)].filter(Boolean);
  check('perf', 'no third-party origins (fonts included)', !srcs.some(s => /^(https?:)?\/\//.test(s) && !s.startsWith(BASE) && !s.startsWith(SITE)), x.path, 2);
  const css = H.rawTags(x.headTags.replace(/<script\b[\s\S]*?<\/script>/gi, ' '), 'link').filter(l => l.rel === 'stylesheet' && (!l.media || l.media === 'all'));
  check('perf', '≤ 3 render-blocking stylesheets', css.length <= 3, x.path);
  check('perf', 'no classic blocking scripts in head', !H.rawTags(x.headTags, 'script').some(s => s.src && !('defer' in s) && !('async' in s) && s.type !== 'module'), x.path);
  check('perf', 'every img has width and height', x.imgs.every(i => i.width && i.height), x.path);
  check('perf', 'images after the first 3 are lazy', x.imgs.slice(3).every(i => i.loading === 'lazy'), x.path);
  const sr = x.html.match(/<script type="speculationrules">([\s\S]*?)<\/script>/);
  let srOk = false; try { srOk = !!sr && !!JSON.parse(sr[1]); } catch {}
  check('perf', 'speculation rules present and valid', srOk, x.path);
  if (x.type === 'tool' && !jsBytes.has('tool')) { const m = H.rawTags(x.html, 'script').find(s => s.type === 'module'); jsBytes.set('tool', m ? await moduleGraph(new URL(m.src, BASE + x.path).href) : 0); }
}
check('perf', `JS before a tool is usable ≤ 350 KB (now ${Math.round((jsBytes.get('tool') || 0) / 1024)} KB)`, (jsBytes.get('tool') || 0) <= 350e3, '', 3);
check('perf', '_headers sets caching for assets', (await get(BASE + '/_headers')).status === 200, '', 1);

// 11. Accessibility and semantics (static HTML)
for (const x of info) {
  check('a11y', 'header, nav, main, footer landmarks in static HTML', ['header', 'nav', 'main', 'footer'].every(t => new RegExp(`<${t}\\b`, 'i').test(x.html)), x.path);
  check('a11y', 'every img has alt', x.imgs.every(i => 'alt' in i), x.path);
  check('a11y', 'links have accessible names', x.links.every(l => l.text), x.path);
  check('a11y', 'no onclick attributes', !/\sonclick=/i.test(x.html), x.path);
  if (x.type === 'tool' || x.type === 'hub') check('a11y', 'breadcrumb is nav[aria-label] + ol', /<nav\b[^>]*aria-label="Breadcrumb"[^>]*>\s*<ol\b/i.test(x.html), x.path);
}

// ── Score ──
const scores = {};
for (const [cat, m] of Object.entries(results)) {
  let got = 0, total = 0;
  for (const r of m.values()) { const n = r.pass + r.fail; if (!n) continue; got += r.w * (r.pass / n); total += r.w; }
  scores[cat] = total ? Math.round(1000 * got / total) / 10 : 0;
}
const overall = Math.round(10 * Object.entries(W).reduce((s, [k, w]) => s + w * scores[k], 0) / Object.values(W).reduce((a, b) => a + b, 0)) / 10;
const reportsDir = join(SEO, 'reports'), latestFile = join(reportsDir, 'latest.json');
const prev = existsSync(latestFile) ? JSON.parse(readFileSync(latestFile, 'utf8')) : null;
const failing = Object.fromEntries(Object.entries(results).map(([cat, m]) => [cat, [...m].filter(([, r]) => r.fail).map(([name, r]) => ({ name, fail: r.fail, of: r.pass + r.fail, examples: r.examples }))]));
const report = { at: new Date().toISOString(), base: BASE, site: SITE, pages: pages.size, ok: info.length, indexable: indexable.length, overall, scores, failing, worstSimilar: worst.slice(0, 10).map(([s, a, b]) => ({ sim: Math.round(s * 100) / 100, a, b })) };
mkdirSync(reportsDir, { recursive: true });
writeFileSync(join(reportsDir, `${report.at.replace(/[:.]/g, '-')}.json`), JSON.stringify(report, null, 1));
writeFileSync(latestFile, JSON.stringify(report, null, 1));

if (flag('json')) console.log(JSON.stringify(report));
else {
  const d = (a, b) => b == null ? '' : `${a - b >= 0 ? '+' : ''}${(a - b).toFixed(1)}`;
  console.log(`CleverTools SEO audit · ${BASE} (as ${SITE}) · ${pages.size} URLs crawled, ${info.length} pages, ${indexable.length} indexable${SITE.includes('.example') ? ' · PLACEHOLDER domain' : ''}`);
  console.log('─'.repeat(64));
  for (const k of Object.keys(W)) console.log(`${NAMES[k].padEnd(32)} ${String(W[k]).padStart(3)}  ${scores[k].toFixed(1).padStart(6)}  ${d(scores[k], prev?.scores?.[k]).padStart(6)}`);
  console.log('─'.repeat(64));
  console.log(`${'Overall'.padEnd(32)}      ${overall.toFixed(1).padStart(6)}  ${d(overall, prev?.overall).padStart(6)}`);
  if (!flag('quiet')) {
    console.log('\nFailing checks (count / applicable, examples):');
    for (const [cat, fs] of Object.entries(failing)) for (const f of fs) console.log(`  [${cat}] ${f.name}: ${f.fail}/${f.of}${f.examples.length ? `  e.g. ${f.examples.slice(0, 3).join(', ')}` : ''}`);
    if (worst.length) console.log(`\nMost similar pages: ${worst.slice(0, 5).map(([s, a, b]) => `${s.toFixed(2)} ${a} ~ ${b}`).join('; ')}`);
  }
}
const min = arg('min'); if (min && overall < +min) process.exit(1);
