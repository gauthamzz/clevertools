// The CleverTools look (app-store style). Styles: design/store.css, all under html[data-ui="store"] (always set in app/index.html).
// app.js keeps every flow (drop → suggestions → run → result → keep going); this file only draws:
//   the Discover page (title, featured card, three small editorial cards, icon lists, picture shelves),
//   category / all / search / recently-used pages, the icon rows used everywhere, and the tool's product-page header.
// Square icons: app/thumbs/icon/<id>.webp, made by design/thumbs/icons.mjs (npm run icons).

let K = null; // what app.js gives us (setup/init below)
const $ = s => document.querySelector(s);

// Editorial picks. Ids that don't exist are skipped, so these lists can't break the page.
const FEATURED = [
  { id: 'pdf-small', line: 'Too big to send? Make it fit in an email, in seconds.' },
  { id: 'photo-heic', line: 'iPhone photos that won’t open? Turn them into normal JPGs.' },
  { id: 'pdf-join', line: 'Put letters, forms and scans together in one tidy PDF.' },
  { id: 'pdf-sign', line: 'Sign a form without printing it. Draw or type your name.' },
  { id: 'photo-small', line: 'Make photos lighter so they send quickly.' },
  { id: 'photo-pdf', line: 'Turn photos of paper into one PDF you can send.' },
];
const MOST = ['pdf-small', 'photo-heic', 'pdf-join', 'photo-small', 'pdf-sign', 'photo-pdf', 'pdf-pages', 'photo-crop', 'pdf-rotate', 'text-count', 'photo-resize', 'calc-percent', 'text-big-print', 'pdf-unlock', 'calc-tip'];
const QUICK = ['pdf-small', 'photo-small', 'photo-heic', 'pdf-rotate', 'photo-fixdark', 'text-caps', 'pdf-unlock', 'photo-rotate'];
const SECTION = { pdf: 'For your PDFs', photo: 'For your photos', text: 'For writing', data: 'For tables and data', dev: 'For programmers', design: 'Design and colour', social: 'For social media', calc: 'Numbers, dates and money', files: 'Files and folders', safety: 'Passwords and privacy', media: 'Sound and video', check: 'Test and measure', print: 'Things to print' };
const PER = 6; // rows in an icon list: two columns of three on a laptop, three of two on a big screen

const to = n => (K.P?.on ? K.P.named(n) : `#${n}`); // plain app: #all; built pages: /all-tools/, /recent/
const tools = ids => ids.map(id => K.JOBS.get(id)).filter(Boolean);
const day = () => Math.floor(Date.now() / 864e5);
const help = j => { const h = K.pick(j.help); return h || ''; };

// ── Pieces ──
// Words that only decorate (letter avatars, the "Open" on a card, the small strip that repeats a card's name on phones) are drawn
// from data-say by CSS (store.css), so page text, search engines and screen readers get each name once.
export function iconTile(j, cls = '') {
  const c = K.CATS[j.cat], e = K.esc;
  const glyph = e(j.glyph || j.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2));
  return `<span class="sicon${cls ? ` ${cls}` : ''}" style="--c:${c.color}" aria-hidden="true"><span class="sicon__glyph" data-say="${glyph}"></span><img src="/app/thumbs/icon/${e(j.id)}.webp" width="256" height="256" loading="lazy" decoding="async" alt=""></span>`;
}
export function row(j, sub = help(j)) {
  const e = K.esc;
  return `<a class="srow press" href="${K.href(j)}" data-tool="${e(j.id)}">${iconTile(j)}<span class="srow__main"><span class="srow__text"><span class="srow__name">${e(j.name)}</span><span class="srow__sub">${e(sub)}</span></span><span class="spill" aria-hidden="true" data-say="Open"></span></span></a>`;
}
function pic(j, eyebrow) {
  const e = K.esc, c = K.CATS[j.cat];
  return `<li><a class="spic press" href="${K.href(j)}" data-tool="${e(j.id)}"><span class="spic__art" style="--c:${c.color}"><img src="/app/thumbs/${e(j.id)}.webp" width="640" height="360" loading="lazy" decoding="async" alt=""></span>
    <span class="spic__eyebrow" data-say="${e(eyebrow || c.short || c.name)}"></span><span class="spic__title">${e(j.name)}</span><span class="spic__sub">${e(help(j))}</span></a></li>`;
}
const head = (title, all = '') => `<div class="ssec__head"><h2 class="ssec__title">${K.esc(title)}</h2>${all}</div>`;
const seeAll = (k, n) => `<a class="ssec__all press" href="${K.P?.on ? K.P.hub(k) : `#cat=${k}`}" data-chip="${k}">See all${n ? ` ${n}` : ''}</a>`; // a real link: built pages go to /pdf/
const list = (title, js, all = '', sub) => js.length ? `<section class="ssec">${head(title, all)}<ul class="slist" role="list">${js.map(j => `<li>${row(j, sub?.(j))}</li>`).join('')}</ul></section>` : '';
const shelf = (title, js, eyebrow) => js.length ? `<section class="ssec">${head(title)}<ul class="sshelf" role="list">${js.map(j => pic(j, typeof eyebrow === 'function' ? eyebrow(j) : eyebrow)).join('')}</ul></section>` : '';

function hero(j, eyebrow = 'Featured tool', line = help(j), lazy = false) {
  const e = K.esc, c = K.CATS[j.cat];
  return `<a class="shero press" href="${K.href(j)}" data-tool="${e(j.id)}" style="--c:${c.color}">
    <span class="shero__art"><img src="/app/thumbs/og/${e(j.id)}.jpg" width="1200" height="630"${lazy ? ' loading="lazy"' : ''} decoding="async" alt="" onerror="this.onerror=()=>this.remove();this.src='/app/thumbs/${e(j.id)}.webp'">
    <span class="shero__strip" aria-hidden="true">${iconTile(j)}<span class="shero__strip-text"><span class="shero__strip-name" data-say="${e(j.name)}"></span><span class="shero__strip-sub" data-say="${e(help(j))}"></span></span><span class="spill" data-say="Open"></span></span></span>
    <span class="shero__text"><span class="shero__eyebrow">${e(eyebrow)}</span><span class="shero__title">${e(j.name)}</span><span class="shero__line">${e(line)}</span>
    <span class="spill spill--light" aria-hidden="true" data-say="Open"></span></span></a>`;
}
const POSE = { cheer: [598, 593], stopwatch: [751, 712], stamp: [621, 711], padlock: [818, 815] }; // the pictures' own sizes (no jump while they load)
function editorial() {
  const card = (eyebrow, title, sub, art, attrs) => `<li><${attrs.href ? `a href="${attrs.href}"` : 'button type="button"'} class="sedit press"${attrs.data ? ` ${attrs.data}` : ''}>
    <span class="sedit__text"><span class="sedit__eyebrow">${eyebrow}</span><span class="sedit__title">${title}</span><span class="sedit__sub">${sub}</span></span>
    <img class="sedit__art" src="/design/brand/poses/${art}.webp" width="${POSE[art]?.[0] || 800}" height="${POSE[art]?.[1] || 800}" alt="" loading="lazy" decoding="async"></${attrs.href ? 'a' : 'button'}></li>`;
  // The drop box above already says "bring any file", so these three say why: how many, proven, private. Each has its own pose.
  const tool = id => K.JOBS.has(id) ? K.href(K.JOBS.get(id)) : to('help');
  return `<ul class="sedits" role="list">
    ${card('All in one place', `${K.JOBS.size} free tools`, 'For PDFs, photos, words, money and more. You don’t need to sign up.', 'cheer', { href: to('all') })}
    ${card('Checked by maths', 'Proven to be right', 'Many tools come with a maths check you can read.', 'stamp', { href: K.P?.on ? K.P.named('proofs') : tool('pdf-pages') })}
    ${card('Kept private', 'Your files stay with you', 'Every tool works right here on your computer.', 'padlock', { href: K.P?.on ? K.P.named('privacy') : to('help') })}
  </ul>`;
}

// The box for store pages, right under the page title. Built pages (seo/build.mjs) already hold it, drawn by this same code.
function box() {
  let el = $('[data-store]');
  if (!el) { $('#view-home > section.hero').insertAdjacentHTML('afterend', '<div class="store" data-store></div>'); el = $('[data-store]'); }
  return el;
}
// A short fingerprint of some markup. Built pages carry data-sig="…" on what they drew, so when the app boots on a page
// that already shows exactly this, nothing is redrawn (no flash, no pictures loading twice).
export const sig = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
export function put(el, html) { if (!el) return; const s = sig(html); if (el.dataset.sig === s) return; el.innerHTML = html; el.dataset.sig = s; }

// The home drop box (store look): an editorial card on the plain raised surface; the whole card is the drop target.
// Same parts as the plain box, so Flow wires it the same way: the [data-pick] input and its label, [data-paste-text], [data-sample] buttons, the trust line.
export function dropCard(uid, samples, trust) {
  const e = K.esc;
  const ex = samples.length ? `<p class="drop__samples"><span>No file? Try one of ours:</span>${samples.map(s => `<button type="button" class="btn btn--link press" data-sample="${s.id}">${e(s.label)}</button>`).join('')}</p>` : '';
  return `<img class="sdrop__art" src="/design/brand/drop-hero.webp" alt="" fetchpriority="high" onerror="this.remove()">
    <div class="stage__view sdrop">
      <p class="stage__big sdrop__line"><span class="sdrop__a">Got a file? See what you can do with it.</span><span class="sdrop__b" aria-hidden="true">Let go to open it</span></p>
      <input type="file" id="${uid}-pick" data-pick multiple>
      <div class="drop__actions"><label for="${uid}-pick" class="btn btn--primary btn--lg press">${K.icon('i-file')}Choose a file</label>
      <button type="button" class="btn btn--secondary btn--lg press" data-paste-text>${K.icon('i-pen')}Paste or type text</button></div>
      ${ex}
      ${trust}
    </div>`;
}

// ── Pages ──
// The big title of each kind's page (also its h1 on the built page, seo/build.mjs)
export const HUB_TITLE = { pdf: 'PDF tools', photo: 'Photo and picture tools', text: 'Writing tools', data: 'Spreadsheet and data tools', dev: 'Tools for programmers', design: 'Design and colour tools', social: 'Social media tools', calc: 'Calculators and converters', files: 'File and folder tools', safety: 'Password and privacy tools', media: 'Sound and video tools', check: 'Tools to test your computer and measure things', print: 'Things to print' };
// "Tools for programmers" → "tools for programmers", but "PDF tools" stays: for "More PDF tools", "All 43 PDF tools"
const lowerTitle = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
const used = all => all.filter(j => K.RECENT[j.id]).sort((a, b) => K.RECENT[b.id] - K.RECENT[a.id]);
// What a home-view page shows, as markup: page is 'feed' (Discover), 'recent', 'hub' (with cat), 'all' or 'search'.
// Pure (no DOM): seo/build.mjs draws the built pages with it, so they match what the app draws.
export function homeParts({ all, counts, page, cat: k, query = '' }) {
  if (page === 'recent') {
    const u = used(all);
    return { title: 'Recently used', flow: false, grid: false, store: u.length ? `<section class="ssec"><ul class="slist" role="list">${u.map(j => `<li>${row(j, `Used ${K.when(K.RECENT[j.id])}`)}</li>`).join('')}</ul></section>`
      : K.prerender ? '' : `<div class="sempty">${K.mood('sleepy', 'sempty__mood')}<p class="sempty__big">Nothing here yet</p><p class="sempty__sub">Tools you use will be kept here, on this computer, so you can find them again.</p><a class="spill spill--lg" href="${to('home')}">Discover tools</a></div>` };
  }
  if (page === 'feed') {
    const f = tools(FEATURED.map(x => x.id)), pickF = FEATURED.filter(x => K.JOBS.has(x.id))[day() % Math.max(1, f.length)];
    const mine = used(all).slice(0, 6);
    const most = tools(MOST).filter(j => j.id !== pickF?.id).slice(0, PER);
    const isNew = all.filter(j => j.isNew).slice(0, 10);
    const cats = Object.entries(K.CATS).filter(([c]) => counts[c]);
    const catList = ([c, x]) => {
      const inCat = all.filter(j => j.cat === c), top = tools(MOST).filter(j => j.cat === c);
      return list(SECTION[c] || x.name, [...top, ...inCat.filter(j => !top.includes(j))].slice(0, PER), seeAll(c, inCat.length));
    };
    return { title: 'Discover', hide: true, sub: 'Free tools for PDFs, photos and more', flow: true, grid: false, store: `${editorial()}
      ${mine.length ? list('Recently used', mine, `<a class="ssec__all" href="${to('recent')}">See all</a>`, j => `Used ${K.when(K.RECENT[j.id])}`) : ''}
      ${list('Most used', most, `<a class="ssec__all" href="${to('all')}">See all</a>`)}
      ${pickF ? `<div class="sheros">${[pickF, ...FEATURED.filter(x => x !== pickF && K.JOBS.has(x.id))].map(x => hero(K.JOBS.get(x.id), 'Featured tool', x.line, true)).join('')}</div>` : ''}
      ${shelf('Quick fixes', tools(QUICK), 'Quick fix')}
      ${cats.slice(0, 3).map(catList).join('')}
      ${shelf('New and worth a try', isNew, 'New')}
      ${cats.slice(3).map(catList).join('')}` };
  }
  if (page === 'hub' && K.CATS[k]) {
    const cat = K.CATS[k], inCat = all.filter(j => j.cat === k), top = tools(MOST).filter(j => j.cat === k);
    const lead = top[0] || inCat[0], rest = [...top, ...inCat].filter((j, i, a) => j !== lead && a.indexOf(j) === i).slice(0, 8);
    return { title: HUB_TITLE[k] || cat.name, short: cat.short, flow: false, grid: `All ${inCat.length} ${lowerTitle(HUB_TITLE[k] || `${cat.name} tools`)}`,
      store: `${lead ? hero(lead, `Featured in ${cat.short || cat.name}`) : ''}${shelf('Good places to start', rest)}` };
  }
  if (page === 'search') return { title: `Results for “${query}”`, flow: false, grid: null, store: '' };
  return { title: 'All tools', flow: false, grid: `Every tool, kind by kind`, store: '' };
}
// The page's one heading. Discover also says what the site is, in a small line under the big word (seo/build.mjs uses it too)
// Just the title, no small line under it (owner, Dec 10 2026). A kind's page also carries its short name (the pill's word),
// shown instead on phones so the title is one line; the full title stays for screen readers and search engines.
// Discover shows no big title at all (owner, Dec 11 2026): it stays for screen readers and search engines only (hide).
export const heroTitle = p => p.hide ? `<span class="ht-hide">${K.esc(p.title)}</span>` : p.short && p.short !== p.title
  ? `<span class="ht-long">${K.esc(p.title)}</span><span class="ht-short" aria-hidden="true">${K.esc(p.short)}</span>` : K.esc(p.title);
// Called by renderHome in app.js (which fills the grid of rows below)
export function renderHome({ all, counts, page, cat, query }) {
  const p = homeParts({ all, counts, page, cat, query });
  const t = $('#hero-title'), want = heroTitle(p); if (t.innerHTML !== want) t.innerHTML = want;
  put(box(), p.store);
  $('#home-flow').hidden = !p.flow; // the drop box belongs to Discover; lists stand alone
  $('[data-shelf="all"]').hidden = p.grid === false;
  if (p.grid) $('[data-all-title]').textContent = p.grid;
  if (page === 'hub' || page === 'search') document.querySelectorAll('[data-nav="home"]').forEach(a => a.removeAttribute('aria-current')); // the sidebar marks the kind instead
  return p;
}

// The tool page reads like a product page: big icon, name, one line, the main button; then the box, About, Information, More in…
// time: "About 10 seconds"; aka: the words people search for, when the name doesn't say them. Pure: seo/build.mjs uses it too.
// name/sub: a preset page's own heading and line (/numbers/stone-to-kg/ is the weight converter set to stone and kg)
export function toolParts(j, { time = '', aka = '', name = '', sub = '' } = {}) {
  const e = K.esc, c = K.CATS[j.cat], type = j.input?.type, h = help(j);
  const cta = type === 'files' ? (j.input.label || (j.input.multiple ? 'Choose files' : 'Choose a file')) : type === 'text' ? 'Type or paste text' : 'Open';
  const offline = type === 'files' ? 'Your files never leave this computer' : 'Nothing you type leaves this computer';
  const n = K.counts?.[j.cat] || 0;
  return {
    head: `<span id="tool-avatar">${iconTile(j, 'sicon--xl')}</span>
    <div class="tool-head__text"><a class="shead__cat" href="${K.P?.hub ? K.P.hub(j.cat) : `#cat=${j.cat}`}" data-chip="${e(j.cat)}">${e(c.name)}</a>
      <h1 class="tool-head__title" id="tool-title">${e(name || j.name)}</h1><p class="shead__sub">${e(sub || h)}</p>
      <div class="shead__cta"><button type="button" class="spill spill--lg" data-store-open>${e(cta)}</button><p class="meta" id="byline">${e([aka, time, 'Free'].filter(Boolean).join(' · '))}</p></div></div>
    <ul class="sstats" aria-label="At a glance">
      <li><span class="sstats__k">Time</span><span class="sstats__v">${e((time || 'Instant').replace(/^About /, ''))}</span><span class="sstats__s">Typical computer</span></li>
      <li><span class="sstats__k">Price</span><span class="sstats__v">Free</span><span class="sstats__s">No sign-up</span></li>
      <li><span class="sstats__k">Offline</span><span class="sstats__v">Yes</span><span class="sstats__s">Stays on this device</span></li>
      ${j.verified ? '<li><span class="sstats__k">Checked</span><span class="sstats__v">Proven</span><span class="sstats__s">Maths proof or test</span></li>' : ''}
      <li><span class="sstats__k">Kind</span><span class="sstats__v">${e(c.short || c.name)}</span><span class="sstats__s">${n ? `${n} tools` : 'Tools'}</span></li>
    </ul>`,
    about: `<section class="sabout"><h2 class="ssec__title">About this tool</h2>${j.about ? `<p>${e(j.about)}</p>` : ''}
    ${type === 'files' ? '<p>Your original is not changed. You get a new copy.</p>' : j.about || j.verified ? '' : `<p>${e(offline)}.</p>`}${j.verified ? `<p class="sabout__ok">${K.icon('i-check')}${e(j.verified)}</p>` : ''}</section>
    <section class="sinfo-wrap"><h2 class="ssec__title">Information</h2><dl class="sinfo">
      <div><dt>Price</dt><dd>Free</dd><dd class="sinfo__more">No account, no sign-up</dd></div>
      <div><dt>Works offline</dt><dd>Yes</dd><dd class="sinfo__more">${e(offline)}</dd></div>
      <div><dt>Time</dt><dd>${e(time || 'Instant')}</dd><dd class="sinfo__more">On a typical computer</dd></div>
      <div><dt>Kind</dt><dd>${e(c.name)}</dd><dd class="sinfo__more">${n ? `${n} tools like this` : ''}</dd></div>
    </dl></section>`,
    nextTitle: `More ${lowerTitle(HUB_TITLE[j.cat] || `${c.name} tools`)}`,
    nextAll: seeAll(j.cat, n),
  };
}
export function renderTool(j, opts) {
  const p = toolParts(j, opts);
  put($('.tool-head'), p.head); put($('#about'), p.about);
  $('#next-title').textContent = p.nextTitle; put($('#next-all'), p.nextAll);
}

// ── Once ──
// What app.js (or seo/build.mjs) gives us: { JOBS, CATS, esc, icon, pick, RECENT, when, mood, P, href, prerender? }. No DOM.
export function setup(k) {
  K = k;
  if (k.counts) return; // how many tools of each kind, given when not every tool file has loaded yet (app.js: from jobs/where.js)
  const counts = {}; for (const j of K.JOBS.values()) counts[j.cat] = (counts[j.cat] || 0) + 1; K.counts = counts;
}
export function init(k) {
  setup(k);
  addEventListener('error', e => { if (e.target?.closest?.('.sicon') && e.target.tagName === 'IMG') e.target.remove(); }, true);
  document.addEventListener('click', e => {
    if (e.target.closest('[data-store-bring]')) {
      const f = $('#home-flow'); f.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      (f.querySelector('label[for$="-pick"]') || f.querySelector('button, textarea, input'))?.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('[data-store-open]')) {
      const f = $('#tool-flow'), waiting = f.querySelector('[data-state="waiting"]');
      const pickEl = waiting?.querySelector('input[type=file][data-pick]:not(.vh)');
      f.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      if (pickEl) { pickEl.click(); f.querySelector(`label[for="${pickEl.id}"]`)?.focus({ preventScroll: true }); return; }
      f.querySelector('textarea, input:not([type=file]), select, [data-save], button')?.focus({ preventScroll: true });
    }
  });
}
