// CleverTools result views: purpose-made ways to show what a tool made (PDF pages, split parts, before/after photos,
// a gallery, sound waveforms, readable text, tables, JSON, colours, codes, numbers, changes).
// Styles: design/results.css (rv-* classes, built on the ui-* tokens). No inline looks: only data custom properties.
//
// How a tool uses one: return `view` in its Result.
//   view: 'pdf' | 'parts' | 'join' | 'compare' | 'image' | 'gallery' | 'audio' | 'video'
//       | 'text' | 'diff' | 'table' | 'json' | 'swatches' | 'code' | 'number' | 'print'
//   or an object { type: 'parts', labels: ['Pages 1–3', …], files: [{ blob, name }] } with extra settings (see each view).
//   view: false turns the automatic view off.
// With no `view`, a fitting one is chosen from r.files (one PDF → its pages, several PDFs → parts, pictures → picture or
// gallery, sound → waveform, video → player, a CSV or JSON file → table or tree), unless the tool sent its own r.html.
import * as lib from './lib.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const REDUCED = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// A token's real colour (tokens use light-dark(), which a canvas can't read): ask the browser through a hidden probe.
const css = (el, name) => { const p = document.createElement('span'); p.hidden = true; p.style.color = `var(${name})`; el.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
const time = s => { if (!isFinite(s)) return ''; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const extOf = n => (String(n || '').match(/\.([^.]+)$/)?.[1] || '').toUpperCase();

// ── What kind of file is a result? ──
export function kindOf(f) {
  const t = f?.blob?.type || '', n = f?.name || '';
  if (t === 'application/pdf' || /\.pdf$/i.test(n)) return 'pdf';
  if (t.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp|ico|tiff?|svg|heic)$/i.test(n)) return 'image';
  if (t.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|oga|flac|aac|opus|weba)$/i.test(n)) return 'audio';
  if (t.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(n)) return 'video';
  if (/csv/.test(t) || /\.(csv|tsv)$/i.test(n)) return 'csv';
  if (/json/.test(t) || /\.json$/i.test(n)) return 'json';
  return 'other';
}

// ── Choosing a view ──
// consumes: which plain Result parts the view shows itself, so app.js doesn't show them twice.
// (The size change, before → after, is drawn by the result frame in app.js, so no view draws it.)
const CONSUMES = {
  pdf: ['preview'], parts: ['preview'], join: ['preview'], compare: ['preview'], image: ['preview'], gallery: ['preview'],
  audio: ['html'], video: ['html'], text: ['text'], diff: ['text'], table: ['table'], json: ['text'],
  swatches: ['html', 'rows', 'preview', 'text'], code: ['html', 'preview'], number: ['value', 'rows', 'headline-live'], social: ['preview'], print: [],
};
const PER_FILE = new Set(['parts', 'gallery']); // views with their own Save on every file
export function pick(r, live = false) {
  if (!r || r.view === false) return null;
  let v = typeof r.view === 'string' ? { type: r.view } : r.view ? { ...r.view } : null;
  if (!v) {
    const files = r.files || [];
    const kinds = [...new Set(files.map(kindOf))];
    if (!live && !r.html && files.length && kinds.length === 1) {
      const k = kinds[0], one = files.length === 1;
      if (k === 'pdf') v = { type: one ? 'pdf' : 'parts' };
      else if (k === 'image') v = { type: one ? 'image' : 'gallery' };
      else if (one && (k === 'audio' || k === 'video')) v = { type: k };
      else if (one && k === 'csv' && !r.table && r.text == null && files[0].blob.size < 5e6) v = { type: 'table' };
      else if (one && k === 'json' && r.text == null && files[0].blob.size < 5e6) v = { type: 'json' };
    }
    if (!v && r.table && !r.html) v = { type: 'table' };
    if (!v && !live && typeof r.text === 'string' && r.text.trim() && !files.some(f => kindOf(f) !== 'other')) v = { type: 'text' };
    if (!v && !r.html && (r.rows?.length || (r.value != null && typeof r.value !== 'object'))) v = { type: 'print' };
    if (!v) return null;
  }
  if (!VIEWS[v.type]) return null;
  v.consumes = new Set(CONSUMES[v.type] || []);
  v.perFile = PER_FILE.has(v.type) && (v.files || r.files || []).length > 1;
  return v;
}
// The empty slot app.js puts in the result; mount() fills it.
export const slot = v => `<div class="rv rv--${esc(v.type)}" data-rv></div>`;
export async function mount(root, r, ctx = {}) {
  const el = root.querySelector('[data-rv]'); if (!el) return;
  const v = pick(r, ctx.live); if (!v) return;
  try { await VIEWS[v.type](el, v, r, ctx); }
  catch (e) { // never lose the result over a preview: fall back to the plain picture
    console.warn('result view', v.type, e);
    el.innerHTML = r.preview ? `<img class="result-pic" src="${r.preview}" alt="Preview of the result" decoding="async">` : '';
  }
}

// ── Shared pieces ──
const docs = new WeakMap(); // one pdf.js document per blob
const pdfDoc = blob => { if (!docs.has(blob)) docs.set(blob, lib.openPdf(blob)); return docs.get(blob); };
// Page thumbnails: drawn only when they scroll near the screen, in batches, across several pdf.js workers
// (lib.renderPages; each picture appears as soon as it is ready). Their object URLs are let go once the view is gone.
const thumbURLs = new Map(); // img → object URL
let sweeper = 0;
function sweep() {
  for (const [img, u] of thumbURLs) if (!img.isConnected) { URL.revokeObjectURL(u); thumbURLs.delete(img); }
  if (!thumbURLs.size) { clearInterval(sweeper); sweeper = 0; }
}
function lazyPages(container, blob, width = 260) {
  sweep();
  const queue = []; let busy = false;
  const pump = async () => {
    if (busy) return; busy = true;
    while (queue.length) {
      await new Promise(r => setTimeout(r, 30)); // let the pages that scrolled in together go in one batch (each batch starts its own workers)
      const batch = queue.splice(0, 24).filter(i => i.isConnected); if (!batch.length) continue;
      const byPage = new Map(batch.map(i => [+i.dataset.page, i]));
      try {
        await lib.renderPages(blob, [...byPage.keys()], { width: Math.round(width * Math.min(2, devicePixelRatio || 1)), quality: 0.8, onPage: (_, b, p) => {
          const img = byPage.get(p); if (!img?.isConnected) return;
          const u = lib.url(b); img.src = u; thumbURLs.set(img, u);
          img.decode().catch(() => {}).then(() => img.closest('.rv-thumb')?.classList.add('is-ready'));
        } });
      } catch { batch.forEach(i => i.closest('.rv-thumb')?.classList.add('is-broken')); }
    }
    busy = false;
    sweeper ||= setInterval(sweep, 20000);
  };
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); } pump(); }, { rootMargin: '300px' });
  container.querySelectorAll('img[data-page]').forEach(i => io.observe(i));
}
const pageThumb = (n, label = `Page ${n}`, button = true, shown = n) => `<${button ? 'button type="button"' : 'span'} class="rv-thumb press" data-n="${n}"${button ? ` aria-label="${esc(label)}, see it bigger"` : ''}>
  <span class="rv-thumb__paper"><img data-page="${n}" alt=""></span><span class="rv-thumb__no" aria-hidden="true">${shown}</span></${button ? 'button' : 'span'}>`;

// A big look at one page or picture, with Previous / Next. show(i) → { src, title } (may be async).
function lightbox(count, show, start = 0, what = 'page') {
  const d = document.createElement('dialog');
  d.className = 'rv-box';
  d.setAttribute('aria-label', `See the ${what} bigger`);
  d.innerHTML = `<div class="rv-box__bar"><p class="rv-box__title" aria-live="polite"></p>
    <button type="button" class="btn btn--secondary btn--sm press" data-close>${icon('i-x')}Close</button></div>
    <div class="rv-box__pic rv-checker"><span class="spinner" aria-hidden="true"></span><img alt=""></div>
    ${count > 1 ? `<div class="rv-box__nav"><button type="button" class="btn btn--secondary press" data-prev>${icon('i-left')}Previous</button>
    <button type="button" class="btn btn--secondary press" data-next>Next${icon('i-go')}</button></div>` : ''}`;
  document.body.append(d);
  let i = start, seq = 0;
  const img = d.querySelector('img'), title = d.querySelector('.rv-box__title');
  const go = async k => {
    i = Math.max(0, Math.min(count - 1, k)); const n = ++seq;
    d.classList.add('is-loading');
    const prev = d.querySelector('[data-prev]'), next = d.querySelector('[data-next]');
    if (prev) prev.disabled = i === 0; if (next) next.disabled = i === count - 1;
    const it = await show(i); if (n !== seq) return;
    title.textContent = it.title; img.alt = it.title; img.src = it.src;
    await img.decode().catch(() => {}); if (n === seq) d.classList.remove('is-loading');
  };
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
  d.querySelector('[data-prev]')?.addEventListener('click', () => go(i - 1));
  d.querySelector('[data-next]')?.addEventListener('click', () => go(i + 1));
  d.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') go(i - 1); else if (e.key === 'ArrowRight') go(i + 1); });
  d.addEventListener('click', e => { if (e.target === d) d.close(); }); // click outside the picture
  d.addEventListener('close', () => d.remove());
  d.showModal(); go(i);
}

// Print just one part of the page (a QR code, a table, the text).
function printOnly(el) {
  const root = document.documentElement, sheet = document.createElement('div');
  sheet.className = 'rv-print-sheet';
  sheet.append(el.cloneNode(true));
  sheet.querySelectorAll('button, .btn, [data-rv-print], input[type="range"]').forEach(x => x.remove());
  sheet.querySelectorAll('details').forEach(d => (d.open = true));
  document.body.append(sheet); root.classList.add('rv-printing');
  const off = () => { sheet.remove(); root.classList.remove('rv-printing'); removeEventListener('afterprint', off); };
  addEventListener('afterprint', off);
  print(); setTimeout(off, 1000);
}
const printBtn = (what = 'it') => `<button type="button" class="btn btn--secondary btn--sm press" data-rv-print>${icon('i-file')}Print ${esc(what)}</button>`;
// motion v7: "Copy" and "Copied" share one grid cell (components.css .swap) and cross-fade, so the button never changes size
const swapHTML = inner => `<span class="swap"><span class="swap__a">${inner}</span><span class="swap__b" aria-hidden="true">${icon('i-check')}Copied</span></span>`;
const copyBtn = (label = 'Copy') => `<button type="button" class="btn btn--secondary btn--sm press" data-rv-copy>${swapHTML(`${icon('i-copy')}${esc(label)}`)}</button>`;
function copied(b) { if (!b.querySelector(':scope > .swap')) b.innerHTML = swapHTML(b.innerHTML); b.classList.add('is-done'); clearTimeout(b._done); b._done = setTimeout(() => b.classList.remove('is-done'), 1600); }
const saveOne = f => lib.saveAll([f]);

// A picture any browser can show: TIFF, HEIC, ICO and friends are turned into PNG first.
// → { src: what to show in the box, full: the picture at full size (for the close-up), w, h }.
// fit: the box's long side in screen pixels. A picture much bigger than that is shown from a copy about that size, made
// in the picture worker (lib.imageThumb): a 6016 × 6016 photo in a 295 px box made the GPU decode it all, stalling frames
// (and Save) on phones. Lossless PNG, so the copy shows the same detail at that size.
async function showable(blob, name = '', fit = 0) {
  const u = lib.url(blob);
  const ok = await new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0 ? { w: i.naturalWidth, h: i.naturalHeight } : null); i.onerror = () => res(null); i.src = u; });
  if (ok) {
    if (fit && Math.max(ok.w, ok.h) > fit * 1.25 && await still(blob)) { try { return { src: lib.url(await lib.imageThumb(blob, Math.round(fit))), full: u, ...ok }; } catch { /* show the full one */ } }
    return { src: u, full: u, ...ok };
  }
  URL.revokeObjectURL(u);
  const bmp = await lib.decode(new File([blob], name || 'picture', { type: blob.type }));
  const src = lib.url(await lib.toBlob(lib.draw(bmp, { maxEdge: 2000 }), 'image/png'));
  const out = { src, full: src, w: bmp.width, h: bmp.height };
  bmp.close?.();
  return out;
}
// Not a moving picture (a GIF, or a PNG/WebP with frames): a copy would only keep the first frame.
async function still(blob) {
  if (/gif/.test(blob.type || '')) return false;
  const head = new TextDecoder('latin1').decode(await blob.slice(0, 4096).arrayBuffer());
  return !head.startsWith('GIF8') && !/acTL|ANIM/.test(head);
}
// About twice the size the box is drawn at (sharp on any screen; a box is never more than ~70% of the window high).
const fitFor = (el, tall = 0.7) => 2 * Math.max(el.clientWidth || 0, innerHeight * tall, 240);

const VIEWS = {};

// ══ PDF: every page as a picture you can open bigger ══
// view: { type: 'pdf', file?: index into r.files (default 0), max?: pages shown (default 60) }
// A PDF locked with a password can't be drawn: look for /Encrypt in its start and end (where the trailer is).
async function locked(blob) {
  const part = async (a, b) => new TextDecoder('latin1').decode(await blob.slice(a, b).arrayBuffer());
  const n = blob.size, head = await part(0, Math.min(n, 65536)), tail = n > 65536 ? await part(Math.max(65536, n - 131072), n) : '';
  return /\/Encrypt\b/.test(head + tail);
}
const lockedCard = f => `<div class="rv-locked"><span class="rv-locked__icon" aria-hidden="true">${icon('i-lock')}</span>
  <span class="rv-locked__body"><span class="rv-locked__name">${esc(f.name)}</span><span class="rv-meta">Locked with your password · ${esc(lib.size(f.blob.size))}</span></span>
  <button type="button" class="btn btn--secondary btn--sm press" data-save-locked>${icon('i-save')}Save</button></div>`;
VIEWS.pdf = async (el, v, r) => {
  const f = r.files[v.file || 0]; if (!f) return;
  if (await locked(f.blob)) { el.innerHTML = lockedCard(f); el.querySelector('[data-save-locked]').addEventListener('click', () => saveOne(f)); return; }
  el.innerHTML = `<div class="rv-pdf"><p class="rv-meta"><span data-count>Reading the pages…</span> · ${esc(lib.size(f.blob.size))}</p><ol class="rv-pages" role="list"></ol></div>`;
  const doc = await pdfDoc(f.blob), n = doc.numPages, max = Math.min(n, v.max || 60);
  el.querySelector('[data-count]').textContent = lib.plural(n, 'page');
  const list = el.querySelector('.rv-pages');
  list.innerHTML = Array.from({ length: max }, (_, k) => `<li>${pageThumb(k + 1, `Page ${k + 1} of ${n}`)}</li>`).join('')
    + (n > max ? `<li class="rv-more">and ${lib.plural(n - max, 'more page')}</li>` : '');
  if (n === 1) list.classList.add('rv-pages--one');
  lazyPages(list, f.blob, n === 1 ? 520 : 260);
  list.addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return;
    lightbox(n, async i => ({ src: await lib.renderPage(doc, i + 1, Math.min(1600, innerWidth * devicePixelRatio)), title: `Page ${i + 1} of ${n}` }), +b.dataset.n - 1); });
};

// ══ Parts: several PDFs (split), each with its pages, page numbers and its own Save ══
// view: { type: 'parts', files?: the separate PDFs when r.files is one ZIP, labels?: ['Pages 1–3', …] }
VIEWS.parts = async (el, v, r) => {
  const files = (v.files || r.files || []).filter(f => kindOf(f) === 'pdf');
  const MAX = 40, shown = files.slice(0, MAX);
  const range = (f, k) => v.labels?.[k] || (m => m ? (m[2] ? `Pages ${m[1]}–${m[2]}` : `Page ${m[1]}`) : null)(f.name.match(/pages?-(\d+)(?:-(\d+))?\.pdf$/i)) || f.name;
  el.innerHTML = `<ol class="rv-parts" role="list">${shown.map((f, k) => `<li class="rv-part">
      <div class="rv-part__pages" data-part="${k}"></div>
      <div class="rv-part__body"><p class="rv-part__title">Part ${k + 1}<span class="rv-part__range">${esc(range(f, k))}</span></p>
        <p class="rv-meta" data-meta>${esc(lib.size(f.blob.size))}</p></div>
      <button type="button" class="btn btn--secondary btn--sm press" data-save-part="${k}">${icon('i-save')}Save<span class="vh"> part ${k + 1}</span></button>
    </li>`).join('')}</ol>${files.length > MAX ? `<p class="rv-meta">and ${lib.plural(files.length - MAX, 'more part')}. Save them all to get every one.</p>` : ''}`;
  el.addEventListener('click', e => { const b = e.target.closest('[data-save-part]'); if (b) saveOne(shown[+b.dataset.savePart]); });
  await lib.parallel(shown, async (f, k) => {
    const box = el.querySelector(`[data-part="${k}"]`);
    try {
      if (await locked(f.blob)) { box.innerHTML = `<span class="rv-locked__icon" aria-hidden="true">${icon('i-lock')}</span>`; box.closest('.rv-part').querySelector('[data-meta]').textContent = `Locked with your password · ${lib.size(f.blob.size)}`; return; }
      const doc = await pdfDoc(f.blob), n = doc.numPages, show = Math.min(n, 3);
      box.closest('.rv-part').querySelector('[data-meta]').textContent = `${lib.plural(n, 'page')} · ${lib.size(f.blob.size)}`;
      const m = f.name.match(/pages?-(\d+)(?:-(\d+))?\.pdf$/i), from = m && (m[2] ? +m[2] - +m[1] + 1 : 1) === n ? +m[1] - 1 : 0; // number the pages as they were in the original
      box.innerHTML = Array.from({ length: show }, (_, i) => pageThumb(i + 1, `Part ${k + 1}, page ${from + i + 1}`, true, from + i + 1)).join('') + (n > 1 ? `<span class="rv-part__more" aria-hidden="true">${n > show ? `<span class="rv-part__wide">+${n - show}</span>` : ''}<span class="rv-part__narrow">+${n - 1}</span></span>` : '');
      lazyPages(box, f.blob, 160);
      box.addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return;
        lightbox(n, async i => ({ src: await lib.renderPage(doc, i + 1, Math.min(1600, innerWidth * devicePixelRatio)), title: `Part ${k + 1} · page ${from + i + 1}${from ? '' : ` of ${n}`}` }), +b.dataset.n - 1); });
    } catch { box.innerHTML = `<span class="rv-part__more">PDF</span>`; }
  }, 3);
};

// ══ Join: the order you put things in (change it and join again), then the result ══
// view: { type: 'join', then?: the view for the result (default: chosen from the file) }
// The order of several files: thumbnails, Earlier / Later buttons, and drag. onChange(items) after every move.
// Used before running (orderPicker, from app.js setup) and on the Join result.
function orderList(sec, start, onChange, head = 'In this order') {
  let items = [...start];
  sec.className = 'rv-order';
  sec.setAttribute('aria-label', 'The order');
  sec.innerHTML = `<p class="rv-order__head">${esc(head)} <span class="rv-meta">Drag them, or use Earlier and Later, to change it</span></p>
    <ol class="rv-order__list" role="list" data-order></ol><p class="vh" aria-live="polite" data-said></p>`;
  const list = sec.querySelector('[data-order]'), said = sec.querySelector('[data-said]');
  const draw = () => {
    list.innerHTML = items.map((it, k) => `<li class="rv-order__item" draggable="true" data-k="${k}">
      <span class="rv-order__no" aria-hidden="true">${k + 1}</span>
      <span class="rv-order__pic${it.preview ? '' : ' rv-order__pic--none'}">${it.preview ? `<img src="${it.preview}" alt="">` : esc(extOf(it.name) || 'FILE')}</span>
      <span class="rv-order__name">${esc(it.name || `File ${k + 1}`)}${it.pages ? `<span class="rv-meta">${lib.plural(it.pages, 'page')}</span>` : ''}</span>
      <span class="rv-order__move">
        <button type="button" class="btn btn--tonal btn--sm press" data-up="${k}" ${k === 0 ? 'disabled' : ''} aria-label="Move ${esc(it.name)} earlier">${icon('i-left')}<span aria-hidden="true">Earlier</span></button>
        <button type="button" class="btn btn--tonal btn--sm press" data-down="${k}" ${k === items.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(it.name)} later"><span aria-hidden="true">Later</span>${icon('i-go')}</button>
      </span></li>`).join('');
  };
  const move = (k, to, focus) => {
    if (to < 0 || to >= items.length || to === k) return;
    const was = new Map(items.map((x, i) => [x, list.children[i]?.getBoundingClientRect().top])); // motion v7: FLIP, where each row was
    const [it] = items.splice(k, 1); items.splice(to, 0, it); draw();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) items.forEach((x, i) => {
      const li = list.children[i], dy = (was.get(x) ?? 0) - (li?.getBoundingClientRect().top ?? 0);
      if (!li || Math.abs(dy) < 1) return;
      if (x === it) li.style.zIndex = 1; // the moved row travels above the others
      li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: x === it ? 260 : 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }).onfinish = () => { li.style.zIndex = ''; };
    });
    said.textContent = `${it.name} is now number ${to + 1} of ${items.length}.`;
    if (focus) (list.querySelector(`[data-${focus}="${to}"]:not([disabled])`) || list.querySelector(`[data-${focus === 'up' ? 'down' : 'up'}="${to}"]`))?.focus();
    onChange(items.slice());
  };
  list.addEventListener('click', e => {
    const u = e.target.closest('[data-up]'), d = e.target.closest('[data-down]');
    if (u) move(+u.dataset.up, +u.dataset.up - 1, 'up'); else if (d) move(+d.dataset.down, +d.dataset.down + 1, 'down');
  });
  let from = null;
  list.addEventListener('dragstart', e => { const li = e.target.closest('[data-k]'); if (!li) return; from = +li.dataset.k; li.classList.add('is-dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(from)); });
  list.addEventListener('dragover', e => { if (from == null) return; e.preventDefault(); list.querySelectorAll('.is-over').forEach(x => x.classList.remove('is-over')); e.target.closest('[data-k]')?.classList.add('is-over'); });
  list.addEventListener('drop', e => { e.preventDefault(); const li = e.target.closest('[data-k]'); if (li && from != null) move(from, +li.dataset.k); from = null; });
  list.addEventListener('dragend', () => { from = null; list.querySelectorAll('.is-over,.is-dragging').forEach(x => x.classList.remove('is-over', 'is-dragging')); });
  draw();
  // Pictures and page counts that arrive after the list is drawn go into their row in place (no redraw: focus and drag stay put)
  start.forEach(it => it.later?.then(() => {
    const li = sec.isConnected && list.children[items.indexOf(it)]; if (!li) return;
    const pic = li.querySelector('.rv-order__pic');
    if (it.preview) { pic.classList.remove('rv-order__pic--none'); pic.innerHTML = `<img src="${it.preview}" alt="">`; }
    const name = li.querySelector('.rv-order__name');
    if (it.pages && !name.querySelector('.rv-meta')) name.insertAdjacentHTML('beforeend', `<span class="rv-meta">${lib.plural(it.pages, 'page')}</span>`);
  }).catch(() => {}));
}
// Before running: app.js puts <div data-order-pick> in the settings form of a tool with `order: true`.
export function orderPicker(box, items, onChange) {
  if (!box || !items || items.length < 2) return;
  try { orderList(box, items, onChange, 'They will go in this order'); } catch (e) { console.warn('order picker', e); }
}

// ══ Join: the order you put things in (change it and join again), then the result ══
// view: { type: 'join', then?: the view for the result (default: chosen from the file) }
VIEWS.join = async (el, v, r, ctx) => {
  const items = ctx.items || [];
  el.innerHTML = `${items.length > 1 ? `<section data-order-sec></section>
      <p class="rv-order__again" data-again hidden><button type="button" class="btn btn--primary press" data-rejoin>${icon('i-again')}Join them again in this order</button></p>` : ''}<div data-then></div>`;
  if (items.length > 1) {
    let now = items.slice();
    orderList(el.querySelector('[data-order-sec]'), items, next => { now = next; el.querySelector('[data-again]').hidden = !ctx.rerun || next.every((it, k) => it === items[k]); });
    el.querySelector('[data-rejoin]').addEventListener('click', () => ctx.rerun(now));
  }
  const then = el.querySelector('[data-then]');
  const auto = pick({ ...r, view: v.then || undefined });
  if (auto && auto.type !== 'join') { then.className = `rv rv--${auto.type}`; await VIEWS[auto.type](then, auto, r, ctx); }
};

// ══ Before and after: a slider over the two pictures ══
// view: { type: 'compare', before?: Blob (default: the picture the person gave), labels?: ['Before', 'After'] }
VIEWS.compare = async (el, v, r, ctx) => {
  const f = r.files?.[0], src = v.before || ctx.items?.find(i => lib.IMAGE_KINDS.has(i.kind))?.file;
  if (!f || !src || (r.files.length > 1 && !v.before)) return VIEWS[r.files?.length > 1 ? 'gallery' : 'image'](el, v, r, ctx);
  const fit = Math.min(3200, fitFor(el)); // the frame is never wider than el nor taller than 70% of the window
  const [a, b] = await Promise.all([showable(src, src.name, fit), showable(f.blob, f.name, fit)]);
  const [la, lb] = v.labels || ['Before', 'After'];
  // Two big buttons first (easy to press, no dragging); the slider is the second way to look.
  el.innerHTML = `<figure class="rv-cmp" data-mode="after">
    <div class="rv-cmp__modes" role="group" aria-label="What to show">
      <button type="button" class="btn btn--secondary press" data-mode-btn="before" aria-pressed="false">${esc(la)}</button>
      <button type="button" class="btn btn--secondary press" data-mode-btn="after" aria-pressed="true">${esc(lb)}</button>
      <button type="button" class="btn btn--secondary press" data-mode-btn="slide" aria-pressed="false">Slide between them</button>
    </div>
    <div class="rv-cmp__frame rv-checker" style="--pos:0%;--ratio:${b.w} / ${b.h}">
      <img class="rv-cmp__img" src="${a.src}" alt="${esc(la)}">
      <img class="rv-cmp__img rv-cmp__img--after" src="${b.src}" alt="${esc(lb)}">
      <span class="rv-cmp__line" aria-hidden="true"><span class="rv-cmp__knob">${icon('i-left')}${icon('i-go')}</span></span>
      <span class="rv-cmp__tag" aria-hidden="true">${esc(la)}</span><span class="rv-cmp__tag rv-cmp__tag--after" aria-hidden="true">${esc(lb)}</span>
      <input class="rv-cmp__range" type="range" min="0" max="100" step="1" value="50" tabindex="-1" aria-label="Slide to compare. Left shows ${esc(la.toLowerCase())}, right shows ${esc(lb.toLowerCase())}." aria-valuetext="Half and half">
    </div>
    <figcaption class="rv-meta">${b.w.toLocaleString()} × ${b.h.toLocaleString()} pixels · ${esc(lib.size(f.blob.size))}${extOf(f.name) ? ` · ${esc(extOf(f.name))}` : ''}</figcaption>
  </figure>`;
  const fig = el.querySelector('.rv-cmp'), frame = el.querySelector('.rv-cmp__frame'), range = el.querySelector('.rv-cmp__range');
  const pos = p => frame.style.setProperty('--pos', `${p}%`);
  const mode = m => {
    fig.dataset.mode = m;
    el.querySelectorAll('[data-mode-btn]').forEach(x => x.setAttribute('aria-pressed', x.dataset.modeBtn === m));
    range.tabIndex = m === 'slide' ? 0 : -1;
    pos(m === 'before' ? 100 : m === 'after' ? 0 : range.value);
  };
  el.querySelector('.rv-cmp__modes').addEventListener('click', e => { const x = e.target.closest('[data-mode-btn]'); if (x) mode(x.dataset.modeBtn); });
  range.addEventListener('input', () => {
    pos(range.value);
    range.setAttribute('aria-valuetext', range.value < 5 ? `All ${lb.toLowerCase()}` : range.value > 95 ? `All ${la.toLowerCase()}` : `${range.value}% ${la.toLowerCase()}`);
  });
  frame.classList.toggle('is-tall', b.h > b.w * 1.15);
};

// ══ One picture: on a see-through pattern, with its size ══
VIEWS.image = async (el, v, r) => {
  const f = r.files?.[v.file || 0]; if (!f) return;
  const p = await showable(f.blob, f.name, Math.min(3200, fitFor(el, 0.6))); // the box: up to 60% of the window high; full size in the close-up
  el.innerHTML = `<figure class="rv-img"><button type="button" class="rv-img__pic rv-checker press" aria-label="See the picture bigger"><img src="${p.src}" width="${p.w}" height="${p.h}" decoding="async" alt="The picture we made"></button>
    <figcaption class="rv-meta">${p.w.toLocaleString()} × ${p.h.toLocaleString()} pixels · ${esc(lib.size(f.blob.size))}${extOf(f.name) ? ` · ${esc(extOf(f.name))}` : ''}</figcaption></figure>`;
  el.querySelector('.rv-img__pic').addEventListener('click', () => lightbox(1, () => ({ src: p.full, title: f.name }), 0, 'picture'));
};

// ══ Many pictures: a gallery, each with its own Save ══
VIEWS.gallery = async (el, v, r) => {
  const files = (v.files || r.files || []).filter(f => kindOf(f) === 'image');
  const MAX = 60, shown = files.slice(0, MAX), pics = [];
  el.innerHTML = `<ul class="rv-gallery" role="list">${shown.map((f, k) => `<li class="rv-gallery__item">
      <button type="button" class="rv-gallery__pic rv-checker press" data-open="${k}" aria-label="See ${esc(f.name)} bigger"><span class="spinner" aria-hidden="true"></span></button>
      <span class="rv-gallery__name" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="rv-meta" data-meta>${esc(lib.size(f.blob.size))}</span>
      <button type="button" class="btn btn--secondary btn--sm press" data-save-pic="${k}">${icon('i-save')}Save<span class="vh"> ${esc(f.name)}</span></button></li>`).join('')}</ul>
    ${files.length > MAX ? `<p class="rv-meta">and ${lib.plural(files.length - MAX, 'more picture')}. Save them all to get every one.</p>` : ''}`;
  el.addEventListener('click', e => {
    const s = e.target.closest('[data-save-pic]'); if (s) return saveOne(shown[+s.dataset.savePic]);
    const o = e.target.closest('[data-open]'); if (o) lightbox(shown.length, async i => ({ src: (await pics[i])?.full || '', title: `${shown[i].name} · ${i + 1} of ${shown.length}` }), +o.dataset.open, 'picture');
  });
  await lib.parallel(shown, async (f, k) => {
    const box = el.querySelector(`[data-open="${k}"]`);
    pics[k] = showable(f.blob, f.name, 560).catch(() => null); // a cell is ~10–16rem wide: shown from a copy ~2× that, full size in the close-up
    const p = await pics[k];
    if (!p) { box.innerHTML = `<span class="rv-gallery__ext">${esc(extOf(f.name))}</span>`; return; }
    box.innerHTML = `<img src="${p.src}" alt="" loading="lazy">`;
    box.closest('li').querySelector('[data-meta]').textContent = `${p.w} × ${p.h} · ${lib.size(f.blob.size)}`;
  }, 4);
};

// ══ Sound: the waveform with a player; click the waveform to jump there ══
// view: { type: 'audio', before?: true (also show the recording the person gave, to hear the difference) }
async function peaks(blob, n) {
  if (blob.size > 150e6) return null;
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const buf = await new AC(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
  const ch = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const len = buf.length, step = Math.max(1, Math.floor(len / n)), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0; const s = i * step, e = Math.min(len, s + step), jump = Math.max(1, Math.floor((e - s) / 400)); // sample at most 400 points per bar
    for (const d of ch) for (let j = s; j < e; j += jump) { const x = Math.abs(d[j]); if (x > m) m = x; }
    out[i] = m;
  }
  return { bars: out, duration: buf.duration };
}
// A big Play / Pause button with "0:12 of 0:42" (for sound and video).
function playButton(media, box, what = 'it') {
  box.innerHTML = `<button type="button" class="btn btn--primary btn--lg press rv-play__btn" aria-pressed="false">${PLAY}<span data-word>Play ${esc(what)}</span></button>
    <span class="rv-play__time num" aria-live="off"><span data-now>0:00</span> of <span data-len>…</span></span>`;
  const btn = box.querySelector('button'), word = box.querySelector('[data-word]');
  const sync = () => {
    const on = !media.paused && !media.ended;
    btn.setAttribute('aria-pressed', on); btn.querySelector('svg').outerHTML = on ? PAUSE : PLAY;
    word.textContent = on ? 'Pause' : media.currentTime > 0 && !media.ended ? 'Carry on playing' : `Play ${what}`;
  };
  const clock = () => { box.querySelector('[data-now]').textContent = time(media.currentTime) || '0:00'; if (isFinite(media.duration)) box.querySelector('[data-len]').textContent = time(media.duration); };
  btn.addEventListener('click', () => media.paused || media.ended ? media.play().catch(() => {}) : media.pause());
  for (const e of ['play', 'pause', 'ended']) media.addEventListener(e, sync);
  for (const e of ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked']) media.addEventListener(e, clock);
}
const PLAY = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/></svg>';
const PAUSE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z" fill="currentColor" stroke="none"/></svg>';

function wave(row, blob, label, what = 'it') {
  row.innerHTML = `${label ? `<p class="rv-wave__label">${esc(label)}</p>` : ''}
    <div class="rv-wave__pic"><canvas aria-hidden="true"></canvas><span class="spinner" aria-hidden="true"></span>
      <input class="rv-wave__seek" type="range" min="0" max="1000" step="1" value="0" aria-label="${esc(label ? `${label}: where to play from` : 'Where to play from')}"></div>
    <div class="rv-play"></div>
    <audio preload="metadata" src="${lib.url(blob)}"></audio>`;
  const cv = row.querySelector('canvas'), au = row.querySelector('audio'), pic = row.querySelector('.rv-wave__pic'), seek = row.querySelector('.rv-wave__seek');
  playButton(au, row.querySelector('.rv-play'), what);
  let data = null;
  const paint = () => {
    if (au.duration && document.activeElement !== seek) { seek.value = Math.round(au.currentTime / au.duration * 1000); }
    seek.setAttribute('aria-valuetext', `${time(au.currentTime) || '0:00'} of ${time(au.duration) || '…'}`);
    if (!data || !cv.isConnected) return;
    const dpr = devicePixelRatio || 1, W = Math.max(1, cv.clientWidth), H = Math.max(1, cv.clientHeight);
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const bars = Math.max(20, Math.floor(W / 4)), bw = W / bars, top = Math.max(...data.bars) || 1;
    const done = au.duration ? au.currentTime / au.duration : 0;
    const on = css(row, '--accent') || '#356410', off = css(row, '--line-strong') || '#8A8680';
    for (let i = 0; i < bars; i++) {
      const v = data.bars[Math.floor(i / bars * data.bars.length)] / top, h = Math.max(2, v * (H - 4));
      g.fillStyle = i / bars < done ? on : off;
      g.fillRect(i * bw + 0.5, (H - h) / 2, Math.max(1, bw - 1.5), h);
    }
  };
  let raf = 0;
  const loop = () => { paint(); if (!au.paused && row.isConnected) raf = requestAnimationFrame(loop); };
  au.addEventListener('play', () => { cancelAnimationFrame(raf); loop(); });
  for (const e of ['timeupdate', 'seeked', 'loadedmetadata']) au.addEventListener(e, paint);
  seek.addEventListener('input', () => { if (au.duration) au.currentTime = seek.value / 1000 * au.duration; paint(); });
  new ResizeObserver(paint).observe(cv);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint);
  return peaks(blob, 1200).then(d => { data = d; pic.classList.add('is-ready'); paint(); return d; }).catch(() => { pic.classList.add('is-broken'); return null; });
}
VIEWS.audio = async (el, v, r, ctx) => {
  const f = r.files?.find(x => kindOf(x) === 'audio'); if (!f) return;
  const src = v.before ? ctx.items?.find(i => i.kind === 'audio' || i.kind === 'video')?.file : null;
  el.innerHTML = `<div class="rv-wave" data-after></div>${src ? '<div class="rv-wave rv-wave--before" data-before></div>' : ''}<p class="rv-meta" data-meta>${esc(extOf(f.name))} · ${esc(lib.size(f.blob.size))}</p>`;
  const jobs = [wave(el.querySelector('[data-after]'), f.blob, src ? 'The new recording' : '', src ? 'the new one' : 'it')];
  if (src) jobs.push(wave(el.querySelector('[data-before]'), src, 'Your original, to compare', 'the original'));
  const [d] = await Promise.all(jobs);
  if (d) el.querySelector('[data-meta]').textContent = `${time(d.duration)} long · ${extOf(f.name)} · ${lib.size(f.blob.size)}`;
};

// ══ Video: a player with its length and picture size ══
VIEWS.video = async (el, v, r) => {
  const f = r.files?.find(x => kindOf(x) === 'video'); if (!f) return;
  el.innerHTML = `<figure class="rv-video"><video controls playsinline preload="metadata" class="ui-media" src="${lib.url(f.blob)}" aria-label="The video"></video>
    <div class="rv-play"></div>
    <figcaption class="rv-meta" data-meta>${esc(extOf(f.name))} · ${esc(lib.size(f.blob.size))}</figcaption></figure>`;
  const vid = el.querySelector('video');
  playButton(vid, el.querySelector('.rv-play'), 'the video');
  vid.addEventListener('loadedmetadata', () => {
    el.querySelector('[data-meta]').textContent = [isFinite(vid.duration) ? `${time(vid.duration)} long` : '', vid.videoWidth ? `${vid.videoWidth} × ${vid.videoHeight}` : '', extOf(f.name), lib.size(f.blob.size)].filter(Boolean).join(' · ');
  }, { once: true });
};

// ══ Print: a "Print this" button under answers with rows (calculators, details) ══
VIEWS.print = async el => {
  const box = el.closest('.live-out, .done__body, .stage__view') || el.parentElement;
  el.innerHTML = `<div class="rv-tools rv-tools--center"><span class="rv-tools__buttons">${printBtn('this')}</span></div>`;
  el.parentElement.append(el); // at the end, under the answer
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(box));
};

// ══ Text: large and easy to read, with Copy, bigger letters and Print ══
// view: { type: 'text', text?: string (default r.text) }
VIEWS.text = async (el, v, r) => {
  const text = v.text ?? r.text ?? ''; if (!text) return;
  const words = (text.match(/\S+/g) || []).length, lines = text.split('\n').length;
  el.innerHTML = `<div class="rv-text">
    <div class="rv-text__panel" tabindex="0" role="region" aria-label="The text">${esc(text)}</div>
    <div class="rv-tools"><span class="rv-meta">${lib.plural(words, 'word')} · ${lib.plural(lines, 'line')}</span>
      <span class="rv-tools__buttons">${copyBtn('Copy the text')}<button type="button" class="btn btn--secondary btn--sm press" aria-pressed="false" data-rv-bigger>${icon('i-text')}Bigger letters</button>${printBtn('the text')}</span></div></div>`;
  el.querySelector('[data-rv-copy]').addEventListener('click', e => { const b = e.currentTarget; lib.copy(text).then(() => copied(b)); });
  el.querySelector('[data-rv-bigger]').addEventListener('click', e => { const on = el.querySelector('.rv-text').classList.toggle('rv-text--big'); e.currentTarget.setAttribute('aria-pressed', on); });
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(el.querySelector('.rv-text__panel')));
};

// ══ What changed: lines that start "+ " were added, "- " taken out, "  " the same, "…" skipped ══
// view: { type: 'diff', text?: string, names?: ['old name', 'new name'] }
VIEWS.diff = async (el, v, r) => {
  const text = v.text ?? r.text ?? '';
  const rows = text.split('\n').map(l => l === '…' ? ['…', ''] : /^[+-] /.test(l) ? [l[0], l.slice(2)] : [' ', l.replace(/^ {2}/, '')]);
  const add = rows.filter(x => x[0] === '+').length, del = rows.filter(x => x[0] === '-').length;
  const [na, nb] = v.names || ['the first', 'the second'];
  el.innerHTML = `<div class="rv-diff">
    <p class="rv-diff__key"><span class="rv-diff__chip rv-diff__chip--del">${icon('i-x')}${lib.plural(del, 'line')} only in ${esc(na)}</span><span class="rv-diff__chip rv-diff__chip--add">${icon('i-check')}${lib.plural(add, 'line')} only in ${esc(nb)}</span></p>
    <ol class="rv-diff__list" role="list" tabindex="0" aria-label="The changes">${rows.map(([k, t]) => k === '…' ? '<li class="rv-diff__gap">…</li>'
      : k === '+' ? `<li class="rv-diff__add"><span class="rv-diff__mark" aria-hidden="true">+</span><ins><span class="vh">Added: </span>${esc(t)}</ins></li>`
      : k === '-' ? `<li class="rv-diff__del"><span class="rv-diff__mark" aria-hidden="true">−</span><del><span class="vh">Taken out: </span>${esc(t)}</del></li>`
      : `<li><span class="rv-diff__mark" aria-hidden="true"></span><span>${esc(t)}</span></li>`).join('')}</ol>
    <div class="rv-tools"><span></span><span class="rv-tools__buttons">${copyBtn('Copy the changes')}${printBtn('the changes')}</span></div></div>`;
  el.querySelector('[data-rv-copy]').addEventListener('click', e => { const b = e.currentTarget; lib.copy(text).then(() => copied(b)); });
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(el.querySelector('.rv-diff')));
};

// ══ Table: rows and columns, large, with Print ══
// From r.table { head, rows }, or a CSV file in r.files.
function parseCSV(s) {
  const sep = (s.split('\n')[0].match(/\t/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? '\t' : s.split('\n')[0].includes(';') && !s.split('\n')[0].includes(',') ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
    if (rows.length > 2000) break;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x !== ''));
}
VIEWS.table = async (el, v, r) => {
  let head, rows;
  if (r.table) ({ head, rows } = r.table);
  else { const f = r.files?.find(x => kindOf(x) === 'csv'); if (!f) return; const all = parseCSV((await f.blob.text()).replace(/^﻿/, '')); head = all[0] || []; rows = all.slice(1); }
  const MAX = 200, cols = Math.max(head.length, ...rows.slice(0, MAX).map(x => x.length));
  const num = s => /^-?[\d.,]+%?$/.test(String(s).trim());
  el.innerHTML = `<div class="rv-table">
    <div class="rv-tools"><span class="rv-meta">${lib.plural(rows.length, 'row')} · ${lib.plural(cols, 'column')}</span><span class="rv-tools__buttons">${printBtn('the table')}</span></div>
    <div class="rv-table__scroll" tabindex="0" role="region" aria-label="The table"><table>
      <thead><tr><th scope="col" class="rv-table__n"><span class="vh">Row</span></th>${Array.from({ length: cols }, (_, i) => `<th scope="col">${esc(head[i] ?? '')}</th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0, MAX).map((row, k) => `<tr><th scope="row" class="rv-table__n">${k + 1}</th>${Array.from({ length: cols }, (_, i) => `<td${num(row[i] ?? '') ? ' class="num"' : ''}>${esc(row[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${rows.length > MAX ? `<p class="rv-meta">Showing the first ${MAX} of ${rows.length.toLocaleString()} rows. Save it to get them all.</p>` : ''}</div>`;
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(el.querySelector('.rv-table__scroll')));
};

// ══ JSON: a tree you can open and close ══
// view: { type: 'json', data?: any (default: the JSON file in r.files, or r.text) }
VIEWS.json = async (el, v, r) => {
  let data = v.data, raw = r.text ?? (data !== undefined ? JSON.stringify(data, null, 2) : '');
  if (data === undefined) {
    const f = r.files?.find(x => kindOf(x) === 'json');
    raw = r.text ?? (f ? await f.blob.text() : '');
    try { data = JSON.parse(raw); } catch { el.innerHTML = r.text != null ? `<div class="rv-text"><div class="rv-text__panel rv-json__raw" tabindex="0" role="region" aria-label="The text">${esc(r.text)}</div></div>` : ''; return; }
  }
  let budget = 3000;
  const leaf = x => x === null ? '<span class="rv-json__null">null</span>' : typeof x === 'string' ? `<span class="rv-json__str">"${esc(x.length > 400 ? x.slice(0, 400) + '…' : x)}"</span>` : `<span class="rv-json__num">${esc(String(x))}</span>`;
  const node = (k, x, depth) => {
    if (--budget < 0) return budget === -1 ? '<li class="rv-meta">… more not shown</li>' : '';
    const key = k == null ? '' : `<span class="rv-json__key">${esc(k)}</span>: `;
    if (x === null || typeof x !== 'object') return `<li>${key}${leaf(x)}</li>`;
    const arr = Array.isArray(x), ents = arr ? x.map((y, i) => [i, y]) : Object.entries(x);
    const what = arr ? lib.plural(ents.length, 'item') : lib.plural(ents.length, 'field');
    if (!ents.length) return `<li>${key}<span class="rv-json__null">${arr ? '[ ]' : '{ }'}</span></li>`;
    return `<li><details${depth < 2 ? ' open' : ''}><summary>${key}<span class="rv-json__what">${arr ? 'List' : 'Group'} · ${what}</span></summary>
      <ul class="rv-json__list" role="list">${ents.map(([a, b]) => node(arr ? `${a + 1}` : a, b, depth + 1)).join('')}</ul></details></li>`;
  };
  el.innerHTML = `<div class="rv-json"><div class="rv-tools"><span class="rv-meta">Press a line to open or close it</span><span class="rv-tools__buttons">
      <button type="button" class="btn btn--secondary btn--sm press" data-open-all>Open all</button><button type="button" class="btn btn--secondary btn--sm press" data-close-all>Close all</button>${raw ? copyBtn('Copy the text') : ''}</span></div>
    <ul class="rv-json__list rv-json__root" role="list">${node(null, data, 0)}</ul></div>`;
  el.querySelector('[data-open-all]').addEventListener('click', () => el.querySelectorAll('details').forEach(d => (d.open = true)));
  el.querySelector('[data-close-all]').addEventListener('click', () => el.querySelectorAll('details').forEach((d, i) => (d.open = i === 0)));
  el.querySelector('[data-rv-copy]')?.addEventListener('click', e => lib.copy(raw).then(() => copied(e.currentTarget)));
};

// ══ Colours: big swatches, each with its code to copy ══
// view: { type: 'swatches', colours: [{ hex, share?: 0..1, name? }] }
VIEWS.swatches = async (el, v, r) => {
  const cols = (v.colours || []).map(c => typeof c === 'string' ? { hex: c } : c);
  const light = hex => { const n = parseInt(hex.slice(1, 7), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; };
  el.innerHTML = `<div class="rv-swatches"><ul class="rv-swatches__list" role="list">${cols.map((c, k) => `<li class="rv-swatch">
      <span class="rv-swatch__chip${light(c.hex) ? ' is-light' : ''}" style="--swatch:${esc(c.hex)}" aria-hidden="true"></span>
      <span class="rv-swatch__hex num">${esc(c.hex.toUpperCase())}</span>
      ${c.name || c.share != null ? `<span class="rv-meta">${esc(c.name || `${Math.max(1, Math.round(c.share * 100))}% of the picture`)}</span>` : ''}
      <button type="button" class="btn btn--secondary btn--sm press" data-copy-hex="${k}">${icon('i-check')}Copy<span class="vh"> ${esc(c.hex)}</span></button></li>`).join('')}</ul>
    <div class="rv-tools"><span></span><span class="rv-tools__buttons">${copyBtn('Copy all the codes')}${printBtn('the colours')}</span></div></div>`;
  el.addEventListener('click', e => { const b = e.target.closest('[data-copy-hex]'); if (b) lib.copy(cols[+b.dataset.copyHex].hex.toUpperCase()).then(() => copied(b)); });
  el.querySelector('[data-rv-copy]').addEventListener('click', e => { const b = e.currentTarget; lib.copy(cols.map(c => c.hex.toUpperCase()).join('\n')).then(() => copied(b)); });
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(el.querySelector('.rv-swatches__list')));
};

// ══ QR code or barcode: big, on white, ready to scan or print ══
// view: { type: 'code', hint?: 'Point your phone’s camera at it' } — shows r.html (tool-made SVG) or r.preview.
VIEWS.code = async (el, v, r) => {
  const pic = r.html || (r.preview ? `<img src="${r.preview}" alt="The code">` : '');
  if (!pic) return;
  el.innerHTML = `<figure class="rv-code"><div class="rv-code__paper">${pic}</div>
    <figcaption class="rv-meta">${esc(v.hint || 'Point a phone’s camera at it to check it works.')}</figcaption></figure>
    <div class="rv-tools rv-tools--center"><span class="rv-tools__buttons">${printBtn('it')}</span></div>`;
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(el.querySelector('.rv-code__paper')));
};

// ══ Social media: the picture where it will be shown (a plain sketch of a feed, story, cover, profile, video or link) ══
// view: { type: 'social', shape: 'feed' | 'story' | 'cover' | 'avatar' | 'video' | 'link', net: 'Instagram' }
VIEWS.social = async (el, v, r) => {
  const f = r.files?.[0]; if (!f) return;
  const p = await showable(f.blob, f.name), pic = `<img class="rv-social__pic" src="${p.src}" width="${p.w}" height="${p.h}" decoding="async" alt="Your picture">`;
  const lines = n => Array.from({ length: n }, (_, k) => `<span class="rv-social__line rv-social__line--${k}"></span>`).join('');
  const me = '<span class="rv-social__me"></span>';
  const where = v.net === 'link' ? 'a shared link' : v.net || 'social media';
  const sketch = {
    feed: `<div class="rv-social__card"><div class="rv-social__who">${me}${lines(2)}</div>${pic}<div class="rv-social__acts">${lines(1)}</div></div>`,
    story: `<div class="rv-social__phone">${pic}<div class="rv-social__top">${me}${lines(1)}</div></div>`,
    cover: `<div class="rv-social__card rv-social__card--wide">${pic}<div class="rv-social__profile">${me}${lines(2)}</div></div>`,
    avatar: `<div class="rv-social__chat">${['', ''].map(() => `<div class="rv-social__who"><span class="rv-social__me rv-social__me--pic">${pic}</span>${lines(2)}</div>`).join('')}</div>`,
    video: `<div class="rv-social__card rv-social__card--wide"><div class="rv-social__vid">${pic}<span class="rv-social__time num">12:34</span></div><div class="rv-social__who">${me}${lines(2)}</div></div>`,
    link: `<div class="rv-social__card">${lines(2)}<div class="rv-social__link">${pic}<div class="rv-social__linktext">${lines(2)}</div></div></div>`,
  }[v.shape] || '';
  el.innerHTML = `<figure class="rv-social rv-social--${esc(v.shape)}"><div class="rv-social__stage" aria-hidden="true">${sketch}</div>
    <figcaption class="rv-meta">Roughly how it will look on ${esc(where)} · ${p.w.toLocaleString()} × ${p.h.toLocaleString()} pixels · ${esc(lib.size(f.blob.size))}</figcaption>
    <button type="button" class="btn btn--secondary btn--sm press" data-big>See just the picture</button></figure>`;
  el.querySelector('[data-big]').addEventListener('click', () => lightbox(1, () => ({ src: p.src, title: f.name }), 0, 'picture'));
};

// ══ A number answer: big, with the working shown underneath and Print ══
// view: { type: 'number', value?: (default r.value), unit?: 'a month', working?: [[label, value], …] (default r.rows),
//         bars?: [{ label, n, text }] (one simple bar each, e.g. what you borrow against the interest) }
VIEWS.number = async (el, v, r, ctx) => {
  const value = v.value ?? r.value, work = v.working ?? r.rows ?? [];
  if (value == null || value === '') { el.innerHTML = r.headline && ctx.live ? `<p class="rv-number__say">${esc(r.headline)}</p>` : ''; return; }
  const bars = (v.bars || []).filter(b => b.n > 0), max = Math.max(...bars.map(b => b.n), 1);
  el.innerHTML = `<div class="rv-number">
    ${ctx.live && r.headline && r.headline !== `${value}${v.unit ? ` ${v.unit}` : ''}` ? `<p class="rv-number__say">${esc(r.headline)}</p>` : ''}
    <p class="rv-number__value"><output class="num">${esc(value)}</output>${v.unit ? `<span class="rv-number__unit">${esc(v.unit)}</span>` : ''}</p>
    ${bars.length ? `<div class="rv-number__bars">${bars.map((b, k) => `<span class="rv-number__k">${esc(b.label)}</span><span class="rv-number__track"><span class="rv-number__bar rv-number__bar--${k}" style="--w:${Math.max(2, Math.round(b.n / max * 100))}%"></span></span><span class="rv-number__v num">${esc(b.text ?? b.n)}</span>`).join('')}</div>` : ''}
    <div class="rv-tools rv-tools--center"><span class="rv-tools__buttons">${copyBtn('Copy the answer')}${printBtn('this')}</span></div>
    ${work.length ? `<details class="rv-number__work"${v.open === false ? '' : ' open'}><summary>How we worked it out</summary>
      <ol class="rv-number__steps" role="list">${work.map(w => Array.isArray(w) ? `<li><span>${esc(w[0])}</span><span class="num">${esc(w[1])}</span></li>` : `<li><span>${esc(w)}</span></li>`).join('')}</ol></details>` : ''}</div>`;
  el.querySelector('[data-rv-copy]').addEventListener('click', e => lib.copy(String(value)).then(() => copied(e.currentTarget)));
  el.querySelector('[data-rv-print]').addEventListener('click', () => printOnly(el.closest('.live-out, .done__body, .stage__view') || el));
};

// ══════════════════════════════════════════════════════════════════════════════════════════════
// Pickers on the settings form (app.js calls enhance() after drawing the form, enhanceText() on text boxes).
// Each one writes the plain text field a tool already reads, so typing still works and tools need no change.
//   Pages:  a text option with id 'pages' (or pick: 'pages') on a PDF → press page pictures to choose them.
//   Order:  id 'order' (or pick: 'order') on a PDF → press pages in the order you want them.
//   Trim:   options 'start' and 'end' (or pick: 'start' / 'end') on a sound or video → Start and End handles.
// ══════════════════════════════════════════════════════════════════════════════════════════════
export function enhance(form, items = [], opts = []) {
  try {
    const pdf = items.find(i => i.kind === 'pdf' && !i.locked);
    const media = items.find(i => i.kind === 'audio' || i.kind === 'video');
    for (const o of opts) {
      if (o.type !== 'text') continue;
      const mode = o.pick || (o.id === 'pages' ? 'pages' : o.id === 'order' ? 'order' : null);
      if (pdf && (mode === 'pages' || mode === 'order')) pagePicker(form, o, pdf, mode);
    }
    const s = opts.find(o => o.type === 'text' && (o.pick === 'start' || o.id === 'start')), e = opts.find(o => o.type === 'text' && (o.pick === 'end' || o.id === 'end'));
    if (media && s && e) trimPicker(form, s, e, media);
  } catch (err) { console.warn('picker', err); }
}

// "1, 2, 3, 5" → "1-3, 5"
const ranges = list => { const out = []; for (let i = 0; i < list.length; i++) { let j = i; while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++; out.push(j > i ? `${list[i]}-${list[j]}` : `${list[i]}`); i = j; } return out.join(', '); };
function readPages(text, n) {
  const t = String(text || '').trim().toLowerCase(); if (!t) return [];
  if (t === 'all') return Array.from({ length: n }, (_, i) => i + 1);
  const out = [];
  for (const part of t.replace(/\bto\b/g, '-').replace(/\s*-\s*/g, '-').split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+|end|last)?)?$/); if (!m) continue;
    const a = +m[1], b = part.includes('-') ? (m[2] && /\d/.test(m[2]) ? +m[2] : n) : a;
    const step = a <= b ? 1 : -1;
    for (let k = a; step > 0 ? k <= b : k >= b; k += step) if (k >= 1 && k <= n) out.push(k);
  }
  return out;
}
async function pagePicker(form, o, it, mode) {
  const field = form.querySelector(`[data-opt="${o.id}"]`), input = field?.querySelector('input'); if (!input) return;
  const doc = await pdfDoc(it.file), n = doc.numPages, MAX = 120;
  if (n < 2) return;
  const box = document.createElement('div');
  box.className = 'rv-pick';
  box.innerHTML = `<p class="rv-pick__head">${mode === 'order' ? 'Or press the pages in the order you want them' : 'Or press the pages to choose them'}</p>
    <div class="rv-tools"><span class="rv-meta" data-said aria-live="polite"></span><span class="rv-tools__buttons">
      ${mode === 'order' ? '' : '<button type="button" class="btn btn--secondary btn--sm press" data-all>Choose every page</button>'}
      <button type="button" class="btn btn--secondary btn--sm press" data-none>${mode === 'order' ? 'Start the order again' : 'Clear'}</button></span></div>
    <ol class="rv-pages rv-pages--pick" role="list">${Array.from({ length: Math.min(n, MAX) }, (_, k) => `<li><button type="button" class="rv-thumb rv-thumb--pick press" data-n="${k + 1}" aria-pressed="false" aria-label="Page ${k + 1}">
      <span class="rv-thumb__paper"><img data-page="${k + 1}" alt=""></span><span class="rv-thumb__no" aria-hidden="true">${k + 1}</span><span class="rv-thumb__tick" aria-hidden="true"></span></button></li>`).join('')}</ol>
    ${n > MAX ? `<p class="rv-meta">Pages after ${MAX}: type them in the box above.</p>` : ''}`;
  field.after(box);
  lazyPages(box, it.file, 200);
  let list = readPages(input.value, n), writing = false;
  const said = box.querySelector('[data-said]');
  const show = () => {
    box.querySelectorAll('[data-n]').forEach(b => {
      const k = +b.dataset.n, at = list.indexOf(k);
      b.setAttribute('aria-pressed', at >= 0);
      b.setAttribute('aria-label', mode === 'order' && at >= 0 ? `Page ${k}, number ${at + 1} in the new order` : `Page ${k}`);
      b.querySelector('.rv-thumb__tick').textContent = at < 0 ? '' : mode === 'order' ? `${at + 1}` : '✓';
    });
    said.textContent = !list.length ? 'No pages chosen yet' : mode === 'order' ? `New order: ${list.join(', ')}` : `${lib.plural(list.length, 'page')} chosen`;
  };
  const write = () => {
    const all = list.length === n && list.every((k, i) => k === i + 1);
    input.value = mode === 'order' ? list.join(', ') : all && String(o.default).toLowerCase() === 'all' ? 'all' : ranges([...list].sort((a, b) => a - b));
    writing = true; input.dispatchEvent(new Event('input', { bubbles: true })); writing = false;
    show();
  };
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-n]');
    if (b) { const k = +b.dataset.n; list = list.includes(k) ? list.filter(x => x !== k) : mode === 'order' ? [...list, k] : [...list, k].sort((a, c) => a - c); return write(); }
    if (e.target.closest('[data-all]')) { list = Array.from({ length: n }, (_, i) => i + 1); write(); }
    if (e.target.closest('[data-none]')) { list = []; write(); }
  });
  input.addEventListener('input', () => { if (!writing) { list = readPages(input.value, n); show(); } });
  show();
}

// Start and End handles over the waveform (sound) or a strip of frames (video).
async function trimPicker(form, so, eo, it) {
  const sIn = form.querySelector(`[data-opt="${so.id}"] input`), eIn = form.querySelector(`[data-opt="${eo.id}"] input`); if (!sIn || !eIn) return;
  const video = it.kind === 'video';
  const box = document.createElement('div');
  box.className = 'rv-trim';
  box.innerHTML = `<p class="rv-pick__head">Or move the Start and End handles</p>
    <div class="rv-trim__pic"><canvas aria-hidden="true"></canvas><span class="spinner" aria-hidden="true"></span>
      <span class="rv-trim__shade rv-trim__shade--start" aria-hidden="true"></span><span class="rv-trim__shade rv-trim__shade--end" aria-hidden="true"></span>
      <span class="rv-trim__mark rv-trim__mark--start" aria-hidden="true">Start</span><span class="rv-trim__mark rv-trim__mark--end" aria-hidden="true">End</span>
      <input class="rv-trim__range rv-trim__range--start" type="range" min="0" max="1000" step="1" value="0" aria-label="Start">
      <input class="rv-trim__range rv-trim__range--end" type="range" min="0" max="1000" step="1" value="1000" aria-label="End"></div>
    <div class="rv-tools"><span class="rv-meta num" data-keep></span><span class="rv-tools__buttons">
      <button type="button" class="btn btn--secondary btn--sm press" data-hear>${PLAY}${video ? 'Watch' : 'Hear'} the part you keep</button></span></div>
    <${video ? 'video playsinline muted' : 'audio'} preload="auto" class="rv-trim__media" src="${lib.url(it.file)}"></${video ? 'video' : 'audio'}>`;
  form.querySelector(`[data-opt="${eo.id}"]`).after(box);
  const media = box.querySelector('.rv-trim__media'), pic = box.querySelector('.rv-trim__pic'), cv = box.querySelector('canvas');
  const rs = box.querySelector('.rv-trim__range--start'), re = box.querySelector('.rv-trim__range--end');
  const dur = await new Promise(ok => { if (isFinite(media.duration) && media.duration) return ok(media.duration); media.addEventListener('loadedmetadata', () => ok(media.duration), { once: true }); media.addEventListener('error', () => ok(0), { once: true }); });
  if (!dur || !isFinite(dur)) { box.remove(); return; }
  const fmt = s => { const m = Math.floor(s / 60), x = s - m * 60; return `${m}:${x < 10 ? '0' : ''}${x.toFixed(1).replace(/\.0$/, '')}`; };
  const parse = (v, d) => { const t = String(v || '').trim(); if (!t) return d; const m = t.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/); if (m) return (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3]; return /^\d+(\.\d+)?$/.test(t) ? +t : d; };
  const at = r => r.value / 1000 * dur;
  let writing = false;
  const paint = () => {
    const a = +rs.value / 10, b = +re.value / 10;
    pic.style.setProperty('--a', `${a}%`); pic.style.setProperty('--b', `${b}%`);
    rs.setAttribute('aria-valuetext', `Start at ${fmt(at(rs))}`); re.setAttribute('aria-valuetext', `End at ${fmt(at(re))}`);
    box.querySelector('[data-keep]').textContent = `Keeping ${fmt(at(rs))} to ${fmt(at(re))} · ${time(at(re) - at(rs)) || '0:00'} long`;
  };
  const fromFields = () => { rs.value = Math.round(Math.min(dur, Math.max(0, parse(sIn.value, 0))) / dur * 1000); re.value = Math.round(Math.min(dur, Math.max(0, parse(eIn.value, dur))) / dur * 1000); paint(); };
  const toFields = which => {
    if (+rs.value > +re.value - 5) { if (which === rs) rs.value = Math.max(0, +re.value - 5); else re.value = Math.min(1000, +rs.value + 5); }
    sIn.value = +rs.value === 0 ? '0:00' : fmt(at(rs)); eIn.value = +re.value === 1000 ? '' : fmt(at(re));
    writing = true; sIn.dispatchEvent(new Event('input', { bubbles: true })); eIn.dispatchEvent(new Event('input', { bubbles: true })); writing = false;
    paint();
  };
  rs.addEventListener('input', () => toFields(rs)); re.addEventListener('input', () => toFields(re));
  for (const x of [sIn, eIn]) x.addEventListener('input', () => { if (!writing) fromFields(); });
  fromFields();
  // Hear (or watch) just the part being kept
  const hear = box.querySelector('[data-hear]');
  let stopAt = 0;
  hear.addEventListener('click', () => { if (!media.paused) return media.pause(); media.currentTime = at(rs); stopAt = at(re); media.play().catch(() => {}); });
  media.addEventListener('timeupdate', () => { if (stopAt && media.currentTime >= stopAt) media.pause(); });
  media.addEventListener('play', () => { hear.lastChild.textContent = 'Stop'; if (video) media.classList.add('is-on'); });
  media.addEventListener('pause', () => { hear.lastChild.textContent = `${video ? 'Watch' : 'Hear'} the part you keep`; });
  // The picture behind the handles
  const W = () => Math.max(1, cv.clientWidth), H = () => Math.max(1, cv.clientHeight), dpr = devicePixelRatio || 1;
  if (!video) {
    const d = await peaks(it.file, 1200).catch(() => null);
    pic.classList.add(d ? 'is-ready' : 'is-broken'); if (!d) return;
    const draw = () => {
      cv.width = W() * dpr; cv.height = H() * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
      const bars = Math.max(20, Math.floor(W() / 4)), bw = W() / bars, top = Math.max(...d.bars) || 1; g.fillStyle = css(box, '--accent') || '#356410';
      for (let i = 0; i < bars; i++) { const h = Math.max(2, d.bars[Math.floor(i / bars * d.bars.length)] / top * (H() - 4)); g.fillRect(i * bw + 0.5, (H() - h) / 2, Math.max(1, bw - 1.5), h); }
    };
    draw(); new ResizeObserver(draw).observe(cv);
  } else {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = media.src;
    await new Promise(ok => { v.addEventListener('loadeddata', ok, { once: true }); v.addEventListener('error', ok, { once: true }); setTimeout(ok, 4000); });
    const N = Math.max(4, Math.min(10, Math.round(W() / 70)));
    cv.width = W() * dpr; cv.height = H() * dpr; const g = cv.getContext('2d');
    const fw = cv.width / N;
    for (let i = 0; i < N; i++) {
      await new Promise(ok => { v.addEventListener('seeked', ok, { once: true }); setTimeout(ok, 1500); v.currentTime = Math.min(dur - 0.05, (i + 0.5) / N * dur); });
      const k = Math.max(fw / (v.videoWidth || 1), cv.height / (v.videoHeight || 1)), w = (v.videoWidth || 1) * k, h = (v.videoHeight || 1) * k;
      g.save(); g.beginPath(); g.rect(i * fw, 0, fw - 2, cv.height); g.clip(); g.drawImage(v, i * fw + (fw - w) / 2, (cv.height - h) / 2, w, h); g.restore();
    }
    v.removeAttribute('src'); v.load();
    pic.classList.add('is-ready');
  }
}

// Live counts under a text box, as you type.
export function enhanceText(root) {
  const ta = root?.querySelector('[data-txt]'); if (!ta || ta.dataset.counted) return;
  ta.dataset.counted = '1';
  const out = document.createElement('p');
  out.className = 'rv-count rv-meta';
  ta.after(out);
  const count = () => {
    const t = ta.value, words = (t.match(/\S+/g) || []).length;
    const mins = Math.ceil(words / 230);
    out.textContent = t ? `${lib.plural(words, 'word')} · ${lib.plural([...t].length, 'letter and space', 'letters and spaces')} · ${lib.plural(t.split('\n').length, 'line')}${words > 200 ? ` · about ${lib.plural(mins, 'minute')} to read` : ''}` : '';
  };
  ta.addEventListener('input', count); count();
}
