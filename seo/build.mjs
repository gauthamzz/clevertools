#!/usr/bin/env node
// CleverTools static build: one real HTML page per tool, hub and info page, written to site/ (the deploy root).
// Every page is app/index.html (the approved shell) with its own head and the right view filled in, so search engines
// and link previews see real content without JavaScript, and the app takes the page over with no visible change.
//   node seo/build.mjs            build site/ (dev: site/app/* and site/design are symlinks to the real files)
// Serve: python3 -m http.server 4792 -d site     →  http://localhost:4792/
// The production domain lives in seo/config.json "site" (a placeholder until launch).
import { readFileSync, writeFileSync, mkdirSync, rmSync, symlinkSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { loadRegistry } from './lib/registry.mjs';
import { ROOT, SEO, SITE, config, loadSlugs, toolPath, hubPath } from './lib/site.mjs';
import { makeKit, esc, icon, pick, sentence, seoTool, inputNoun } from './lib/page.mjs';
import { loadCurated, crumbsHtml, footerHtml, relatedTools, curatedTop, curatedQuestions, relatedHtml, hubGuide } from './lib/content.mjs';
import { unitFamily } from './lib/families.mjs';

const OUT = join(ROOT, config.out || 'site');
const t0 = Date.now();
const { CATS, JOBS, failed } = await loadRegistry(ROOT);
if (failed.length) { console.error('Some job files did not load:\n' + failed.join('\n')); process.exit(1); }
const slugs = loadSlugs(JOBS);
if (slugs.missing.length) console.warn(`Slugs kept for tools that no longer exist (add redirects): ${slugs.missing.join(', ')}`);
const paths = { tool: id => toolPath(slugs, id), hub: cat => hubPath(slugs, cat), home: '/', all: '/all-tools/', help: '/help/' };
const kit = makeKit({ ROOT, CATS, JOBS, paths });
// Pages that aren't a tool or a kind of tool (routes.json "pages": the app's P.named())
const PAGES = { home: '/', recent: '/recent/', all: '/all-tools/', help: '/help/', about: '/about/', privacy: '/how-your-files-stay-private/', proofs: '/how-we-check-the-tools/', compare: '/clevertools-or-an-online-converter/' };
// The look's own drawing code (app/store.js), run here with no browser, so built pages hold exactly what the app draws:
// when the app boots it sees the same fingerprint (data-sig) and leaves the page alone (no flash, no jump).
const store = await import(pathToFileURL(join(ROOT, 'app', 'store.js')).href);
store.setup({ JOBS, CATS, esc, icon, pick, RECENT: {}, when: () => '', prerender: true,
  mood: (m, cls = 'mood') => `<img class="${cls}" src="/design/brand/moods/${m}.webp" alt="" onerror="this.remove()">`,
  P: { on: true, named: n => PAGES[n] || '/', hub: paths.hub, tool: paths.tool }, href: j => paths.tool(j.id) });
const signed = (html, tag = 'div', attrs = '') => `<${tag}${attrs} data-sig="${store.sig(html)}">${html}</${tag}>`;
const rows = (list, inCat) => list.map(j => `<li>${store.row(j, inCat ? pick(j.help) : `${CATS[j.cat].name} · ${pick(j.help)}`)}</li>`).join(''); // app.js card()
// The product-page header, About, Information and "More …", drawn by store.js toolParts() like the app does (tool and preset pages)
const toolFill = (j, opts) => h => {
  const tp = store.toolParts(j, { time: kit.byline(j), ...opts });
  h = must(h, '<div class="tool-head"><span id="tool-avatar"></span><div class="tool-head__text"><h1 class="tool-head__title" id="tool-title"></h1><p class="meta" id="byline"></p></div></div>', signed(tp.head, 'div', ' class="tool-head"'));
  h = must(h, '<div class="flow" id="tool-flow"></div>', `<div class="flow" id="tool-flow"${flowStyle(j.id)}></div>`);
  h = must(h, '<div class="about" id="about"></div>', signed(tp.about, 'div', ' class="about" id="about"'));
  const same = kit.all.filter(x => x.id !== j.id && x.cat === j.cat);
  h = must(h, '<h2 class="shelf__title" id="next-title"></h2>', `<h2 class="shelf__title" id="next-title">${esc(tp.nextTitle)}</h2>`);
  h = must(h, '<span id="next-all"></span>', signed(tp.nextAll, 'span', ' id="next-all"'));
  h = must(h, '<ul class="grid grid--row" id="next"></ul>', signed(rows(same.slice(0, 5), true), 'ul', ' class="grid grid--row" id="next"'));
  return h;
};
const TEMPLATE = readFileSync(join(ROOT, 'app', 'index.html'), 'utf8');
// The app's first modules, fetched together instead of one import at a time (app/app.js's static imports, in order), plus what the page
// loads next: a tool page its own tool file (app/jobs/where.js), other pages the tool list (app/jobs/manifest.js), and routes.json.
const { FILES: JOB_FILES, WHERE: JOB_WHERE } = await import(pathToFileURL(join(ROOT, 'app', 'jobs', 'where.js')).href);
const CHAIN = ['registry', 'perf', 'lib', 'analyze', 'pipeline', 'adapt', 'jobs/where', 'jobs/index', 'views', 'warm', 'paths', 'store'];
const preloads = p => [...CHAIN, p.page === 'tool' && JOB_WHERE[p.id] ? `jobs/${JOB_FILES[JOB_WHERE[p.id][0]]}` : 'jobs/manifest']
  .map(m => `<link rel="modulepreload" href="/app/${m}.js">\n`).join('') + '<link rel="preload" href="/routes.json" as="fetch" crossorigin>\n'
  + (p.page === 'home' ? '<link rel="preload" href="/design/brand/drop-hero.webp" as="image" fetchpriority="high">\n' : ''); // the home page's largest picture (drawn by app/store.js dropCard)
const curated = loadCurated(SEO, JOBS); // seo/tools/<cat>.json: checked words for the pages people search for most
const FOOTER = footerHtml(kit, paths);
// Family 4.1: unit pairs (/numbers/stone-to-kg/ …), each with a chart worked out from the converter's own numbers
const FAMILY = unitFamily({ ROOT, SEO, JOBS, paths });
{ const toolPaths = new Set(Object.values(slugs.tools).map(t => `/${t}/`));
  for (const f of FAMILY) if (toolPaths.has(f.path)) throw new Error(`Family page ${f.path} has the same address as a tool. Rename it in seo/families/units.json.`); }
const familyLinks = (list, h2, id, intro = 'Charts to print or keep, worked out with the same numbers this converter uses:') => list.length ? `<section class="seo" aria-labelledby="${id}"><h2 id="${id}">${esc(h2)}</h2><p>${esc(intro)}</p><ul>${list.map(f => `<li><a href="${f.path}">${esc(f.h1)} chart</a>: ${esc(f.description.split('. ')[1]?.replace(/\.$/, '') || f.description.split('. ')[0])}</li>`).join('')}</ul></section>` : '';
// The masthead, drawn into the static page from design/shell.js's own mast() so it can never drift: crawlers and
// no-JS readers get the logo, the search form and a <header>; shell.js then swaps in its live copy (same markup).
const MAST = (() => {
  const src = readFileSync(join(ROOT, 'design', 'shell.js'), 'utf8'), m = src.match(/return `(<header class="mast">[\s\S]*?<\/header>)`;/);
  if (!m) { warnings.push('design/shell.js mast() not found: static pages have no header'); return '<div data-mast></div>'; }
  return m[1].replace(/\$\{home\}/g, '/').replace(/\$\{document\.getElementById\('view-home'\)[\s\S]*?: ''\}/, '').replace(/\$\{root\.dataset\.ui === 'store' \? '(?:[^'\\]|\\.)*' : '((?:[^'\\]|\\.)*)'\}/g, '$1') // the classic look is the default
    .replace('<header class="mast">', '<header class="mast" data-mast>');
})();
if (/\$\{/.test(MAST)) throw new Error('design/shell.js mast() has a new ${…} the build does not fill in. Update seo/build.mjs.');
// Styles for the helpful text, breadcrumb and footer: small, so inlined (no 4th render-blocking stylesheet)
const SEO_CSS = readFileSync(join(ROOT, 'design', 'seo.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '\n').trim();
// Fetch the next page early when a reader is about to open it (Chrome and Edge; others ignore it). Prefetch only: tool pages stay idle until used.
const SPECULATION = JSON.stringify({ prefetch: [{ where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/app/*' } }, { not: { selector_matches: '[download], [rel~=nofollow]' } }] }, eagerness: 'moderate' }] });
const warnings = [];
// How tall each tool's box is once drawn (seo/measure.mjs), reserved in the static page so nothing jumps when the app takes over
const FLOWH = existsSync(join(SEO, 'flow-heights.json')) ? JSON.parse(readFileSync(join(SEO, 'flow-heights.json'), 'utf8')) : {};
const flowStyle = key => { const h = FLOWH[key]; return Array.isArray(h) && h.some(Boolean) ? ` style="--flow-h:${h[0]}px;--flow-h-md:${h[1] || h[0]}px;--flow-h-lg:${h[2] || h[1] || h[0]}px"` : ''; };
if (!Object.keys(FLOWH).length) warnings.push('seo/flow-heights.json missing: run node seo/measure.mjs (the page shifts when the tool box appears)');
// The words people search for, shown under a tool's plain name when the name doesn't already say them
const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'and', 'or', 'in', 'into', 'on', 'for', 'your', 'my', 'it', 'free', 'online']);
const stem = w => w.replace(/(ing|ers|er|es|s)$/, '');
const akaFor = (j, cur) => { if (!cur?.query) return ''; const have = new Set(j.name.toLowerCase().split(/[^a-z0-9]+/).map(stem));
  return cur.query.toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w)).some(w => !have.has(stem(w))) ? cur.query : ''; };

// ── Words for each hub ──
const HUB = {
  pdf: { noun: 'PDF tools', h1: 'PDF tools' }, photo: { noun: 'photo and picture tools', h1: 'Photo and picture tools' },
  text: { noun: 'writing tools', h1: 'Writing tools' }, data: { noun: 'spreadsheet and data tools', h1: 'Spreadsheet and data tools' },
  dev: { noun: 'tools for programmers', h1: 'Tools for programmers' }, design: { noun: 'design and colour tools', h1: 'Design and colour tools' },
  social: { noun: 'social media tools', h1: 'Social media tools' }, calc: { noun: 'calculators and converters', h1: 'Calculators and converters: numbers, dates and money' },
  files: { noun: 'file and folder tools', h1: 'File and folder tools' }, safety: { noun: 'password and privacy tools', h1: 'Password and privacy tools' },
  media: { noun: 'sound and video tools', h1: 'Sound and video tools' },
  check: { noun: 'tools to test and measure', h1: 'Test your keyboard, screen and more, and measure things' },
  print: { noun: 'things to print', h1: 'Things to print: calendars, puzzles, worksheets and more' },
};
const APPCAT = { pdf: 'UtilitiesApplication', photo: 'MultimediaApplication', text: 'UtilitiesApplication', data: 'BusinessApplication', dev: 'DeveloperApplication', design: 'DesignApplication', social: 'SocialNetworkingApplication', calc: 'UtilitiesApplication', files: 'UtilitiesApplication', safety: 'SecurityApplication', media: 'MultimediaApplication', check: 'UtilitiesApplication', print: 'UtilitiesApplication' };

// Share pictures made by seo/og.mjs (seo/og/<key>.jpg): the tool's own, else its hub's, else the home one
const OG_DIR = join(SEO, 'og'), hasOg = k => existsSync(join(OG_DIR, `${k}.jpg`));
const ogImage = p => p.page === 'tool' ? [p.id, `hub-${JOBS.get(p.id).cat}`, 'home'].find(hasOg) : p.page === 'hub' ? [`hub-${p.id}`, 'home'].find(hasOg) : p.page === 'family' ? [`hub-${p.cat}`, 'home'].find(hasOg) : ['home', 'all', 'help', 'legacy', 'info'].includes(p.page) ? ['home'].find(hasOg) : null;

// ── Small helpers ──
const must = (html, from, to, all = false) => {
  if (!html.includes(from)) throw new Error(`app/index.html changed: cannot find ${JSON.stringify(from.slice(0, 80))}. Update seo/build.mjs.`);
  return all ? html.split(from).join(to) : html.replace(from, () => to);
};
const textOf = html => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
const words = html => textOf(html).split(' ').filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const fit = (cands, lo, hi) => cands.find(c => c.length >= lo && c.length <= hi) || cands.filter(c => c.length <= hi).sort((a, b) => b.length - a.length)[0] || cands[cands.length - 1].slice(0, hi);
const crumbs = list => ({ '@type': 'BreadcrumbList', '@id': `${SITE}${list[list.length - 1][1]}#breadcrumb`, itemListElement: list.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${p}` })) });
const ORG = { '@type': 'Organization', '@id': `${SITE}/#org`, name: config.name, url: `${SITE}/`, logo: { '@type': 'ImageObject', url: `${SITE}/icon-512.png`, width: 512, height: 512 },
  description: 'CleverTools makes free, simple tools for PDFs, photos, writing and numbers that work inside the web browser, so files are not uploaded.' }; // owner: add sameAs and a contactPoint once there are real ones
const LASTMOD = '__LASTMOD__'; // filled in per page from seo/lastmod.json once the page's content hash is known
const img = p => { const k = ogImage(p); return k ? { '@type': 'ImageObject', url: `${SITE}/og/${k}.jpg`, width: 1200, height: 630 } : undefined; };
const WEBSITE = { '@type': 'WebSite', '@id': `${SITE}/#website`, name: config.name, url: `${SITE}/`, inLanguage: config.language, publisher: { '@id': `${SITE}/#org` } };

// A view the page doesn't show leaves the HTML: an empty <template data-view> marks its place, its markup goes into the JSON below
function inert(html, view) {
  const open = `<div id="view-${view}" class="stack" hidden>`, i = html.indexOf(open);
  if (i < 0) throw new Error(`app/index.html changed: cannot find ${open}. Update seo/build.mjs.`);
  const re = /<(\/?)div\b[^>]*>/g; re.lastIndex = i; let depth = 0, m;
  while ((m = re.exec(html))) { depth += m[1] ? -1 : 1; if (!depth) break; }
  const end = re.lastIndex;
  views[view] = html.slice(i, end);
  return `${html.slice(0, i)}<template data-view="${view}"></template>${html.slice(end)}`;
}
// The views a page doesn't show travel as JSON (app/paths.js puts them back), so the page's HTML has one h1 and none of their words
const viewsJson = v => `<script type="application/json" data-views>${JSON.stringify(v).replace(/</g, '\\u003c')}</script>`;
let views = {};

// ── The shell: app/index.html with this page's head, route and filled-in view ──
function shell(p) {
  let h = TEMPLATE;
  h = must(h, '<html lang="en" data-ui="store">', `<html lang="${config.language}" data-ui="store">`);
  const head = [
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}">`,
    p.canonical !== false ? `<link rel="canonical" href="${SITE}${p.canonical || p.path}">` : '',
    `<meta name="robots" content="${p.index ? 'max-image-preview:large' : 'noindex, follow'}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(config.name)}">`,
    `<meta property="og:locale" content="${config.locale}">`,
    `<meta property="og:title" content="${esc(p.ogTitle || p.title.replace(/ \| CleverTools$/, ''))}">`,
    `<meta property="og:description" content="${esc(p.description)}">`,
    p.canonical !== false ? `<meta property="og:url" content="${SITE}${p.canonical || p.path}">` : '',
    ...(ogImage(p) ? [`<meta property="og:image" content="${SITE}/og/${ogImage(p)}.jpg">`, '<meta property="og:image:type" content="image/jpeg">', '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
      `<meta property="og:image:alt" content="${esc(p.ogAlt || p.title.replace(/ \| CleverTools$/, ''))}">`, '<meta name="twitter:card" content="summary_large_image">'] : ['<meta name="twitter:card" content="summary">']),
    p.jsonld ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': p.jsonld }).replace(/</g, '\\u003c')}</script>` : '',
  ].filter(Boolean).join('\n');
  h = h.replace(/<meta name="description"[^>]*>\s*<title>[^<]*<\/title>/, () => head);
  if (!h.includes(`<title>${esc(p.title)}</title>`)) throw new Error('app/index.html changed: description + title block not found. Update seo/build.mjs.');
  // results.css only styles result views (rv-*), which only the app draws: fetched early, never blocking the first paint
  h = must(h, '<link rel="stylesheet" href="/design/results.css">', `<link rel="preload" href="/design/results.css" as="style" onload="this.rel='stylesheet'">\n<style data-seo-css>${SEO_CSS}</style>\n<script type="speculationrules">${SPECULATION}</script>`);
  h = must(h, '<link rel="icon" href="/design/brand/app-icon.png">\n<link rel="apple-touch-icon" href="/design/brand/app-icon.png">',
    '<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="manifest" href="/manifest.webmanifest">');
  h = must(h, '<div data-mast></div>', MAST);
  h = must(h, '<img class="mood mood--sm" src="/design/brand/moods/sleepy.webp" alt="">', '<img class="mood mood--sm" src="/design/brand/moods/sleepy.webp" alt="" width="360" height="360" loading="lazy" decoding="async">');
  h = must(h, '<body>', `<body data-page="${p.page}"${p.id ? ` data-id="${esc(p.id)}"` : ''} data-path="${esc(p.path)}">`);
  h = must(h, '<script type="module" src="./app.js"', `${preloads(p)}<script type="module" src="/app/app.js"`);
  for (const [k, v] of [['home', '/'], ['recent', PAGES.recent], ['all', PAGES.all], ['help', PAGES.help]]) {
    h = must(h, `href="#${k}" data-nav="${k}"`, `href="${v}" data-nav="${k}"${p.nav === k ? ' aria-current="page"' : ''}`, true);
  }
  h = must(h, '<ul class="guide__list" data-guide-cats></ul>', `<ul class="guide__list" data-guide-cats>${kit.guideCats(p.page === 'tool' ? 'all' : p.chip)}</ul>`);
  // the chip row is only seen on the home view (phones); tool pages leave it empty (hidden there, and not the page's words; the app fills it)
  if (p.view === 'home') h = must(h, '<ul class="chips chips--bar" aria-label="Show tools for" data-chipbar></ul>', `<ul class="chips chips--bar" aria-label="Show tools for" data-chipbar>${kit.chipbar(p.chip || 'all')}</ul>`);
  if (p.view) h = must(h, `<div id="view-${p.view}" class="stack" hidden>`, `<div id="view-${p.view}" class="stack">`);
  // home box: room kept for it (no jump), and one plain sentence under it on home and the hubs (app/paths.js swaps it on navigation)
  // (store.js puts its box right after the hero section, so the built page has it there too)
  const hv = p.home;
  h = must(h, '<div class="flow" id="home-flow"></div>\n      </section>', `<div class="flow" id="home-flow"${flowStyle('#home')}${hv && !hv.flow ? ' hidden' : ''}></div>\n      </section>${hv ? `\n      ${signed(hv.store, 'div', ' class="store" data-store')}` : ''}\n      <p class="lede" data-lede${p.lede ? '' : ' hidden'}>${esc(p.lede || '')}</p>`);
  if (hv) {
    h = must(h, '<h1 id="hero-title">Discover</h1>', `<h1 id="hero-title">${store.heroTitle(hv)}</h1>`);
    if (hv.grid === false) h = must(h, '<section data-shelf="all">', '<section data-shelf="all" hidden>');
    else {
      h = must(h, '<h2 data-all-title>All tools</h2>', `<h2 data-all-title>${esc(hv.grid)}</h2>`);
      const r = rows(p.list, p.page === 'hub');
      h = must(h, '<ul class="grid" data-grid="all"></ul>', `<ul class="grid" data-grid="all" data-sig="${store.sig(r)}">${r}</ul>`);
    }
  }
  if (p.fill) h = p.fill(h);
  views = {};
  for (const v of ['home', 'tool', 'help']) if (v !== p.view) h = inert(h, v); // views this page doesn't show: kept out of the HTML until the app needs them
  h = must(h, '<script src="/design/shell.js"></script>', `${viewsJson(views)}\n<script src="/design/shell.js"></script>`);
  h = must(h, '  </main>', `    <div data-seo>${p.seo || ''}</div>\n  </main>`);
  // visible breadcrumb (matches the BreadcrumbList), and a plain footer with the kinds of tools
  h = must(h, '<main class="content" id="main" tabindex="-1">', `<main class="content" id="main" tabindex="-1">\n    <nav class="crumbs" aria-label="Breadcrumb" data-crumbs${p.crumbs ? '' : ' hidden'}>${p.crumbs ? crumbsHtml(p.crumbs) : ''}</nav>`);
  h = must(h, '  </main>\n</div>', `  </main>\n${FOOTER}\n</div>`);
  return h;
}

// ── Pages ──
const pages = [];
const helpOf = j => sentence(pick(j.help));
const isFile = j => j.input?.type === 'files';

const homeParts = (page, cat) => store.homeParts({ all: kit.all, counts: kit.counts, page, cat });
// Home (Discover)
pages.push({ home: homeParts('feed'),
  path: '/', page: 'home', view: 'home', nav: 'home', chip: 'all', index: true,
  lede: `CleverTools has ${JOBS.size} free tools for PDFs, photos, writing, sums and more. They work inside your web browser, so your files are not uploaded, and there is nothing to sign up for.`,
  title: 'CleverTools: free tools for PDFs, photos and more, no upload',
  description: `${JOBS.size} free tools for PDFs, photos, writing, sums and more. They work in your web browser, so your files are never uploaded. No sign-up.`,
  jsonld: [ORG, WEBSITE, { '@type': 'WebPage', '@id': `${SITE}/#page`, url: `${SITE}/`, name: 'CleverTools', isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': `${SITE}/#org` }, primaryImageOfPage: img({ page: 'home' }), dateModified: LASTMOD, inLanguage: config.language,
    mainEntity: { '@type': 'ItemList', name: 'Kinds of tools', numberOfItems: kit.cats.length, itemListElement: kit.cats.map(([k, c], i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${paths.hub(k)}`, name: c.name })) } }],
});

// Hubs, All tools and Recently used: the home view with store.js's page for each
for (const [cat, c] of kit.cats) {
  const list = kit.all.filter(j => j.cat === cat), n = list.length, H = { ...(HUB[cat] || { noun: `${c.name} tools` }), h1: store.HUB_TITLE[cat] || c.name };
  const top = [...list.filter(j => j.popular), ...list.filter(j => !j.popular)].slice(0, 3).map(j => j.name.replace(/\?$/, '').toLowerCase());
  const descs = [3, 2, 1, 0].map(k => `${n} free ${H.noun} that work in your web browser${k ? `, such as: ${top.slice(0, k).join('; ')}` : ''}. Nothing is uploaded, and there is nothing to sign up for.`);
  const hc = curated.hubs[cat];
  pages.push({
    path: paths.hub(cat), page: 'hub', id: cat, view: 'home', nav: '', chip: cat, index: true, home: homeParts('hub', cat), list, lede: hc?.lede?.replace('{n}', n),
    crumbs: [['Home', '/'], [c.name, paths.hub(cat)]],
    title: hc?.title ? `${hc.title} | CleverTools` : fit([`${n} free ${H.noun}, no upload | CleverTools`, `Free ${H.noun} | CleverTools`], 30, 65),
    description: hc?.description ? hc.description.replace('{n}', n) : fit(descs, 110, 160),
    seo: hubGuide(cat, hc, { JOBS, curated, paths }) + (cat === 'calc' ? familyLinks(FAMILY, 'Conversion charts', 'seo-charts', 'Charts to print or keep, worked out with the same numbers our converters use:') : ''),
    jsonld: [WEBSITE, { '@type': 'CollectionPage', '@id': `${SITE}${paths.hub(cat)}#page`, url: `${SITE}${paths.hub(cat)}`, name: H.h1, isPartOf: { '@id': `${SITE}/#website` }, breadcrumb: { '@id': `${SITE}${paths.hub(cat)}#breadcrumb` }, primaryImageOfPage: img({ page: 'hub', id: cat }), dateModified: LASTMOD, inLanguage: config.language,
      mainEntity: { '@type': 'ItemList', numberOfItems: n, itemListElement: list.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${paths.tool(j.id)}`, name: j.name })) } },
      crumbs([['Home', '/'], [c.name, paths.hub(cat)]])],
  });
}
pages.push({
  path: '/all-tools/', page: 'all', view: 'home', nav: 'all', chip: 'all', index: true, home: homeParts('all'), list: kit.all,
  lede: `All ${JOBS.size} tools on one page, kind by kind. To find one quickly, type what you want to do in the search box at the top.`, crumbs: [['Home', '/'], ['All tools', '/all-tools/']],
  title: `All ${JOBS.size} free tools in one list | CleverTools`,
  description: 'Every CleverTools tool in one list: PDFs, photos, writing, tables, numbers, sound and video and more. All free, and nothing you use is uploaded.',
  jsonld: [WEBSITE, { '@type': 'CollectionPage', '@id': `${SITE}/all-tools/#page`, url: `${SITE}/all-tools/`, name: 'All tools', isPartOf: { '@id': `${SITE}/#website` }, breadcrumb: { '@id': `${SITE}/all-tools/#breadcrumb` }, inLanguage: config.language }, crumbs([['Home', '/'], ['All tools', '/all-tools/']])],
});
// Recently used: personal (kept in this browser), so a real page people can open and bookmark, but never indexed
pages.push({
  path: PAGES.recent, page: 'recent', view: 'home', nav: 'recent', chip: 'all', index: false, why: 'personal: this browser’s own list', home: homeParts('recent'),
  lede: 'Tools you use are kept here, on this computer, so you can find them again. The list stays in this web browser and is never sent anywhere.',
  crumbs: [['Home', '/'], ['Recently used', PAGES.recent]],
  title: 'Recently used tools | CleverTools',
  description: 'The CleverTools tools you used last on this computer. The list is kept in this web browser only and is never sent anywhere.',
  jsonld: [WEBSITE, { '@type': 'WebPage', '@id': `${SITE}${PAGES.recent}#page`, url: `${SITE}${PAGES.recent}`, name: 'Recently used', isPartOf: { '@id': `${SITE}/#website` }, breadcrumb: { '@id': `${SITE}${PAGES.recent}#breadcrumb` }, inLanguage: config.language }, crumbs([['Home', '/'], ['Recently used', PAGES.recent]])],
});
pages.push({
  path: '/help/', page: 'help', view: 'help', nav: 'help', chip: 'all', index: true, crumbs: [['Home', '/'], ['Help', '/help/']],
  title: 'Help: are my files safe, and is it free? | CleverTools',
  description: 'Answers about CleverTools: your files never leave this computer, every tool is free with no sign-up, and how to make the words on the screen bigger.',
  seo: `<section class="seo" aria-labelledby="h-more"><h2 id="h-more">More answers</h2><div class="seo__q"><h3>Where does my new copy go?</h3><p>When you press Save, your web browser puts the new copy where downloads usually go, often the Downloads folder. Your original file stays as it was.</p></div><div class="seo__q"><h3>What if a tool can’t use my file?</h3><p>It tells you what kind of file you gave it, and shows the tools that can use that file instead.</p></div><div class="seo__q"><h3>Can I use it on a phone or tablet?</h3><p>Yes. The same tools work in the web browser on a phone or tablet, with the main links along the bottom of the screen.</p></div><p><a href="/how-your-files-stay-private/">How your files stay private</a> explains what goes over the internet and how to check it yourself. <a href="/about/">About CleverTools</a> says who makes the tools simple and how they are checked.</p></section>`,
  jsonld: [WEBSITE, { '@type': 'WebPage', '@id': `${SITE}/help/#page`, url: `${SITE}/help/`, name: 'Help', isPartOf: { '@id': `${SITE}/#website` }, breadcrumb: { '@id': `${SITE}/help/#breadcrumb` }, inLanguage: config.language }, crumbs([['Home', '/'], ['Help', '/help/']])],
});

// Trust pages: who CleverTools is for and how to check that files stay private. Every claim was checked in this build's
// iteration (2026-12-09): requests recorded in headless Chrome while /pdf/compress/ worked on a 147 KB PDF.
const PRIV = PAGES.privacy, ABOUT = PAGES.about;
const nVerified = [...JOBS.values()].filter(j => j.verified).length;
const proofs = (() => { try { return readdirSync(join(ROOT, 'cores')).filter(f => f.endsWith('.clvr')).reduce((n, f) => n + (readFileSync(join(ROOT, 'cores', f), 'utf8').match(/^\s*proof by /gm) || []).length, 0); } catch { return 0; } })();
const sec = (id, h2, body) => `<section class="seo" aria-labelledby="${id}"><h2 id="${id}">${esc(h2)}</h2>${body}</section>`;
const ps = xs => xs.map(x => `<p>${x}</p>`).join('');
const infoPage = ({ path, name, h1, title, description, type = 'WebPage', body }) => ({
  path, page: 'info', id: path.replace(/\//g, ''), nav: '', chip: 'all', index: true, crumbs: [['Home', '/'], [name, path]], title, description,
  seo: `<div class="info"><h1>${esc(h1)}</h1>${body}</div>`,
  jsonld: [WEBSITE, ORG, { '@type': type, '@id': `${SITE}${path}#page`, url: `${SITE}${path}`, name: h1, description, isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': `${SITE}/#org` }, breadcrumb: { '@id': `${SITE}${path}#breadcrumb` }, inLanguage: config.language }, crumbs([['Home', '/'], [name, path]])],
});
pages.push(infoPage({
  path: PRIV, name: 'How your files stay private', h1: 'How your files stay private',
  title: 'How your files stay private, and how to check | CleverTools',
  description: 'CleverTools tools open your files in your own web browser and make the new copy there. Nothing is uploaded. Here is how it works and how to check it yourself.',
  body: ps(['Every CleverTools tool does its work inside the web browser on your own computer, tablet or phone. Your file is opened there, the new copy is made there, and it is not uploaded to CleverTools or to anyone else.'])
    + sec('p-what', 'What happens when you choose a file', ps(['Your web browser reads the file from your device into its own memory. The tool changes it there, and when you press Save, the new copy goes into your Downloads folder, or wherever you choose. Your original file is not changed.', 'When you close the page, the copy in the browser’s memory is gone.']))
    + sec('p-net', 'What does go over the internet', ps(['Only things coming to you: the pages, the pictures on them, and the code that does the work. Some tools also fetch a free, widely used code library from jsDelivr (cdn.jsdelivr.net) the first time you use them, such as the PDF reader or the part that opens iPhone photos. That is code coming to your browser. Nothing from your file goes the other way.', 'Like every website, the computer that sends you the pages can see that a page was asked for. It never sees your files or what you type into a tool. CleverTools has no adverts and no tracking scripts.']))
    + sec('p-keep', 'What is kept on your device', `<p>A few small settings are kept in this web browser so it remembers you next time. They are never sent anywhere:</p><ul><li>your text size and light or dark choice;</li><li>the “Recently used” list: which tools you used and when, not your files.</li></ul><p>To remove them, clear this site’s data in your browser’s settings.</p>`)
    + sec('p-check', 'Check it yourself', `<ol><li>Open the tool you want and let the page finish loading.</li><li>Turn off Wi-Fi, or put your device in aeroplane mode.</li><li>Choose your file. The tool still works, because the work happens on your device.</li></ol><p>A few tools fetch an extra part only when a particular file needs it. With the internet off, such a tool may stop or do less than usual. It still never sends your file.</p>`)
    + sec('p-how', 'How we checked', ps([`On 9 December 2026 we made a 147 KB PDF smaller with <a href="${paths.tool('pdf-small')}">Compress a PDF</a> and recorded every request the web browser made while it worked. None of them carried the PDF or anything from it: each one only fetched the tool’s own code or a picture for the page.`]))
    + sec('p-more', 'More about CleverTools', `<ul><li><a href="${ABOUT}">About CleverTools</a>: who it is for and how the tools are checked</li><li><a href="${PAGES.compare}">CleverTools or an online converter?</a>: what happens to your file with each</li><li><a href="/help/">Help</a>: is it free, and how to make the words bigger</li></ul>`),
}));
pages.push(infoPage({
  path: ABOUT, name: 'About', h1: 'About CleverTools', type: 'AboutPage',
  title: 'About CleverTools: simple tools, private files | CleverTools',
  description: `CleverTools is ${JOBS.size} free tools for everyday jobs with PDFs, photos, words and numbers, made to be simple to use. Nothing is uploaded, and there is no sign-up.`,
  body: ps([`CleverTools is ${JOBS.size} free tools for everyday jobs: making a PDF smaller to email it, opening a photo from an iPhone, counting the words in a letter, working out a BMI. Each tool does one job, and its name says what that job is.`])
    + sec('a-who', 'Who it is for', ps(['People who want things to be simple: many of them over 50, and anyone short of time. The writing is larger than on most websites, the buttons are big, and many tools start as soon as you choose your file. Where there is a technical word, such as “compress”, we say what it means.']))
    + sec('a-private', 'Your files stay with you', ps([`Every tool works inside your web browser, so your files are not uploaded. <a href="${PRIV}">How your files stay private</a> explains what does and does not go over the internet, and how to check it yourself.`]))
    + sec('a-checked', 'How the tools are checked', ps([`${nVerified} tools show a line that says how they were checked (<a href="${PAGES.proofs}">see every one</a>). For example, the length converter says: “Proven: inches to millimetres is exact (1 inch = 25.4 mm) and goes back to the same number.”`, `Much of the work with numbers and files is written in CleverLang, a programming language that checks rules about the code before it is used.${proofs ? ` ${proofs} of these rules are proven true for every possible input, and` : ''} CleverTools is not built if any rule fails.`]))
    + sec('a-free', 'Is it free?', ps(['Yes. Every tool is free to use, with no account and no sign-up.'])),
}));
// An honest comparison: what happens to a file in CleverTools, and with a website that uploads it. Every CleverTools fact is from
// the code or the privacy check above; the other side is described only as "a site that uploads your file", never by name.
pages.push(infoPage({
  path: PAGES.compare, name: 'CleverTools or an online converter?', h1: 'CleverTools or an online converter: what happens to your file',
  title: 'Online converter or CleverTools: where files go | CleverTools',
  description: 'Many free online converters upload your file to their computers. CleverTools works in your web browser instead. What that means, and when each is better.',
  body: ps(['Most free online tools for PDFs, photos and videos work in one of two ways. Some send your file over the internet to their own computers, do the work there, and send a new copy back. Others, like CleverTools, do the work inside the web browser on your own computer, tablet or phone, so the file never leaves it. Here is what that difference means for you, including where an upload site can be the better choice.'])
    + sec('c-table', 'Side by side', `<div class="seo__table"><table aria-labelledby="c-table"><thead><tr><th scope="col">What happens</th><th scope="col">A site that uploads your file</th><th scope="col">CleverTools</th></tr></thead><tbody>`
      + [['Where your file goes', 'To the site’s own computers, over the internet', 'Nowhere: it stays on your device'],
         ['Who could see it', 'The site, and anyone it shares its computers with', 'Only you'],
         ['Waiting', 'Upload, wait in line, then download the result', 'No upload or download: the work starts at once'],
         ['Without the internet', 'Does not work', 'Most tools keep working once the page has loaded'],
         ['Speed on a big job', 'Depends on the site’s computers and your internet', 'Depends on your own device: an old phone is slower'],
         ['Sign-up and limits', 'Often a daily limit, or an account for big files', 'No account, no daily limit'],
         ['Your original file', 'You still have it', 'Never changed: you get a new copy']].map(r => `<tr><th scope="row">${esc(r[0])}</th><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('')
      + `</tbody></table></div>`)
    + sec('c-why', 'Why it matters for private papers', ps([`Bank statements, medical letters, passports and photos of your family are the files people most often need to shrink, join or convert. When a site uploads them, you are trusting it to delete them afterwards and to keep them safe until then. With CleverTools there is nothing to trust: the file is opened by your own web browser and the new copy is made there. <a href="${PRIV}">How your files stay private</a> shows how to check this yourself, by turning off Wi-Fi and seeing the tool still work.`]))
    + sec('c-speed', 'Is it faster?', ps([`For everyday files, usually yes, because there is no upload. A 10 MB scan takes time to send over a slow home connection, and the same again to download. In our own test, <a href="${paths.tool('pdf-small')}">Compress a PDF</a> made a 147 KB sample PDF into a 47 KB one, and checked every page looked the same, without the PDF going anywhere.`, 'For very big jobs, such as a long video, the speed depends on your device. A recent computer is quick; an old phone or tablet can take a while, and may run out of memory on a very large file.']))
    + sec('c-limits', 'When an upload site can be the better choice', `<ul><li><strong>Reading the words in a scan.</strong> CleverTools cannot turn a scanned page, which is a picture, into words you can edit. Sites that do this (it is called OCR) usually need your file on their computers.</li><li><strong>Keeping a PDF’s layout in Word.</strong> <a href="${paths.tool('pdf-word')}">PDF to Word</a> gives you the words in tidy paragraphs, but not the pictures or the page layout.</li><li><strong>Very large files on a small device.</strong> If your phone struggles, use a computer, or a site with bigger computers if the file is not private.</li></ul>`)
    + sec('c-tell', 'How to tell which kind of site you are using', `<ol><li>Open the tool and let the page load.</li><li>Turn off Wi-Fi, or put your device in aeroplane mode.</li><li>Choose your file. If the tool still works, your file is not being uploaded. If it stops with an upload error, it was going to be sent away.</li></ol>`)
    + sec('c-more', 'Try it', `<ul><li><a href="${paths.tool('pdf-small')}">Make a PDF smaller</a></li><li><a href="${paths.tool('photo-heic')}">Turn iPhone photos into normal photos</a></li><li><a href="${paths.tool('pdf-join')}">Join PDFs into one</a></li><li><a href="${PAGES.proofs}">How we check the tools</a></li></ul>`),
}));
// How we check the tools: every tool's own "how we know it is right" line (j.verified), word for word, kind by kind
{
  const byCat = kit.cats.map(([k, c]) => [k, c, kit.all.filter(j => j.cat === k && j.verified)]).filter(([, , l]) => l.length);
  pages.push(infoPage({
    path: PAGES.proofs, name: 'How we check the tools', h1: 'How we check the tools',
    title: 'How we check the tools are right: proofs and tests | CleverTools',
    description: `${nVerified} CleverTools tools say how they were checked: proven true for every input with CleverLang, or tested on thousands of examples. Here is each one.`,
    body: ps([`${nVerified} of the ${JOBS.size} tools carry a short note saying how we know they give the right answer. You see the same note on each tool’s own page, under “About this tool”. Here they all are, kind by kind.`])
      + sec('c-words', 'What the words mean', `<dl><div><dt>Proven</dt><dd>A rule about the tool’s code is shown to hold for every possible input, not just the ones we tried. Most proofs are written in CleverLang, a programming language that checks such rules${proofs ? ` (${proofs} of them)` : ''}, and CleverTools is not built if one fails.</dd></div><div><dt>Tested</dt><dd>The tool was run on many examples, often thousands of made-up ones, and the rule in the note was checked on every answer.</dd></div><div><dt>Checked</dt><dd>The note says what was compared, such as every page of a PDF looking the same before and after.</dd></div></dl>`)
      + byCat.map(([k, c, l]) => sec(`c-${k}`, `${c.name} (${l.length})`, `<ul>${l.map(j => `<li><a href="${paths.tool(j.id)}">${esc(j.name.replace(/\?$/, ''))}</a>: ${esc(j.verified)}</li>`).join('')}</ul>`)).join('')
      + sec('c-more', 'More about CleverTools', `<ul><li><a href="${ABOUT}">About CleverTools</a>: who the tools are for and who makes them</li><li><a href="${PRIV}">How your files stay private</a>: what goes over the internet, and how to check it yourself</li></ul>`),
  }));
}

// Preset pages (families 4.1 and 4.2): the tool itself, already set to this pair, with the pair's own heading, chart or example below
for (const f of FAMILY) {
  const cat = f.cat, c = CATS[cat], j = JOBS.get(f.tool), crumbList = [['Home', '/'], [c.name, paths.hub(cat)], [f.h1, f.path]];
  pages.push({
    path: f.path, page: 'family', id: f.id || `units-${f.slug}`, cat, view: 'tool', nav: '', chip: cat, index: true, crumbs: crumbList, title: f.title, description: f.description, seo: f.body,
    fill: toolFill(j, { name: f.preset.name, sub: f.preset.sub }), ogAlt: f.ogAlt || `${f.h1} chart`,
    jsonld: [WEBSITE, ORG, { '@type': 'WebPage', '@id': `${SITE}${f.path}#page`, url: `${SITE}${f.path}`, name: f.h1, description: f.description, isPartOf: { '@id': `${SITE}/#website` }, breadcrumb: { '@id': `${SITE}${f.path}#breadcrumb` }, mainEntity: { '@id': `${SITE}${f.path}#app` }, relatedLink: `${SITE}${paths.tool(f.tool)}`, primaryImageOfPage: img({ page: 'family', cat }), dateModified: LASTMOD, inLanguage: config.language }, crumbs(crumbList),
      { '@type': 'WebApplication', '@id': `${SITE}${f.path}#app`, name: f.appName || `${f.h1} converter`, description: f.preset.sub, url: `${SITE}${f.path}`, applicationCategory: APPCAT[cat] || 'UtilitiesApplication', operatingSystem: 'Any (web browser)', browserRequirements: 'Requires a modern web browser with JavaScript', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' }, publisher: { '@id': `${SITE}/#org` } }],
  });
}

// Tools
const names = new Map(); for (const j of JOBS.values()) names.set(j.name, (names.get(j.name) || 0) + 1);
for (const j of JOBS.values()) {
  const c = CATS[j.cat], path = paths.tool(j.id), help = helpOf(j);
  const name = names.get(j.name) > 1 ? `${j.name} (${c.short})` : j.name; // the same name in two hubs: say which
  const sep = /[?!]$/.test(name) ? ' ' : ': ';
  const cur = curated.tools[j.id], aka = akaFor(j, cur);
  const autoTitle = fit([`${name}${sep}${sep === ' ' ? 'Free' : 'free'}, no upload | CleverTools`, `${name}${sep}${sep === ' ' ? 'Free' : 'free'} | CleverTools`, `${name} | CleverTools`].map(t => isFile(j) ? t : t.replace('no upload', 'in your browser')), 30, 65);
  const end = isFile(j) ? `Free, no sign-up, and your ${inputNoun(j)} never leaves your device.` : j.input?.type === 'text' ? 'Free, no sign-up, and nothing you type leaves your device.' : 'Free, no sign-up, and it works right in your web browser.';
  const fact = j.verified ? sentence(j.verified.replace(/^(Checked|Proven|Proved):\s*/i, '')) : '';
  const opts = (j.options || []).flatMap(o => (o.choices || []).map(x => x.label)).filter(Boolean).slice(0, 3);
  const choice = opts.length > 1 ? `Choose ${opts.map(o => o.replace(/\s*\(.*\)$/, '').toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' or $1')}.` : '';
  const autoDescription = fit([
    `${help} ${fact} ${end}`, `${help} ${choice} ${end}`, `${j.name.replace(/\?$/, '')}: ${help.toLowerCase()} ${end}`, `${help} ${end}`,
    `${help} Free, and it stays on your device.`,
  ].map(s => s.replace(/\s+/g, ' ').trim()), 110, 160);
  const title = cur?.title ? `${cur.title} | CleverTools` : autoTitle;
  const description = cur?.description || autoDescription;
  if (cur) {
    if (title.length < 30 || title.length > 65) warnings.push(`${j.id}: title is ${title.length} characters (30-65): ${title}`);
    if (description.length < 110 || description.length > 160) warnings.push(`${j.id}: description is ${description.length} characters (110-160)`);
  }
  const shown = kit.all.filter(x => x.id !== j.id && x.cat === j.cat).slice(0, 5).map(x => x.id); // the "More in" cards
  const rel = relatedTools(j, { all: kit.all, shown, cur, slugs: slugs.tools, curatedIds: new Set(Object.keys(curated.tools)) });
  const seo = curatedTop(j, cur, { ROOT }) + seoTool(j, { CATS, paths, kit, cur }) + curatedQuestions(cur) + familyLinks(FAMILY.filter(f => f.tool === j.id), 'Conversion charts', 'seo-charts') + relatedHtml(rel, { JOBS, curated, paths, row: store.row });
  const fill = toolFill(j, { aka });
  const mainWords = words(`${kit.about(j)} ${seo}`);
  // Gate: a page is indexed only when it has curated, checked words (seo/tools/<cat>.json "index": true) AND enough of them.
  // Demand decides what gets written first; the word count stops a thin page slipping through.
  const index = !!cur?.index && mainWords >= (config.gate?.toolWords ?? 120);
  const why = !cur ? 'not written yet' : !cur.index ? 'curated, index off' : `${mainWords} words`;
  pages.push({
    ogAlt: `${j.name}: ${help.replace(/\.$/, '')}`,
    path, page: 'tool', id: j.id, aka, view: 'tool', nav: '', chip: j.cat, index, gateWords: mainWords, why, own: textOf(`${kit.about(j)} ${seo}`),
    crumbs: [['Home', '/'], [c.name, paths.hub(j.cat)], [j.name, path]],
    title, description, seo, fill,
    jsonld: [WEBSITE, ORG,
      { '@type': 'WebPage', '@id': `${SITE}${path}#page`, url: `${SITE}${path}`, name: j.name, description, isPartOf: { '@id': `${SITE}/#website` }, breadcrumb: { '@id': `${SITE}${path}#breadcrumb` }, mainEntity: { '@id': `${SITE}${path}#app` }, primaryImageOfPage: img({ page: 'tool', id: j.id }), dateModified: LASTMOD, inLanguage: config.language },
      crumbs([['Home', '/'], [c.name, paths.hub(j.cat)], [j.name, path]]),
      { '@type': 'WebApplication', '@id': `${SITE}${path}#app`, name: j.name, ...(aka ? { alternateName: aka } : {}), description: cur?.answer || help, url: `${SITE}${path}`, image: img({ page: 'tool', id: j.id }), applicationCategory: APPCAT[j.cat] || 'UtilitiesApplication', operatingSystem: 'Any (web browser)', browserRequirements: 'Requires a modern web browser with JavaScript', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' }, publisher: { '@id': `${SITE}/#org` } }],
  });
}

// Near-duplicates: an indexable tool page whose own words are 50%+ the same as another's is held back (never padded to pass)
const shingle = t => { const w = t.toLowerCase().split(/\s+/).filter(Boolean), s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(' ')); return s; };
const kept = [];
for (const p of pages.filter(p => p.page === 'tool' && p.index)) {
  const a = shingle(p.own);
  const twin = kept.find(([, b]) => { let n = 0; for (const k of a) if (b.has(k)) n++; return n / (a.size + b.size - n) >= 0.5; });
  if (twin) { p.index = false; p.why = `too like ${twin[0]}`; } else kept.push([p.path, a]);
}

// 404 and the old /app/ address
const hubLinks = kit.cats.map(([k, c]) => `<li><a href="${paths.hub(k)}">${esc(c.name)}</a></li>`).join('');
const notFound = { path: '/404.html', page: '404', nav: '', chip: 'all', index: false, canonical: false,
  title: 'We can’t find that page | CleverTools', description: 'This page does not exist. Search for a tool, or choose a kind of tool below.',
  seo: `<section class="seo"><h1>We can’t find that page</h1><p>The address may be mistyped, or the page has moved. Search for a tool, or choose a kind of tool:</p><ul>${hubLinks}<li><a href="/all-tools/">All tools</a></li></ul></section>` };
const legacy = { ...pages[0], path: '/app/', page: 'legacy', canonical: '/', index: false, jsonld: null }; // the app boots, then moves #tool= links to their new address

// ── Write site/ ──
if (!OUT.startsWith(ROOT + '/') || OUT === ROOT) throw new Error(`Refusing to clear ${OUT}`);
rmSync(OUT, { recursive: true, force: true }); // site/ holds only build output and symlinks (rm never follows a link)
mkdirSync(join(OUT, 'app'), { recursive: true });
// Only what pages load from design/ is served (CSS, shell.js, fonts, the logo, mood and pose pictures), never the drafts
// (prototype.html, screens.html…) or the big source folders. Asset folders get a small noindex page instead of a file list.
const linkFiles = (from, to, ok) => { mkdirSync(join(OUT, to), { recursive: true }); const up = '../'.repeat(to.split('/').length + 1); // site/<to>/ back to the project root
  for (const f of readdirSync(join(ROOT, from))) if (ok(f)) symlinkSync(`${up}${from}/${f}`, join(OUT, to, f));
  writeFileSync(join(OUT, to, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>CleverTools</title><p><a href="/">CleverTools home</a></p>\n'); };
linkFiles('design', 'design', f => /\.(css|js)$/.test(f));
linkFiles('design/fonts', 'design/fonts', f => /\.(woff2|md)$/.test(f));
linkFiles('design/brand', 'design/brand', f => /^(app-icon\.png|drop-hero\.webp)$/.test(f));
linkFiles('design/brand/moods', 'design/brand/moods', f => /\.(webp|png)$/.test(f));
linkFiles('design/brand/poses', 'design/brand/poses', f => /\.webp$/.test(f));
for (const f of readdirSync(join(ROOT, 'app'))) if (f !== 'index.html') symlinkSync(`../../app/${f}`, join(OUT, 'app', f));
const write = (p, html) => { const f = p.endsWith('.html') ? join(OUT, p) : join(OUT, p, 'index.html'); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, html); return Buffer.byteLength(html); };
const lastmodFile = join(SEO, 'lastmod.json'), lastmod = existsSync(lastmodFile) ? JSON.parse(readFileSync(lastmodFile, 'utf8')) : {};
const now = new Date().toISOString().replace(/\.\d+Z$/, '+00:00');
const bytes = {}, report = { index: 0, noindex: [] };
for (const p of pages) {
  let html = shell(p);
  const hash = createHash('sha256').update(`${p.title}\n${p.description}\n${textOf((html.split('<main')[1] || '').split('</main>')[0])}`).digest('hex').slice(0, 16); // the page's own content: a footer or sidebar change is not a new date
  if (lastmod[p.path]?.hash !== hash) lastmod[p.path] = { hash, date: now };
  html = html.split(`"${LASTMOD}"`).join(JSON.stringify(lastmod[p.path].date));
  const b = write(p.path, html);
  (bytes[p.page] ||= []).push(b);
  if (p.index) report.index++; else report.noindex.push(`${p.path} (${p.why || `${p.gateWords ?? 0} words`})`);
}
write(notFound.path, shell(notFound));
write(legacy.path, shell(legacy));
for (const k of Object.keys(lastmod)) if (!pages.some(p => p.path === k)) delete lastmod[k];
writeFileSync(lastmodFile, JSON.stringify(Object.fromEntries(Object.entries(lastmod).sort()), null, 1) + '\n');

// routes.json: what the app needs to turn clean addresses into pages (and old #tool= links into clean addresses)
writeFileSync(join(OUT, 'routes.json'), JSON.stringify({ v: 1, tools: Object.fromEntries([...JOBS.keys()].map(id => [id, paths.tool(id)])), hubs: Object.fromEntries(kit.cats.map(([k]) => [k, paths.hub(k)])), pages: PAGES, presets: Object.fromEntries(FAMILY.map(f => [f.path, f.preset])), aka: Object.fromEntries(pages.filter(p => p.aka).map(p => [p.id, p.aka])) }));

// robots.txt and sitemaps (only indexable pages, honest lastmod, no priority/changefreq)
writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
const urlset = list => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${list.map(p => `<url><loc>${SITE}${p.path}</loc><lastmod>${lastmod[p.path].date}</lastmod></url>`).join('\n')}\n</urlset>\n`;
const maps = { 'sitemap-pages.xml': pages.filter(p => p.index && p.page !== 'tool'), 'sitemap-tools.xml': pages.filter(p => p.index && p.page === 'tool') };
for (const [f, list] of Object.entries(maps)) writeFileSync(join(OUT, f), urlset(list));
const newest = list => list.map(p => lastmod[p.path].date).sort().pop();
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.entries(maps).filter(([, l]) => l.length).map(([f, l]) => `<sitemap><loc>${SITE}/${f}</loc><lastmod>${newest(l)}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`);

// Share pictures
if (existsSync(OG_DIR)) { mkdirSync(join(OUT, 'og'), { recursive: true }); for (const f of readdirSync(OG_DIR).filter(f => f.endsWith('.jpg'))) writeFileSync(join(OUT, 'og', f), readFileSync(join(OG_DIR, f))); }
else warnings.push('No share pictures yet: run node seo/og.mjs');

// Site files: icons, manifest, llms.txt and the host's cache rules (_headers: Netlify and Cloudflare Pages read it; ignored locally)
const ASSETS = join(SEO, 'assets'), png = n => join(ASSETS, `icon-${n}.png`);
if (existsSync(png(48))) {
  const p48 = readFileSync(png(48)), ico = Buffer.alloc(22); // an .ico that holds one 48×48 PNG (allowed since Windows Vista; every browser reads it)
  ico.writeUInt16LE(0, 0); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico[6] = 48; ico[7] = 48; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(p48.length, 14); ico.writeUInt32LE(22, 18);
  writeFileSync(join(OUT, 'favicon.ico'), Buffer.concat([ico, p48]));
  for (const [n, f] of [[180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png']]) writeFileSync(join(OUT, f), readFileSync(png(n)));
} else warnings.push('seo/assets/icon-*.png missing: no favicon.ico or touch icons');
writeFileSync(join(OUT, 'manifest.webmanifest'), JSON.stringify({ name: config.name, short_name: config.name, description: 'Free tools for PDFs, photos, writing and sums that work in your web browser. Nothing is uploaded.', lang: config.language, start_url: '/', scope: '/', display: 'standalone', background_color: '#FFFFFF', theme_color: '#FFFFFF',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] }, null, 1) + '\n');
const llms = [`# ${config.name}`, '', '> Free tools for PDFs, photos, writing, tables, sums, sound and video, made for people who want things simple. Every tool works inside the web browser: files are not uploaded, and there is no sign-up.', ''];
for (const [cat, c] of kit.cats) {
  const ready = pages.filter(p => p.page === 'tool' && p.index && JOBS.get(p.id).cat === cat);
  if (!ready.length) continue;
  llms.push(`## ${c.name}`, '', `- [All ${(HUB[cat]?.noun || `${c.name} tools`)}](${SITE}${paths.hub(cat)})`, ...ready.map(p => { const j = JOBS.get(p.id), cu = curated.tools[p.id]; return `- [${cu?.query || j.name}](${SITE}${p.path}): ${cu?.answer?.split(/(?<=\.) /)[0] || helpOf(j)}`; }), '');
}
if (FAMILY.length) llms.push('## Conversion charts', '', ...FAMILY.map(f => `- [${f.h1} chart](${SITE}${f.path}): ${f.description.split('. ')[0]}.`), '');
llms.push('## More', '', `- [All tools, A to Z](${SITE}/all-tools/)`, `- [Help: are my files safe?](${SITE}/help/)`, `- [How your files stay private](${SITE}${PAGES.privacy}): what goes over the internet and how to check it`, `- [How we check the tools](${SITE}${PAGES.proofs}): the proof or test behind each tool`, `- [CleverTools or an online converter?](${SITE}${PAGES.compare}): what happens to your file with each, and when an upload site is the better choice`, '');
writeFileSync(join(OUT, 'llms.txt'), llms.join('\n'));
// _redirects (Cloudflare Pages, Netlify): the old app address is not a page. Old links like /app/#tool=pdf-small keep their
// #… part through the redirect (browsers carry it over), and the app on / moves them to the clean address (app/paths.js fromHash).
// seo/redirects.json: tool pages whose slug was renamed (old path → new path), so old links and bookmarks still land
const MOVED = existsSync(join(SEO, 'redirects.json')) ? JSON.parse(readFileSync(join(SEO, 'redirects.json'), 'utf8')) : {};
for (const [from, to] of Object.entries(MOVED)) if (pages.some(p => p.path === from)) throw new Error(`seo/redirects.json: ${from} is still a page`);
writeFileSync(join(OUT, '_redirects'), ['/app / 301', '/app/ / 301', '/app/index.html / 301', '/index.html / 301', ...Object.entries(MOVED).map(([from, to]) => `${from} ${to} 301`), ''].join('\n'));
writeFileSync(join(OUT, '_headers'), [
  '/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin', '',
  '/app/thumbs/*', '  Cache-Control: public, max-age=604800', '', '/design/brand/*', '  Cache-Control: public, max-age=604800', '',
  '/design/fonts/*', '  Cache-Control: public, max-age=31536000, immutable', '',
  // Code and styles (/app/*.js, /design/*.css…) get no rule: Cloudflare's default makes browsers check for a new version on
  // every visit (a tiny "not changed" answer when it is the same), so a deploy shows at once on phones too. Rules must not
  // overlap: Cloudflare joins overlapping Cache-Control values into one muddled header.
  '/routes.json', '  Cache-Control: public, max-age=300', '', '/*.xml', '  Cache-Control: public, max-age=3600', '',
].join('\n'));

// ── Summary ──
const kb = xs => `${(Math.max(...xs) / 1024).toFixed(0)} KB max, ${(xs.reduce((a, b) => a + b, 0) / xs.length / 1024).toFixed(0)} KB avg`;
console.log(`Built ${pages.length + 2} pages into ${OUT.replace(ROOT + '/', '')}/ in ${Date.now() - t0} ms (site ${SITE}${SITE.includes('.example') ? ', PLACEHOLDER domain: set seo/config.json "site" before launch' : ''})`);
for (const [k, xs] of Object.entries(bytes)) console.log(`  ${k.padEnd(5)} ${String(xs.length).padStart(4)} pages, ${kb(xs)}`);
console.log(`  indexable ${report.index}, noindex ${report.noindex.length} (gate: curated in seo/tools/ and ${config.gate?.toolWords ?? 120}+ words of the tool's own text)`);
if (slugs.added) console.log(`  ${slugs.added} new slugs written to seo/slugs.json`);
if (warnings.length) console.warn(`  ${warnings.length} curated text warnings:\n    ${warnings.join('\n    ')}`);
const held = report.noindex.filter(x => !/not written yet/.test(x));
if (held.length) console.log(`  curated but held back: ${held.join('; ')}`);
if (process.argv.includes('--verbose')) console.log(report.noindex.join('\n'));
