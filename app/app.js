// CleverTools app: the home page ("bring any file"), every tool page, search and browsing.
// Tools come from app/jobs/*.js through the registry; this file renders any of them from its definition.
import { JOBS, CATS, optionDefaults } from './registry.js';
import { analyze, textItem, suggest, summarize, isImage } from './analyze.js';
import * as lib from './lib.js';
import { canAdapt, adapt, HOW, doing } from './adapt.js';
import { loadAll, loadList, ensureJob, allLoaded, counts as jobCounts, WHERE } from './jobs/index.js'; // a page loads only the tool files it needs (jobs/index.js)
import * as views from './views.js'; // purpose-made result views and pickers (views.js, design/results.css)
import * as perf from './perf.js'; // stage timings, only with ?perf
import * as warm from './warm.js'; // load what a tool will need before it is pressed
import * as P from './paths.js'; // page addresses: clean (/pdf/compress/) on pages built by seo/build.mjs, #tool= in the plain app

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id, extra = '') => `<svg class="icon"${extra}><use href="#${id}"/></svg>`;
const CH = window.CH;
import * as store from './store.js'; // the look: store.js draws the pages and rows (design/store.css); every flow stays here
const manyNoun = w => /^two |(^|[^s])s$/i.test(w); // “photos”, “files”, “two text files” (not “PDF”, “glass”)
// The sprout mascot, in the mood of the moment (art in design/brand/moods; quietly skipped if missing)
const mood = (m, cls = 'mood') => `<img class="${cls}" src="/design/brand/moods/${m}.webp" alt="" onerror="this.remove()">`;

// ── Example files, for people who want to see what a tool does before giving it their own ──
// The letter and the photo are small files in app/samples; everything else is made here in the browser.
const SAMPLE_TEXT = 'Dear neighbours,\n\nThe summer fair is on Saturday 14 June, from 10 in the morning until 4 in the afternoon, on the village green. Please bring cakes for the tea stall, and any books or toys you no longer need.\n\nWe still need two people to help put up the tables at 9 o’clock. If you can help, please call Margaret on 01632 960 123.\n\nThank you, and see you there!';
const fetched = url => fetch(url).then(r => { if (!r.ok) throw new Error(); return r.blob(); });
const txt = (t, type = 'text/plain') => new Blob([t], { type });
function toneWav() { // a short, gentle three-note tune (2.4 s, 16-bit mono WAV)
  const rate = 22050, notes = [523.25, 659.25, 783.99, 1046.5], dur = 0.6, n = Math.round(rate * dur * notes.length);
  const buf = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, t) => [...t].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); buf.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true);
  buf.setUint32(24, rate, true); buf.setUint32(28, rate * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true); str(36, 'data'); buf.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const t = i / rate, k = Math.floor(t / dur), u = t - k * dur, env = Math.min(1, u * 40) * Math.exp(-u * 4);
    buf.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * notes[k] * t) * env * 0.45 * 32767), true); }
  return new Blob([buf], { type: 'audio/wav' });
}
const SAMPLES = [
  { id: 'pdf', kind: 'pdf', label: 'a letter (PDF)', name: 'garden-club-letter.pdf', make: () => fetched('/app/samples/sample-letter.pdf') },
  { id: 'photo', kind: 'jpeg', label: 'a photo', name: 'example-photo.jpg', make: () => fetched('/app/samples/sample-photo.jpg') },
  { id: 'text', kind: 'text', label: 'some text', name: 'example-letter.txt', text: SAMPLE_TEXT, make: () => txt(SAMPLE_TEXT) },
  { id: 'csv', kind: 'csv', label: 'a table (CSV)', name: 'example-people.csv', make: () => txt('Name,Town,Age,Phone\nMargaret Hill,Riverside,72,01632 960 123\nDavid Okafor,Hillcrest,65,01632 960 456\nSusan Patel,Riverside,58,01632 960 789\nTom Brennan,Lakeview,81,01632 960 321\n', 'text/csv') },
  { id: 'json', kind: 'json', label: 'some JSON', name: 'example.json', make: () => txt(JSON.stringify({ club: 'Riverside Garden Club', members: 42, show: { date: '2027-06-14', open: '10:00', close: '16:00' }, prizes: ['Best rose', 'Biggest marrow', 'Best sweet peas'] }), 'application/json') },
  { id: 'code', kind: 'code', label: 'some code', name: 'example.js', make: () => txt('function greet(name){if(!name){return "Hello, friend!"}\nreturn "Hello, "+name+"!"}\nconst people=["Margaret","David","Susan"];\nfor(const p of people){console.log(greet(p))}\n', 'text/javascript') },
  { id: 'markdown', kind: 'markdown', label: 'some Markdown', name: 'example.md', make: () => txt('# Summer fair\n\n**Saturday 14 June**, 10 am to 4 pm, on the village green.\n\n- Cake stall\n- Books and toys\n- Tombola\n\nCall [Margaret](tel:01632960123) to help.\n', 'text/markdown') },
  { id: 'html', kind: 'html', label: 'a web page', name: 'example.html', make: () => txt('<!doctype html><html><head><title>Summer fair</title></head><body><h1>Summer fair</h1><p>Saturday 14 June, 10 am to 4 pm, on the village green.</p><ul><li>Cake stall</li><li>Books and toys</li></ul></body></html>', 'text/html') },
  { id: 'xml', kind: 'xml', label: 'some XML', name: 'example.xml', make: () => txt('<?xml version="1.0"?><club><name>Riverside Garden Club</name><member age="72">Margaret Hill</member><member age="65">David Okafor</member></club>', 'application/xml') },
  { id: 'svg', kind: 'svg', label: 'a drawing (SVG)', name: 'example.svg', make: () => txt('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="480" height="480"><circle cx="60" cy="66" r="40" fill="#A8D63C"/><path d="M60 26c-8-14-24-16-30-10 8 8 20 10 30 10zm0 0c8-14 24-16 30-10-8 8-20 10-30 10z" fill="#5C8A16"/><ellipse cx="48" cy="62" rx="4" ry="7"/><ellipse cx="72" cy="62" rx="4" ry="7"/></svg>', 'image/svg+xml') },
  { id: 'yaml', kind: 'yaml', label: 'some YAML', name: 'example.yaml', make: () => txt('club: Riverside Garden Club\nmembers: 42\nshow:\n  date: 2027-06-14\n  open: "10:00"\n', 'application/yaml') },
  { id: 'subtitles', kind: 'subtitles', label: 'some subtitles', name: 'example.srt', make: () => txt('1\n00:00:01,000 --> 00:00:03,500\nWelcome to the summer fair.\n\n2\n00:00:04,000 --> 00:00:07,000\nThe cake stall is by the oak tree.\n') },
  { id: 'sound', kind: 'audio', label: 'a short tune', name: 'example-tune.wav', make: async () => toneWav() },
];
const S = Object.fromEntries(SAMPLES.map(x => [x.id, x]));
// Which example suits this tool: one it can use as it is, else one we can change for it
function sampleFor(j) {
  if (!j) return [S.pdf, S.photo, S.text];
  if (j.input?.type !== 'files') return [];
  const fake = x => [{ kind: x.kind, name: x.name, size: 1000 }];
  const same = SAMPLES.find(x => canAdapt(fake(x), j) === 'same');
  return [same || SAMPLES.find(x => x.id !== 'text' && canAdapt(fake(x), j))].filter(Boolean);
}
// Example text for a text tool: a table for table tools, code for code tools, a short letter otherwise
async function sampleText(j) {
  if (j?.sample) return typeof j.sample === 'function' ? j.sample() : j.sample; // a tool's own example (e.g. a list of names)
  const hay = j ? `${j.id} ${j.words || ''} ${(j.input?.kinds || []).join(' ')}`.toLowerCase() : '';
  const x = ['csv', 'json', 'yaml', 'xml', 'markdown', 'html', 'subtitles'].map(k => S[k]).find(x => hay.includes(x.kind === 'subtitles' ? 'srt' : x.kind))
    || (/\b(code|js|javascript|css|minif|beautif|format)\b/.test(hay) ? S.code : null);
  return x ? (await x.make()).text() : SAMPLE_TEXT;
}
async function sampleFiles(x, j) {
  const blob = await x.make(), n = j?.input?.multiple && ['pdf', 'jpeg'].includes(x.kind) ? 2 : 1; // tools for many files get two
  return Array.from({ length: n }, (_, i) => new File([blob], n > 1 ? x.name.replace(/(\.\w+)$/, `-${i + 1}$1`) : x.name, { type: blob.type }));
}
// The one promise, said once per screen: next to the file picker (Help explains how)
const trustLine = () => `<p class="meta drop__trust">${icon('i-lock')}Free. Your files never leave your computer.</p>`;

// ── Recently used, kept in this browser ──
const RECENT = (() => { try { return JSON.parse(localStorage.getItem('ch-recent') || '{}'); } catch { return {}; } })();
const markUsed = id => { RECENT[id] = Date.now(); try { localStorage.setItem('ch-recent', JSON.stringify(RECENT)); } catch {} };
const when = t => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 7 ? `${d} days ago` : d < 14 ? 'last week' : 'a while ago'; };

// ── Cards and thumbnails ──
const pick = (v, items) => typeof v === 'function' ? v(items || []) : v;
const thumb = j => store.iconTile(j); // suggestions and "Keep going": a square icon
function card(j, { recent = false, inCat = false } = {}) {
  const c = CATS[j.cat];
  const meta = recent && RECENT[j.id] ? `Used ${when(RECENT[j.id])}` : inCat ? pick(j.help) : `${c.name} · ${pick(j.help)}`;
  return store.row(j, meta); // icon · name · one line · Open (store.js; seo/build.mjs draws the same rows)
}

// ── Search: plain words first, technical words second ──
const norm = s => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ');
function search(q, list) {
  const words = norm(q).split(/\s+/).filter(w => w.length > 1 || /\d/.test(w));
  if (!words.length) return list;
  return list.map(j => {
    const name = norm(j.name), rest = norm(`${pick(j.help)} ${j.words} ${CATS[j.cat].name} ${j.id.replace(/-/g, ' ')}`);
    let s = 0;
    for (const w of words) {
      const stem = w.replace(/(ing|es|s)$/, '');
      if (name.includes(w)) s += 3; else if (name.includes(stem)) s += 2;
      else if (rest.includes(w) || rest.includes(stem)) s += 1; else return null;
    }
    return { j, s };
  }).filter(Boolean).sort((a, b) => b.s - a.s).map(x => x.j);
}

// ══ Flow: the big box that takes files or text, shows the jobs, runs them, shows the result ══
// One Flow per page. mode 'home' (any file → suggestions) or 'tool' (one job).
class Flow {
  static n = 0; // each Flow gets its own element ids, so a hidden page's inputs never steal the clicks
  constructor(el, { job = null } = {}) { this.uid = `f${++Flow.n}`; this.el = el; this.job = job; this.items = null; this.result = null; this.token = 0;
    el._flow = this;
    el.addEventListener('click', e => { const b = e.target.closest('[data-job]'); if (b && el._flow === this && !this.job && this.items) this.useJob(JOBS.get(b.dataset.job), this.items); }); // the suggestion buttons
    this.start(); }

  // keep: a height (px) the new box keeps at least, so a short step between two tall ones (the loader) doesn't collapse the box and spring it open again
  stage(state, body, actions = '', keep = 0) {
    const el = this.el, live = !!el.offsetParent && this.shown, before = el.getBoundingClientRect().height;
    el.innerHTML = `<div class="stage stage--hero" data-state="${state}"${keep > 0 ? ` style="min-height:${Math.round(keep)}px"` : ''}>${body}</div>${actions ? `<div class="actions">${actions}</div>` : ''}`;
    if (live && !REDUCED()) this.glide(el, before); // grow or shrink smoothly instead of jumping
    if (live) keepInView(el);
    this.shown = true;
    this.settle(el);
    return el.firstElementChild;
  }

  // The box's natural height: where its last part ends. (Its parts keep their own size while the box's height is animated, see .flow in components.css.)
  natural(el) {
    const kids = [...el.children]; if (!kids.length) return 0;
    return Math.max(...kids.map(k => k.offsetTop + k.offsetHeight - (k.offsetParent === el ? 0 : el.offsetTop))) + (parseFloat(getComputedStyle(el).paddingBottom) || 0); // layout boxes: an entrance slide (transform) doesn't count
  }
  // Animate the box from the height you see now to its natural height. A new change mid-way starts from where it is, so it never jumps or squashes.
  glide(el, from = el.getAnimations().length ? el.getBoundingClientRect().height : this.target ?? el.getBoundingClientRect().height) {
    const to = this.natural(el);
    this.target = to;
    if (Math.abs(to - from) <= 8) return;
    el.getAnimations().forEach(a => a.cancel());
    el.style.overflowY = 'clip'; // only top and bottom: focus rings and shadows at the sides stay visible while it glides
    const a = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    a.onfinish = () => { if (!el.getAnimations().length) el.style.overflowY = ''; };
    setTimeout(() => { if (a.playState === 'running') a.finish(); }, 400); // never leave the box clipped if the browser stops painting (hidden tab)
  }

  // Content that arrives a moment later (thumbnails, pickers, players) grows the box smoothly too, not in a jump
  settle(el) {
    this.settleUntil = performance.now() + 1500;
    if (this.ro || REDUCED() || typeof ResizeObserver === 'undefined') return;
    this.target = this.natural(el);
    // A built page keeps room for its box until the box is drawn (seo.css, heights from seo/measure.mjs). Hold that room while the
    // answer and its view arrive in pieces, so the page below never moves; let go once the box is that tall (or after 1.5 s, gliding).
    const reserve = !Flow.reserved && (parseFloat(getComputedStyle(el).minHeight) || 0);
    Flow.reserved = true;
    const unhold = () => { if (!el.style.minHeight) return false; el.style.minHeight = ''; return true; };
    if (reserve) { el.style.minHeight = `${reserve}px`; this.target = Math.max(this.target, reserve); setTimeout(() => { if (unhold()) react(); }, 1500); }
    const react = () => {
      if (el._flow !== this) { unhold(); this.ro.disconnect(); this.mo.disconnect(); return; } // a newer Flow owns this box now (another tool opened): only it may animate it
      if (el.style.minHeight) { if (this.natural(el) >= reserve - 8) unhold(); else return; } // still filling in: keep the room
      if (!el.offsetParent) { this.target = null; return; } // its page is hidden: when it shows again it appears at its own size (it used to grow from 0 on Back)
      const nat = this.natural(el);
      if (this.target == null) { this.target = nat; return; }
      if (Math.abs(nat - (this.target ?? nat)) <= 8) return;
      // Content that arrives by itself (a result view, previews, "Keep going") always glides; a change the person just made (opening a list, typing) follows them at once
      if (performance.now() - lastInput > 400 || performance.now() < this.settleUntil || el.getAnimations().length) this.glide(el); else this.target = nat;
    };
    this.ro = new ResizeObserver(react); // size changes with no DOM change (a picture loading, the font arriving)
    // DOM changes are caught before the browser lays the page out, so the box starts its glide from the old height in that same frame
    // (the ResizeObserver alone only sees it after one layout at the full new height: everything below jumped down and back within the frame)
    this.mo = new MutationObserver(react);
    this.ro.observe(el);
    this.mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open'] });
  }

  // One loader for everything: real progress when we know it, a moving bar when we don't, and the time once it's slow
  busy(msg, note = '') {
    if (!Flow.happy) { Flow.happy = new Image(); Flow.happy.src = '/design/brand/moods/happy.webp'; } // motion v7: ready for the done beat
    const st = this.stage('working', `<div class="stage__view loader" role="status" aria-live="polite">
      ${mood('busy', 'mood mood--sm')}<p class="stage__msg" data-doing>${esc(msg)}</p>
      <div class="loader__bar is-unknown" data-bar><div class="loader__fill"></div></div>
      <p class="meta num" data-line>${esc(note)}</p></div>`, '', this.el.offsetParent ? Math.min(this.el.getBoundingClientRect().height, innerHeight * 0.6) : 0); // the box keeps its size while working (up to 60% of the screen)
    const bar = st.querySelector('[data-bar]'), line = st.querySelector('[data-line]'), doing = st.querySelector('[data-doing]');
    let pct = '', time = ''; const paint = () => { line.textContent = [pct, time, note].filter(Boolean).join(' · '); };
    let left = null; // seconds still to go, guessed from how fast the progress moves (smoothed so it doesn't jump about)
    const t0 = performance.now(), tick = setInterval(() => {
      if (!st.isConnected) return clearInterval(tick);
      const s = Math.round((performance.now() - t0) / 1000);
      if (left != null && s >= 4) left = Math.max(0, left - 1);
      const eta = left == null || s < 4 ? '' : left >= 90 ? `about ${Math.round(left / 60)} minutes left` : left >= 15 ? `about ${Math.ceil(left / 10) * 10} seconds left` : left >= 3 ? 'nearly done' : '';
      if (s >= 3) { time = [eta || `${s} seconds`, s >= 15 ? 'keep this tab open' : ''].filter(Boolean).join(' · '); paint(); }
    }, 1000);
    return (f, m) => {
      if (!st.isConnected) return;
      if (f != null && f > 0.03 && f < 1) { const el = (performance.now() - t0) / 1000, guess = el * (1 - f) / f; left = left == null ? guess : left * 0.7 + guess * 0.3; }
      if (f != null && (f > 0 || !bar.classList.contains('is-unknown'))) { const p = Math.max(0, Math.min(100, Math.round(f * 100))); bar.classList.remove('is-unknown'); /* motion v7: a 0% report keeps the moving bar (an empty bar looks stuck) */ bar.style.setProperty('--value', `${p}%`); pct = `${p}%`; paint(); }
      if (m) doing.textContent = m;
    };
  }

  // 1 ─ Waiting for something
  start() {
    this.token++; this.items = null; this.result = null;
    // "Start again" / "Use a different file" is replaced by the new box: put the keyboard focus in the box, not lost on the page
    if (this.el.contains(document.activeElement)) queueMicrotask(() => { if (document.activeElement === document.body || !document.activeElement?.isConnected) this.el.querySelector('textarea[data-txt], [data-pick], input, select, button')?.focus({ preventScroll: true }); });
    const j = this.job, input = j?.input || { type: 'files', multiple: true };
    if (input.type === 'none') return this.setup();
    if (input.type === 'text') return this.askText();
    const multiple = j ? !!input.multiple : true;
    const label = j ? (input.label || (multiple ? 'Choose files' : 'Choose a file')) : 'Choose a file';
    const msg = j ? (input.prompt || `Put your ${input.noun || (multiple ? 'files' : 'file')} here`) : 'Got a file? See what you can do with it.';
    const samples = sampleFor(j);
    // Heading, the big actions, an example to try, the one promise. Drag and ⌘V still work; they need no sentence.
    const st = this.stage('waiting', !j ? store.dropCard(this.uid, samples, trustLine()) /* home: a drop well in a featured card */ : `<img class="hero__mascot" src="/design/brand/moods/wave.webp" alt="" onerror="this.remove()"><div class="stage__view">
      <p class="stage__big">${esc(msg)}</p>
      <input type="file" id="${this.uid}-pick" data-pick ${multiple ? 'multiple' : ''} ${input.folder ? 'webkitdirectory' : ''} ${j && input.accept ? `accept="${esc(input.accept)}"` : ''}>
      <div class="drop__actions"><label for="${this.uid}-pick" class="btn btn--primary btn--lg press">${icon('i-file')}${esc(label)}</label>
      ${j ? '' : `<button class="btn btn--secondary btn--lg press" data-paste-text>${icon('i-pen')}Paste or type text</button>`}</div>
      ${samples.length ? `<p class="drop__samples">${samples.length > 1 ? `<span>No file? Try one of ours:</span>${samples.map(s => `<button class="btn btn--link press" data-sample="${s.id}">${esc(s.label)}</button>`).join('')}` : `<button class="btn btn--link press" data-sample="${samples[0].id}">No file? Try one of ours</button>`}</p>` : ''}
      ${trustLine()}
    </div>`);
    st.querySelector('[data-pick]').addEventListener('change', e => e.target.files.length && this.take([...e.target.files]));
    st.addEventListener('dragover', e => { e.preventDefault(); st.classList.add('is-over'); });
    st.addEventListener('dragleave', e => { if (!st.contains(e.relatedTarget)) st.classList.remove('is-over'); });
    st.addEventListener('drop', e => { e.preventDefault(); st.classList.remove('is-over'); dragDone(); if (e.dataTransfer.files.length) this.take([...e.dataTransfer.files]); });
    st.querySelector('[data-paste-text]')?.addEventListener('click', () => this.askText());
    st.querySelectorAll('[data-sample]').forEach(b => b.addEventListener('click', async () => {
      const s = S[b.dataset.sample];
      if (s.text && !j) return this.takeText(s.text);
      try { this.take(await sampleFiles(s, j)); }
      catch { this.problem(new Error('We couldn’t open our example file. Check you are online, then try again.'), true, 'The example didn’t load'); }
    }));
  }

  askText(preset) {
    if (typeof preset === 'string') this.lastText = preset;
    const j = this.job, input = j?.input || {};
    const st = this.stage('waiting', `<form class="stage__view paste" data-text-form>
      <div class="field"><label for="${this.uid}-txt">${esc(input.label || 'Type or paste your text')}</label>
      <textarea id="${this.uid}-txt" data-txt rows="6" placeholder="${esc(input.placeholder || '')}">${esc(this.lastText || '')}</textarea>
      ${input.hint ? `<span class="field__hint">${esc(input.hint)}</span>` : ''}</div>
      ${j?.live ? '' : `<button class="btn btn--primary btn--lg press" type="submit">${icon('i-go')}${esc(j ? (j.action || 'Do it') : 'Next')}</button>`}
      ${input.file !== false ? `<p class="meta">or <label class="btn btn--link" for="${this.uid}-pick">choose a file</label><input type="file" id="${this.uid}-pick" data-pick class="vh"></p>` : ''}
      ${this.lastText ? '' : `<p class="meta drop__samples"><button type="button" class="btn btn--link press" data-sample-text>Or try an example</button></p>`}
    </form>`);
    st.querySelector('[data-sample-text]')?.addEventListener('click', async e => { e.currentTarget.parentElement.remove(); ta.value = await sampleText(j); ta.dispatchEvent(new Event('input', { bubbles: true })); if (!j?.live) st.querySelector('form').requestSubmit(); });
    const ta = st.querySelector('[data-txt]');
    if (!j) ta.focus();
    st.querySelector('[data-pick]')?.addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
      ta.value = 'Reading the words in your file…'; ta.disabled = true;
      try { const { items } = await analyze([f]); const [it] = j ? await adapt(items, j) : items; ta.value = it.text ?? await it.file.text(); }
      catch (err) { ta.value = ''; this.problem(err, true); return; } finally { ta.disabled = false; } ta.dispatchEvent(new Event('input', { bubbles: true })); if (!j?.live) st.querySelector('form').requestSubmit(); });
    st.querySelector('form').addEventListener('submit', e => { e.preventDefault(); this.takeText(ta.value); });
    if (j?.live) { this.options = optionDefaults(j); this.setupLive(st, () => ta.value); }
    views.enhanceText(st);
  }

  async take(files) {
    const t = ++this.token;
    this.ready = perf.begin('drop→choices');
    this.busy(`Looking at ${files.length === 1 ? 'your file' : `your ${files.length} files`}…`);
    let a;
    try { [a] = await Promise.all([perf.time('analyze', analyze(files)), this.job ? null : loadAll()]); } catch (e) { return this.problem(e); } // suggestions look through every tool
    warm.forItems(a.items); if (this.job) warm.forJob(this.job);
    if (t !== this.token) return;
    const empty = files.find(f => f.size === 0 && !f.webkitRelativePath); // an empty file would otherwise be read as empty text and turned into a blank picture or PDF
    if (empty) return this.problem(new Error(`“${empty.name}” is empty (0 bytes). It may not have finished downloading or copying. Choose the file again.`), true, 'That file is empty');
    this.items = a.items;
    if (this.job) {
      if ((this.job.options || []).some(o => (o.type === 'area' || o.type === 'place') && o.source === 'video')) await Promise.race([a.previews, new Promise(r => setTimeout(r, 800))]); // only a video frame picker needs a preview first; everything else goes now
      if (!canAdapt(a.items, this.job)) {
        const kinds = this.job.input?.kinds || [], want = this.job.input?.noun || (kinds.some(k => k === 'image' || lib.IMAGE_KINDS.has(k)) ? 'picture' : kinds.join(' or '));
        const an = w => manyNoun(w) ? w : `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`, one = a.items.length === 1; // “photos”, “two text files”: no “a”
        const titled = want && one && !manyNoun(want); // the title already says what it needs
        return this.problem(new Error(`${summarize(a.items).split(' · ')[0].replace(/^This is/, one ? `“${a.items[0].name}” is` : 'You gave us')}.${want && !titled ? ` This tool needs ${an(want)}.` : ''} The tools below can use ${one ? 'it' : 'them'}.`), true,
          want && one && !manyNoun(want) ? `That isn’t ${an(want)}` : `This tool can’t use ${one ? 'that file' : 'those files'}`);
      }
      return this.useJob(this.job, a.items, false);
    }
    this.suggestions(a);
  }

  takeText(text) {
    if (!text.trim()) return;
    this.ready = perf.begin('paste→choices');
    this.lastText = text;
    this.items = [textItem(text)];
    if (this.job) return this.setup();
    if (!allLoaded()) { const t = this.token; loadAll().then(() => { if (t === this.token && this.lastText === text) this.takeText(text); }); return; } // suggestions look through every tool
    this.suggestions({ items: this.items, summary: summarize(this.items), jobs: suggest(this.items), problem: null });
  }

  // Use this job on these items; convert them first when the job wants another kind (PDF → text, photos → PDF, …)
  async useJob(job, items, fromHome = true) {
    if (job?.$stub) job = await ensureJob(job.id) || job; // a list entry: load its file first
    this.job = job; this.fromHome = fromHome; this.options = null;
    const how = canAdapt(items, job), t = ++this.token;
    if (how && how !== 'same') {
      const tell = this.busy(doing(HOW[how](items)));
      try {
        items = await perf.time(`adapt→${how}`, adapt(items, job, (f, msg) => { if (t === this.token) tell(f, msg); }));
      } catch (e) { if (t === this.token) this.problem(e, true); return; }
      if (t !== this.token) return;
    }
    this.items = items; this.setup();
  }

  // 2 ─ Home only: what is it, and what can we do with it?
  suggestions(a) {
    const { items } = a; const jobs = toolsFor(items);
    if (!jobs.length) return this.problem(new Error(a.problem?.text || 'We can’t change this kind of file yet.'), true, a.problem?.title);
    const shown = items.slice(0, 6);
    const strip = items[0].pasted ? '' : `<ul class="filestrip">${shown.map((it, k) => `<li data-strip="${k}"><div class="filestrip__pic">${it.preview ? `<img src="${it.preview}" alt="" decoding="async">` : `<span class="thumb__glyph thumb__glyph--file">${esc((it.name.match(/\.([^.]+)$/)?.[1] || it.kind).slice(0, 4).toUpperCase())}</span>`}</div><span class="filestrip__name">${esc(it.name)}</span></li>`).join('')}${items.length > 6 ? `<li class="filestrip__more">+ ${items.length - 6} more</li>` : ''}</ul>`;
    const top = jobs.slice(0, 4), more = jobs.slice(4);
    const btn = (j, i) => `<li><button class="job press${i === 0 ? ' job--top' : ''}" data-job="${j.id}">
      ${thumb(j, { badge: false })}
      <span><span class="job__title">${esc(j.title ? j.title(items) : j.name)}</span><span class="job__help">${esc(j.via ? `First we ${j.via}.` : j.helpFor ? j.helpFor(items) : pick(j.help, items))}</span></span>
      <span class="job__go">${i === 0 ? 'Do this' : ''}${icon('i-go')}</span></button></li>`; // the row is the button: one labelled pill, on the best one
    // Everything else, grouped: one shelf per kind of tool, then "change it first" tools last
    const pill = j => `<li><button class="chain__job press" data-job="${j.id}">${thumb(j, { badge: false })}<span><span class="chain__name">${esc(j.title ? j.title(items) : j.name)}</span><span class="chain__via">${esc(j.via ? `First we ${j.via}` : pick(j.help, items))}</span></span></button></li>`;
    const groups = list => {
      const by = new Map(), via = [];
      for (const j of list) { if (j.via) { via.push(j); continue; } if (!by.has(j.cat)) by.set(j.cat, []); by.get(j.cat).push(j); }
      return [...by].map(([k, js]) => `<section class="jobgroup"><h3 class="jobgroup__title">${catAvatar(CATS[k])}${esc(CATS[k].name)}</h3><ul class="chain__list" role="list">${js.map(pill).join('')}</ul></section>`).join('')
        + (via.length ? `<section class="jobgroup"><h3 class="jobgroup__title"><span class="guide__avatar jobgroup__via" aria-hidden="true">${icon('i-again')}</span>We change it first, then…</h3><ul class="chain__list" role="list">${via.map(pill).join('')}</ul></section>` : '');
    };
    const what = items.length > 1 ? `these ${items.length} files` : items[0].pasted ? 'your text' : 'this file';
    const before = this.el.getBoundingClientRect().height; // glide from here like stage() does (left to the ResizeObserver, the box was laid out at full height once before the glide began)
    this.el.innerHTML = `<div class="stage stage--hero picked" data-state="ready"><div class="stage__view">${strip}<p class="facts">${esc(a.summary.replace(/^This is an? (\w)(?![A-Z])/, (_, c) => c.toUpperCase()).replace(/^This is an? /, ''))}</p>
      <button class="btn btn--link btn--sm press picked__change" data-restart>${icon('i-file')}Use a different ${items.length > 1 ? 'set of files' : items[0].pasted ? 'text' : 'file'}</button></div></div>
      <div class="jobs"><h2>What would you like to do with ${what}?</h2><ul class="jobs" role="list">${top.map(btn).join('')}</ul>
      ${more.length ? `<details class="more more--all"><summary><span>See all ${jobs.length}</span>${icon('i-down')}</summary><div class="more__body">
        ${more.length > 12 ? `<label class="chain__find more__find"><span class="vh">Find something to do with ${what}</span>${icon('i-search')}<input type="search" placeholder="Find one, for example “smaller”" data-job-find></label>` : ''}
        <div data-job-groups></div></div></details>` : ''}</div>`;
    if (this.el.offsetParent && this.shown && !REDUCED()) this.glide(this.el, before);
    const box = this.el.querySelector('[data-job-groups]');
    const fill = (q = '') => { const list = q ? search(q, more) : more; box.innerHTML = list.length ? groups(list) : `<p class="meta">Nothing matches “${esc(q)}”. Try a shorter word.</p>`; };
    this.el.querySelector('.more--all')?.addEventListener('toggle', e => { if (e.target.open && !box.childElementCount) fill(); }, { once: false });
    this.el.querySelector('[data-job-find]')?.addEventListener('input', e => fill(e.target.value.trim()));
    this.items = items;
    this.ready?.(); this.ready = null;
    warm.forJob(top[0]); // the best match is the likely press: have it ready
    this.el.querySelector('.job--top')?.focus({ preventScroll: true });
    // Slow previews arrive later: redraw if the person hasn't moved on.
    const t = this.token;
    // Each picture goes into its place as it arrives (no redraw, so nothing moves under the pointer); when all are in, the facts line
    // gains the page count or picture size. Only if that changes which tools fit best is the list drawn again.
    const live = () => t === this.token && !this.job && this.el.querySelector('.picked');
    shown.forEach((it, k) => it.later?.then(() => {
      const pic = live() && it.preview && this.el.querySelector(`[data-strip="${k}"] .filestrip__pic`);
      if (pic && !pic.querySelector('img')) pic.innerHTML = `<img src="${it.preview}" alt="" decoding="async">`;
      else if (pic) pic.querySelector('img').src = it.preview;
    }));
    const was = jobs.slice(0, 4).map(j => j.id).join();
    a.previews?.then(() => {
      if (!live()) return;
      const changed = toolsFor(items).slice(0, 4).map(j => j.id).join() !== was;
      const untouched = !this.el.contains(document.activeElement) || document.activeElement === this.el.querySelector('.job--top'); // they haven't started choosing
      if (changed && untouched) { this.suggestions({ items, summary: summarize(items), jobs: suggest(items), problem: null }); this.el.querySelectorAll(':scope > *').forEach(x => x.classList.add('is-quiet')); return; } // motion v7: no second entrance
      const facts = this.el.querySelector('.picked .facts'); if (facts) facts.textContent = summarize(items);
    });
  }

  // 3 ─ Settings (only when the job needs them first), then run
  setup(force = false) {
    const j = this.job;
    this.options = this.options && this.optionsFor === j.id ? this.options : withPreset(j, optionDefaults(j));
    this.optionsFor = j.id;
    const opts = j.options || [];
    if (j.live) {
      const st = this.stage('ready', `<form class="stage__view paste" data-live>${opts.map(o => field(o, this.options[o.id], this.uid)).join('')}</form>`,
        this.fromHome ? `<button class="btn btn--tonal press" data-back>${icon('i-left')}Choose something else</button>` : '');
      return fillText(this.items).then(() => this.setupLive(st, () => this.items?.[0]?.text ?? ''));
    }
    const needsEyes = opts.some(o => o.type === 'area' || o.type === 'place');
    const needsOrder = !!j.order && (this.items?.length || 0) > 1; // tools with `order: true` let people set the order first (views.js)
    if (!force && !needsEyes && !needsOrder && (!opts.length || (!j.showOptions && j.input?.type !== 'none' && j.auto !== false))) return this.run();
    const st = this.stage('ready', `<form class="stage__view paste" data-setup>
      ${this.items ? `<p class="facts">${esc(summarize(this.items))}</p>` : ''}
      ${needsOrder ? '<div data-order-pick></div>' : ''}
      ${opts.map(o => field(o, this.options[o.id], this.uid)).join('')}
      <button class="btn btn--primary btn--lg press" type="submit">${icon('i-go')}${esc(j.action || 'Do it')}</button></form>`,
      this.fromHome ? `<button class="btn btn--tonal press" data-back>${icon('i-left')}Choose something else</button>` : '');
    const form = st.querySelector('form');
    form.addEventListener('submit', e => { e.preventDefault(); this.options = readForm(form, opts); this.run(); });
    views.enhance(form, this.items || [], opts);
    if (needsOrder) views.orderPicker(form.querySelector('[data-order-pick]'), this.items, items => { this.items = items; });
    if (needsEyes) wirePlaces(form, this.items || [], opts, this.options);
    else st.querySelector('input,select,textarea')?.focus({ preventScroll: true });
  }

  // Live tools (calculators, converters, generators): the result updates as you type.
  setupLive(st, getText) {
    const j = this.job, opts = j.options || [];
    const form = st.querySelector('form');
    if (!form.querySelector('[data-opt]') && opts.length) form.insertAdjacentHTML('beforeend', opts.map(o => field(o, this.options[o.id], this.uid)).join(''));
    form.insertAdjacentHTML('beforeend', '<div class="live-out" aria-live="polite"></div>');
    const out = form.querySelector('.live-out');
    let seq = 0, timer, lastKey;
    const keyNow = () => JSON.stringify([readForm(form, opts), form.querySelector('[data-txt]')?.value ?? getText()]);
    const go = async () => {
      const n = ++seq;
      this.options = readForm(form, opts); lastKey = keyNow();
      const text = form.querySelector('[data-txt]')?.value ?? getText();
      if (j.input?.type === 'text' && form.querySelector('[data-txt]')) this.items = [textItem(text)];
      try {
        const r = await j.run(ctx(this, () => {}, text));
        if (n !== seq) return;
        // Redrawn on every change: hold the old height until the new view has drawn (no collapse-and-grow flicker),
        // and don't replay entrance animations on a redraw (only the first answer comes in)
        const again = out.childElementCount > 0, hold = out.offsetHeight;
        if (again && hold) out.style.minHeight = `${hold}px`;
        this.result = r; out.innerHTML = resultHTML(r, true);
        const drawn = wireResult(out, r, { items: this.items, live: true });
        if (again) out.getAnimations({ subtree: true }).forEach(a => { if (a instanceof CSSAnimation && a.effect?.getTiming().iterations !== Infinity) a.finish(); });
        Promise.resolve(drawn).catch(() => {}).finally(() => requestAnimationFrame(() => { if (n === seq) out.style.minHeight = ''; }));
        clearTimeout(this.chainTimer); this.chainTimer = setTimeout(() => { if (n === seq) this.offerNext(r, st, true); }, 900);
      } catch (e) {
        if (n !== seq) return;
        const say = () => { if (n === seq) out.innerHTML = `<div class="notice notice--bad">${icon('i-alert')}<span>${esc(e.message)}</span></div>`; };
        // Half-typed input ("12 st 0 l") is not a mistake yet: while typing, keep the last answer and only warn once they pause
        if (typing && out.childElementCount) setTimeout(say, 1200); else say();
      }
    };
    let typing = false;
    form.addEventListener('input', () => { typing = true; clearTimeout(timer); timer = setTimeout(go, 120); });
    // A box that starts with an example answer: the first tap selects it, so typing replaces it instead of adding to it
    form.addEventListener('focusin', e => {
      const t = e.target;
      if (!t.matches?.('input[type="text"],input:not([type])') || t.dataset.picked || t.value !== t.defaultValue || !t.value) return;
      t.dataset.picked = '1'; setTimeout(() => { if (document.activeElement === t && t.value === t.defaultValue) t.select(); }, 0);
      // a tap or click puts the caret where the finger lands once it lifts: select again after that first one
      t.addEventListener('click', () => { if (document.activeElement === t && t.value === t.defaultValue) t.select(); }, { once: true });
    });
    // A text box fires 'change' when it loses focus, e.g. on the press of Save: re-running then would swap the button out under the pointer and the click would be lost
    form.addEventListener('change', () => { typing = false; if (keyNow() !== lastKey) { clearTimeout(timer); go(); } });
    form.addEventListener('submit', e => { e.preventDefault(); go(); });
    st.dataset.state = 'ready';
    go();
  }

  // 4 ─ Working
  async run() {
    const j = this.job, t = ++this.token;
    const tell = this.busy(j.doing || 'Working on it…');
    const progress = (f, msg) => { if (t === this.token) tell(f, msg); };
    const endRun = perf.begin(`run→result ${j.id}`);
    try {
      await perf.time('run.readText', fillText(this.items));
      const t0 = performance.now();
      const r = await perf.time(`run.job ${j.id}`, j.run(ctx(this, progress, this.items?.[0]?.text ?? '')));
      if (t !== this.token) return;
      this.took = performance.now() - t0;
      const endDone = perf.begin('run.showResult');
      markUsed(j.id); this.done(r); endDone(); endRun();
    } catch (e) { if (t === this.token) { console.error(e); this.problem(e); } }
  }

  // 5 ─ Done: what happened, one big Save, then the smaller choices
  done(r) {
    this.result = r;
    const j = this.job, files = r.files || [];
    const many = files.length > 1, total = files.reduce((n, f) => n + (f.blob?.size || 0), 0);
    const saveNote = many ? `${lib.size(total)} in all` : files[0] ? (r.compare ? files[0].name : `${files[0].name} · ${lib.size(total)}`) : ''; // the size panel already gives the new size
    const save = files.length ? `<button class="btn btn--primary btn--lg btn--save press" data-save><span class="save__ico" aria-hidden="true">${icon('i-save')}${icon('i-check')}</span><span class="save__words"><span class="save__label"><span>${esc(r.label?.save || (many ? `Save all ${files.length} files` : 'Save it'))}</span><span aria-hidden="true">Saved</span></span><span class="save__file">${esc(saveNote)}</span></span></button>` : '';
    const send = files.length && lib.canSend(files) ? `<button class="btn btn--secondary press" data-send>${icon('i-send')}Send it</button>` : '';
    const zipBtn = many && !j.noZip ? `<button class="btn btn--secondary press" data-zip>${icon('i-file')}Save as one ZIP file</button>` : '';
    const settings = (j.options || []).length && !j.live ? `<button class="btn btn--secondary press" data-settings>${icon('i-pen')}Change settings</button>` : '';
    const again = r.again ? `<button class="btn btn--secondary press" data-repeat>${icon('i-again')}${esc(r.label?.again || 'Do it again')}</button>` : '';
    const restart = `<button class="btn btn--tonal press" data-restart>${icon('i-left')}${j.input?.type === 'none' ? 'Start again' : this.fromHome || !this.job ? 'Start again' : `Use a different ${j.input?.type === 'text' ? 'text' : 'file'}`}</button>`;
    const sub = r.compare && r.sub ? r.sub.replace(/^(It[’']s \d+% (smaller|bigger)|About the same size)\.\s*/, '') : r.sub;
    const sub2 = sub && views.pick?.(r) && /^[\d,]+ \w+ · [\d.,]+ (bytes|KB|MB|GB)( in all)?$/.test(sub) ? '' : sub; // the result view already says this
    const list = many && !views.pick(r)?.perFile ? `<details class="more done__files"><summary><span>Or save them one at a time</span>${icon('i-down')}</summary><ul class="filelist" role="list">${files.map((f, i) => `<li><span class="filelist__name">${esc(f.name)}</span><span class="filelist__size num">${esc(lib.size(f.blob?.size || 0))}</span><button class="btn btn--secondary btn--sm press" data-save-one="${i}">${icon('i-save')}Save</button></li>`).join('')}</ul></details>` : '';
    const body = resultHTML(r, false, true);
    const st = this.stage('done', `<div class="stage__view done" role="status">
      <div class="done__head"><span class="stage__icon">${icon('i-check')}</span><div class="done__words"><h2 class="done__title">${esc(!r.headline || /^(done|finished|ready)\.?!?$/i.test(r.headline) ? readyLine(files) : r.headline)}</h2>${sub2 ? `<p class="done__sub">${esc(sub2)}</p>` : ''}</div>${mood('happy', 'mood mood--done')}</div>
      ${r.compare && !views.pick?.(r)?.consumes?.has('compare') ? changeHTML(r.compare) : ''}
      ${save ? `<div class="done__save">${save}<p class="done__saved" data-saved aria-live="polite" hidden></p></div>` : ''}
      ${body.trim() ? `<div class="done__body">${body}</div>` : ''}
      ${r.checks?.length ? `<ul class="done__checks" role="list" aria-live="polite" style="list-style:none;margin:0;padding:0">${r.checks.map((c, i) => `<li data-check="${i}"><div class="notice notice--wait"><span class="spinner spinner--sm" aria-hidden="true"></span><span>${esc(c.doing || 'Checking…')}</span></div></li>`).join('')}</ul>` : ''}
      ${list}
      <div class="actions done__more">${send}${zipBtn}${again}${settings}${restart}</div></div>`);
    wireResult(this.el, r, { items: this.items, rerun: items => { this.items = items; this.run(); } });
    this.unsaved = files.length > 0;
    // After saving: say where it went, and offer to open it when the browser can show that kind of file
    const saved = async list => {
      this.unsaved = false; await lib.saveAll(list); // saving several files takes a moment: don't ask “not saved yet?” while it runs
      const box = this.el.querySelector('[data-saved]'); if (!box) return;
      const one = list.length === 1 ? list[0] : null, canOpen = one && /^(application\/pdf|image\/|text\/|audio\/|video\/)/.test(one.blob?.type || '');
      const named = one && !(files.length === 1 && one === files[0]); // the Save button already shows the main file's name
      box.innerHTML = `${icon('i-check')}<span>${named ? `Saved <strong>${esc(one.name)}</strong> to Downloads` : one ? 'Saved to Downloads' : `Saved ${list.length} files to Downloads`}</span>${canOpen ? `<button type="button" class="btn btn--link btn--sm press" data-open>Open it</button>` : ''}`;
      box.hidden = false;
      if (list === files) this.el.querySelector('[data-save]')?.classList.add('is-saved'); // motion v7: the button says "Saved" in place
      box.querySelector('[data-open]')?.addEventListener('click', () => { const u = lib.url(one.blob); window.open(u, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60_000); });
    };
    this.el.querySelector('[data-save]')?.addEventListener('click', () => saved(files));
    this.el.querySelector('.done__body')?.addEventListener('click', e => { if (e.target.closest('[data-save-part],[data-save-pic],[data-save-live]')) this.unsaved = false; });
    this.el.querySelectorAll('[data-save-one]').forEach(b => b.addEventListener('click', () => saved([files[+b.dataset.saveOne]])));
    this.el.querySelector('[data-settings]')?.addEventListener('click', () => this.setup(true));
    this.el.querySelector('[data-send]')?.addEventListener('click', () => lib.sendAll(files).then(() => { this.unsaved = false; }, () => {}));
    this.el.querySelector('[data-zip]')?.addEventListener('click', async e => { const b = e.currentTarget; b.disabled = true; try { await saved([await lib.zip(files, `${lib.baseName(files[0]) || j.id}-and-${files.length - 1}-more.zip`)]); } finally { b.disabled = false; } });
    this.el.querySelector('[data-repeat]')?.addEventListener('click', async () => {
      this.items = await Promise.all(files.map(async f => ({ ...(await import('./analyze.js').then(m => m.analyzeOne(new File([f.blob], f.name, { type: f.blob.type })))) })));
      this.run();
    });
    (this.el.querySelector('[data-save]') || this.el.querySelector('[data-copy-text],[data-copy-value]') || this.el.querySelector('[data-restart]'))?.focus({ preventScroll: true });
    this.runChecks(r);
    this.offerNext(r);
  }

  // 5a ─ Checks that don't change the result (a second way of working it out, a read-back) run after it is shown:
  // "Checking…" turns into "Checked" (or a warning) in place. Result.checks: [{ doing, run: () => ({ ok, text }) }]
  runChecks(r) {
    const t = this.token;
    (r.checks || []).forEach((c, i) => {
      const end = perf.begin(`check (after the result) ${i}`);
      Promise.resolve().then(() => c.run()).then(v => v, e => ({ ok: false, text: friendly(e) })).then(v => {
        end();
        const li = t === this.token && this.el.querySelector(`[data-check="${i}"]`); if (!li) return;
        li.innerHTML = v?.text ? `<div class="notice notice--${v.ok ? 'ok' : 'bad'}">${icon(v.ok ? 'i-check' : 'i-alert')}<span>${esc(v.text)}</span></div>` : '';
      });
    });
  }

  // 5b ─ Chain: what came out can go straight into another tool (no saving and choosing it again)
  async resultItems(r, live = false) {
    const files = r.files || [];
    if (files.length) {
      const { analyzeOne } = await import('./analyze.js');
      return Promise.all(files.slice(0, 50).map(f => analyzeOne(new File([f.blob], f.name, { type: f.blob.type || '' }))));
    }
    const text = typeof r.text === 'string' ? r.text : (!live && r.value != null && typeof r.value !== 'object' ? String(r.value) : '');
    return text.trim() ? [textItem(text)] : [];
  }
  async offerNext(r, where = this.el, live = false) {
    const t = this.token, id = this.job?.id;
    if (live && !(r.files?.length || (typeof r.text === 'string' && r.text.length > 20))) return where.querySelector('.chain')?.remove();
    let items; try { [items] = await Promise.all([this.resultItems(r, live), loadAll()]); } catch { items = []; } // "keep going" lists every tool
    if (t !== this.token) return;
    let yours = false;
    if (!items.length && !live && this.items?.length) { items = this.items; yours = true; } // nothing new came out: keep going with what they gave us
    if (!items.length) return;
    const jobs = toolsFor(items).filter(j => j.id !== id);
    if (!jobs.length) return;
    const key = `${yours}|${items.length}|${items[0]?.pasted ? 'text' : items[0]?.name || ''}|${jobs.map(j => j.id).join()}`;
    if (where.querySelector('.chain')?.dataset.key === key) return; // the same offer (a live tool after each change): leave it be, no redraw or second entrance
    where.querySelector('.chain')?.remove();
    const SHOW = 8, what = yours ? (items.length > 1 ? `your ${items.length} files` : items[0].pasted ? 'your text' : `your ${items[0].name ? `file (${items[0].name})` : 'file'}`) : items.length > 1 ? `these ${items.length} files` : items[0].pasted ? 'this text' : 'this file';
    const pill = j => `<li><button class="chain__job press" data-chain="${j.id}">${thumb(j, { badge: false })}<span><span class="chain__name">${esc(j.title ? j.title(items) : j.name)}</span>${j.via ? `<span class="chain__via">First we ${esc(j.via)}</span>` : ''}</span></button></li>`; // the thumbnail's colour already says the kind
    where.insertAdjacentHTML('beforeend', `<section class="chain" data-key="${esc(key)}" aria-label="Keep going with the result">
      <div class="chain__head"><h2 class="chain__title">${yours ? 'Try another tool' : `Keep going with ${what}`}</h2>
        ${jobs.length > SHOW ? `<label class="chain__find"><span class="vh">Find a tool for ${what}</span>${icon('i-search')}<input type="search" placeholder="Find a tool" data-chain-find></label>` : ''}</div>
      <ul class="chain__list" role="list" data-chain-list>${jobs.slice(0, SHOW).map(pill).join('')}</ul>
      ${jobs.length > SHOW ? `<button class="btn btn--link chain__all" data-chain-all>Show all ${jobs.length}</button>` : ''}</section>`);
    const list = where.querySelector('[data-chain-list]'), all = where.querySelector('[data-chain-all]');
    const draw = shown => { list.innerHTML = shown.map(pill).join('') || '<li class="meta">No tool matches that.</li>'; };
    all?.addEventListener('click', () => { draw(jobs); all.remove(); });
    where.querySelector('[data-chain-find]')?.addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase(); all?.remove();
      const hay = j => [j.name, typeof j.help === 'string' ? j.help : '', [].concat(j.words || []).join(' '), CATS[j.cat]?.name || ''].join(' ').toLowerCase();
      draw(q ? jobs.filter(j => q.split(/\s+/).every(w => hay(j).includes(w))) : jobs.slice(0, SHOW));
    });
    list.addEventListener('click', e => { const b = e.target.closest('[data-chain]'); if (!b) return;
      const job = JOBS.get(b.dataset.chain);
      if (this.el.id === 'tool-flow') { pendingChain = { items }; go(P.tool(job.id)); return; }
      this.useJob(job, items);
    });
  }

  // Something went wrong: say what, in plain words, and offer the next step
  problem(e, chooseAgain = false, title) {
    const j = this.job, retry = !chooseAgain && j && (this.items?.length || j.input?.type === 'none');
    const fileWord = j?.input?.type === 'text' ? 'text' : 'file';
    this.stage('problem', `<div class="stage__view" role="alert">
      ${mood('oops', 'mood mood--sm')}<h2 class="stage__msg">${esc(title || 'That didn’t work')}</h2>
      <p class="problem__why">${esc(friendly(e))}</p>
      <div class="actions">${retry ? `<button class="btn btn--primary btn--lg press" data-retry>${icon('i-again')}Try again</button><button class="btn btn--secondary btn--lg press" data-restart>${icon('i-file')}Use a different ${fileWord}</button>`
        : `<button class="btn btn--primary btn--lg press" data-restart>${icon('i-file')}${chooseAgain ? `Choose a different ${fileWord}` : 'Start again'}</button>`}
        ${this.fromHome ? `<button class="btn btn--tonal btn--lg press" data-back>${icon('i-left')}Do something else with it</button>` : ''}</div>
      <p class="meta">${retry && this.items?.length ? 'Your file has not been changed. ' : ''}<a href="#help">Get help</a></p></div>`);
    this.el.querySelector('[data-retry]')?.addEventListener('click', () => this.run());
    this.el.querySelector('[data-retry],[data-restart]').focus({ preventScroll: true });
    if (this.items?.length) this.offerNext({}, this.el);
  }
}

// Error messages people can act on (a tool's own message is already plain words; browser errors are not)
function friendly(e) {
  const m = String(e?.message || e || '');
  if (!m) return 'Something went wrong. Try again.';
  if (/failed to fetch|networkerror|load failed|dynamically imported module/i.test(m)) return 'We couldn’t load part of this tool. Check you are online, then try again.';
  if (/out of memory|allocation failed|array buffer|invalid array length|maximum call stack/i.test(m)) return 'This is too big for this computer to do in one go. Try a smaller file, or fewer files at once.';
  // A tool's own message is a plain sentence: keep it (one-sentence messages like “This PDF has no password, so there is nothing to unlock.” were being swapped for the wrong one)
  if (/^[A-Z“][^`{}<>=]*[.!?”]$/.test(m) && !/^(TypeError|ReferenceError|SyntaxError|RangeError|Error)\b|is not a function|cannot read|undefined/i.test(m)) return m;
  if (/encrypt|password/i.test(m) && !/[.!?]\s/.test(m)) return 'This PDF is locked with a password. Unlock it first, then try again.';
  if (/^(TypeError|ReferenceError|SyntaxError|RangeError)|undefined|null|is not a function|cannot read|unexpected token/i.test(m)) return 'Something went wrong on our side. Try again. If it keeps happening, try a different file.';
  return m;
}

// A plain headline when the tool only said "Done"
function readyLine(files) {
  if (!files.length) return 'All done';
  const kinds = [...new Set(files.map(f => views.kindOf?.(f) || 'other'))], k = kinds.length === 1 ? kinds[0] : 'other', many = files.length > 1;
  const word = { pdf: ['PDF', 'PDFs'], image: ['picture', 'pictures'], audio: ['sound file', 'sound files'], video: ['video', 'videos'], csv: ['table', 'tables'] }[k] || ['file', 'files'];
  return many ? `Your ${files.length} ${word[1]} are ready` : `Your ${word[0]} is ready`;
}

// "What changed": the size before and after, as words and as two bars
function changeHTML({ before, after }) {
  const p = lib.pct(before, after), max = Math.max(before, after, 1);
  const word = p >= 1 ? `${p}% smaller` : p <= -1 ? `${-p}% bigger` : 'About the same size';
  const bar = (label, n, cls = '') => `<span class="change__label">${label}</span><span class="change__track"><span class="change__bar${cls}" style="--w:${Math.max(2, Math.round(n / max * 100))}%"></span></span><span class="change__num num">${esc(lib.size(n))}</span>`;
  return `<div class="change${p >= 1 ? ' is-smaller' : ''}"><p class="change__word">${esc(word)}</p>
    <div class="change__rows">${bar('Before', before)}${bar('After', after, ' change__bar--after')}</div></div>`;
}

function ctx(flow, progress, text) {
  const items = flow.items || [];
  return { items, files: items.map(i => i.file), text, options: flow.options || {}, progress, lib };
}
// A text tool chosen for a dropped text file gets that file's text
const TEXTUAL = new Set(['text', 'json', 'csv', 'markdown', 'yaml', 'xml', 'html', 'code', 'subtitles', 'svg']);
async function fillText(items) {
  for (const it of items || []) if (it.text == null && TEXTUAL.has(it.kind) && it.size < 20e6) it.text = await it.file.text();
}

// ── Option fields ──
// A link can open a tool already set up: /numbers/stone-to-kg-converter/?from=st&to=kg (the chart pages do this).
// Only a tool's own option names, and only values the option accepts; anything else is ignored. The page's address stays canonical.
function withPreset(j, opts) {
  const q = new URLSearchParams(location.search), pre = P.on ? P.preset() : null;
  if (pre?.tool === j.id) for (const [k, v] of Object.entries(pre.set || {})) if (!q.has(k)) q.set(k, String(v)); // a preset page (/photos/png-to-jpg/): its own settings
  for (const o of j.options || []) {
    if (!q.has(o.id)) continue;
    const v = q.get(o.id);
    if (o.choices) { const c = o.choices.find(c => String(c.value) === v); if (c) opts[o.id] = c.value; }
    else if (o.type === 'number' && v.trim() !== '' && Number.isFinite(+v)) opts[o.id] = +v;
  }
  return opts;
}
function field(o, v, uid = '') {
  const id = `${uid}opt-${o.id}`, hint = o.help ? `<span class="field__hint" id="${id}-h">${esc(o.help)}</span>` : '';
  const desc = o.help ? ` aria-describedby="${id}-h"` : '';
  switch (o.type) {
    case 'area': case 'place': {
      const how = o.type === 'area' ? 'Drag the box over the part you want. Drag a corner to change its size.' : 'Drag the box to where it should go. Drag a corner to make it bigger or smaller.';
      return `<div class="place place--${o.type}" data-opt="${o.id}" data-place>
        <p class="place__label">${esc(o.label)}</p>
        <div class="place__pages" data-pages hidden><button type="button" class="btn btn--secondary btn--sm press" data-page-prev>${icon('i-left')}Previous page</button><span class="place__pageno" data-pageno aria-live="polite"></span><button type="button" class="btn btn--secondary btn--sm press" data-page-next>Next page${icon('i-go')}</button></div>
        <div class="place__frame" data-frame><span class="spinner" aria-hidden="true"></span><img data-img alt="" hidden>
          <div class="place__box" data-box tabindex="0" role="group" aria-label="${esc(o.boxLabel || o.label)}. Arrow keys move it. Shift and the arrow keys change its size." hidden>
            <span class="place__tag" data-tag>${esc(o.boxLabel || '')}</span>
            <span class="place__handle" data-h="nw"></span><span class="place__handle" data-h="ne"></span><span class="place__handle" data-h="sw"></span><span class="place__handle" data-h="se"></span>
          </div></div>
        <p class="field__hint">${esc(o.help || how)} You can also use the arrow keys.</p></div>`;
    }
    case 'choice':
      return `<fieldset class="choices" data-opt="${o.id}"><legend>${esc(o.label)}</legend>${o.choices.map(c => `<label class="choice"><input type="radio" name="${id}" value="${esc(c.value)}" ${String(c.value) === String(v) ? 'checked' : ''}><span class="choice__title">${esc(c.label)}</span>${c.help ? `<span class="choice__help">${esc(c.help)}</span>` : ''}</label>`).join('')}</fieldset>`;
    case 'check':
      return `<label class="check" data-opt="${o.id}"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}>${esc(o.label)}</label>`;
    case 'select':
      return `<div class="field" data-opt="${o.id}"><label for="${id}">${esc(o.label)}</label><select id="${id}"${desc}>${o.choices.map(c => `<option value="${esc(c.value)}" ${String(c.value) === String(v) ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>${hint}</div>`;
    case 'textarea':
      return `<div class="field" data-opt="${o.id}"><label for="${id}">${esc(o.label)}</label><textarea id="${id}" rows="4" placeholder="${esc(o.placeholder || '')}"${desc}>${esc(v)}</textarea>${hint}</div>`;
    case 'range':
      return `<div class="field" data-opt="${o.id}"><label for="${id}">${esc(o.label)}: <output for="${id}">${esc(v)}${esc(o.unit || '')}</output></label><input type="range" id="${id}" min="${o.min ?? 0}" max="${o.max ?? 100}" step="${o.step ?? 1}" value="${esc(v)}"${desc} oninput="this.previousElementSibling.querySelector('output').value=this.value+'${esc(o.unit || '')}'">${hint}</div>`;
    case 'password':
      return `<div class="field field--secret" data-opt="${o.id}"><label for="${id}">${esc(o.label)}</label><span class="secret"><input type="password" id="${id}" value="${esc(v)}" autocomplete="${o.autocomplete || 'new-password'}" spellcheck="false" placeholder="${esc(o.placeholder || '')}"${desc}><button type="button" class="btn btn--tonal btn--sm press" aria-pressed="false" onclick="const i=this.previousElementSibling,s=i.type==='password';i.type=s?'text':'password';this.setAttribute('aria-pressed',s);this.textContent=s?'Hide':'Show'">Show</button></span>${hint}</div>`;
    default: {
      const type = { number: 'number', color: 'color', date: 'date', time: 'time', text: 'text', 'datetime': 'datetime-local' }[o.type] || 'text';
      const extra = type === 'number' ? ` inputmode="decimal" step="${o.step ?? 'any'}"${o.min != null ? ` min="${o.min}"` : ''}${o.max != null ? ` max="${o.max}"` : ''}` : '';
      return `<div class="field" data-opt="${o.id}"><label for="${id}">${esc(o.label)}${o.unit ? ` <span class="meta">(${esc(o.unit)})</span>` : ''}</label><input type="${type}" id="${id}" value="${esc(v)}" placeholder="${esc(o.placeholder || '')}"${extra}${desc}${o.required ? ' required' : ''}>${hint}</div>`;
    }
  }
}
function readForm(form, opts) {
  const out = {};
  for (const o of opts) {
    const box = form.querySelector(`[data-opt="${o.id}"]`);
    if (!box) continue;
    if (o.type === 'area' || o.type === 'place') out[o.id] = box._value ? { ...box._value } : o.default;
    else if (o.type === 'choice') out[o.id] = box.querySelector('input:checked')?.value ?? o.default;
    else if (o.type === 'check') out[o.id] = box.querySelector('input').checked;
    else { const el = box.querySelector('input,select,textarea'); out[o.id] = o.type === 'number' || o.type === 'range' ? (el.value === '' ? null : Number(el.value)) : el.value; }
  }
  return out;
}

// ── Area and Place: choose a spot by dragging a box on the real photo or PDF page ──
// Option: { id, type: 'area'|'place', label, boxLabel, default: { x, y, w, h, page }, // fractions of the page, top-left origin; page: number or 'last'
//           source: 'pdf'|'image' (which dropped file to show; default the first PDF, else the first picture),
//           aspect: number | (values) => number  (width ÷ height in real pixels/points, to lock the box shape; omit for free),
//           ghost: (values, items) => string   (text drawn inside the box, e.g. the typed name) }
// Value given to run(): { x, y, w, h, page } — fractions of the shown page/photo, top-left origin; page is 1-based.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
async function wirePlaces(form, items, opts, values) {
  for (const o of opts.filter(o => o.type === 'area' || o.type === 'place')) {
    const root = form.querySelector(`[data-opt="${o.id}"]`); if (!root) continue;
    const frame = root.querySelector('[data-frame]'), img = root.querySelector('[data-img]'), box = root.querySelector('[data-box]'), tag = root.querySelector('[data-tag]');
    const want = o.source;
    const it = items.find(i => want ? (want === 'pdf' ? i.kind === 'pdf' : want === 'video' ? i.kind === 'video' : lib.IMAGE_KINDS.has(i.kind)) : i.kind === 'pdf') || items.find(i => lib.IMAGE_KINDS.has(i.kind)) || items.find(i => i.kind === 'video' && i.preview);
    if (!it) { root.hidden = true; continue; }
    const d = o.default || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
    let v = { ...d, ...(values?.[o.id] && typeof values[o.id] === 'object' ? values[o.id] : {}) };
    let natW = 1, natH = 1, doc = null, pages = 1;
    // The frame takes the picture's shape as soon as we know it, before the picture is drawn, so nothing below jumps when it appears
    const sized = (w, h) => { if (!(w > 0 && h > 0)) return; frame.classList.add('is-sized'); frame.style.aspectRatio = `${w} / ${h}`; frame.style.width = `min(100%, calc(min(62vh, 40rem) * ${(w / h).toFixed(4)}))`; };
    if (lib.IMAGE_KINDS.has(it.kind) && it.width && it.height) sized(it.width, it.height);
    const show = async () => {
      if (!img.getAttribute('src')) img.hidden = true; // a page change keeps the old page up until the new one is ready (no collapse)
      if (it.kind === 'pdf') {
        doc ??= await lib.openPdf(it.file); pages = doc.numPages;
        if (v.page === 'last' || !v.page) v.page = pages;
        v.page = clamp(+v.page || 1, 1, pages);
        const page = await doc.getPage(v.page); const vp = page.getViewport({ scale: 1 }); natW = vp.width; natH = vp.height; sized(natW, natH);
        // the Previous/Next bar goes in above the picture before it is drawn (after, it pushed the picture down as it appeared)
        const pg = root.querySelector('[data-pages]'); pg.hidden = pages < 2;
        root.querySelector('[data-pageno]').textContent = `Page ${v.page} of ${pages}`;
        root.querySelector('[data-page-prev]').disabled = v.page <= 1; root.querySelector('[data-page-next]').disabled = v.page >= pages;
        img.src = await lib.renderPage(doc, v.page, 1000);
      } else if (it.kind === 'video') {
        if (!it.preview) throw new Error('no frame'); // the browser can't play this video: show the note, don't load "null"
        img.src = it.preview; await Promise.race([img.decode(), new Promise(r => setTimeout(r, 1500))]); natW = img.naturalWidth; natH = img.naturalHeight; v.page = 1; // a frame from the video; same shape
      } else if (['jpeg', 'png', 'gif', 'webp', 'bmp'].includes(it.kind)) { // decoded and shrunk in the picture worker: the page never stalls (was ~150 ms on the page's thread)
        img.src = lib.url(await lib.imageThumb(it.file, 1400, 'image/jpeg', 0.85)); v.page = 1;
        await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 1500))]); natW = img.naturalWidth || it.width || 1; natH = img.naturalHeight || it.height || 1;
      } else {
        const bmp = await lib.decode(it); natW = bmp.width; natH = bmp.height; v.page = 1;
        img.src = lib.url(await lib.toBlob(lib.draw(bmp, { maxEdge: 1400 }), 'image/jpeg', 0.85));
      }
      await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
      sized(natW, natH);
      img.hidden = false; box.hidden = false; frame.querySelector('.spinner')?.remove();
      fit(); paint();
    };
    // lock the box to a real-world shape (e.g. 1:1 crop, or the signature's own shape)
    const ratio = () => { const a = typeof o.aspect === 'function' ? o.aspect(readForm(form, opts), items) : o.aspect; return a ? a * natH / natW : 0; };
    const fit = () => {
      const r = ratio();
      if (r) { // keep the centre and area roughly, match the shape
        const cx = v.x + v.w / 2, cy = v.y + v.h / 2;
        let w = Math.sqrt(v.w * v.h * r), h = w / r;
        if (w > 1) { w = 1; h = w / r; } if (h > 1) { h = 1; w = h * r; }
        v.w = w; v.h = h; v.x = clamp(cx - w / 2, 0, 1 - w); v.y = clamp(cy - h / 2, 0, 1 - h);
      }
      v.x = clamp(v.x, 0, 1 - v.w); v.y = clamp(v.y, 0, 1 - v.h);
    };
    const paint = () => {
      Object.assign(box.style, { left: `${v.x * 100}%`, top: `${v.y * 100}%`, width: `${v.w * 100}%`, height: `${v.h * 100}%` });
      if (o.ghost) tag.textContent = o.ghost(readForm(form, opts), items) || o.boxLabel || '';
      root._value = { x: +v.x.toFixed(4), y: +v.y.toFixed(4), w: +v.w.toFixed(4), h: +v.h.toFixed(4), page: v.page };
    };
    const MIN = 0.04;
    const resize = (corner, dx, dy) => {
      let { x, y, w, h } = v; const r = ratio();
      if (corner.includes('e')) w = clamp(w + dx, MIN, 1 - x); if (corner.includes('s')) h = clamp(h + dy, MIN, 1 - y);
      if (corner.includes('w')) { const nx = clamp(x + dx, 0, x + w - MIN); w += x - nx; x = nx; }
      if (corner.includes('n')) { const ny = clamp(y + dy, 0, y + h - MIN); h += y - ny; y = ny; }
      if (r) { // keep the shape: follow the larger change (an up/down drag or Shift+↓ grows it too, not only sideways)
        if (Math.abs(dy) > Math.abs(dx)) { const nw = clamp(h * r, MIN, corner.includes('w') ? x + w : 1 - x); if (corner.includes('w')) x += w - nw; w = nw; }
        const nh = w / r; if (corner.includes('n')) y += h - nh; h = nh;
        if (y < 0 || y + h > 1) return;
      }
      v = { ...v, x, y, w, h };
    };
    let drag = null;
    box.addEventListener('pointerdown', e => {
      e.preventDefault(); box.setPointerCapture(e.pointerId); box.focus({ preventScroll: true });
      drag = { corner: e.target.dataset.h || null, px: e.clientX, py: e.clientY };
    });
    box.addEventListener('pointermove', e => {
      if (!drag) return;
      const r = img.getBoundingClientRect(), dx = (e.clientX - drag.px) / r.width, dy = (e.clientY - drag.py) / r.height;
      drag.px = e.clientX; drag.py = e.clientY;
      if (drag.corner) resize(drag.corner, dx, dy); else { v.x = clamp(v.x + dx, 0, 1 - v.w); v.y = clamp(v.y + dy, 0, 1 - v.h); }
      paint();
    });
    const end = () => { drag = null; };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    // click on the picture: move the box there
    img.addEventListener('pointerdown', e => {
      const r = img.getBoundingClientRect();
      v.x = clamp((e.clientX - r.left) / r.width - v.w / 2, 0, 1 - v.w); v.y = clamp((e.clientY - r.top) / r.height - v.h / 2, 0, 1 - v.h); paint();
    });
    box.addEventListener('keydown', e => {
      const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return;
      e.preventDefault(); const step = 0.01 * (e.altKey ? 0.25 : 1);
      if (e.shiftKey) resize('se', k[0] * step, k[1] * step); else { v.x = clamp(v.x + k[0] * step, 0, 1 - v.w); v.y = clamp(v.y + k[1] * step, 0, 1 - v.h); }
      paint();
    });
    root.querySelector('[data-page-prev]').addEventListener('click', () => { v.page--; show(); });
    root.querySelector('[data-page-next]').addEventListener('click', () => { v.page++; show(); });
    form.addEventListener('input', e => { if (!root.contains(e.target)) { fit(); paint(); } });
    form.addEventListener('change', e => { if (!root.contains(e.target)) { fit(); paint(); } });
    try { await show(); } catch (e) { frame.innerHTML = `<p class="meta">We couldn’t show a preview. The settings will still work.</p>`; root._value = v; }
  }
}

// ── Results ──
let pendingChain = null;
const REDUCED = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// When the person last pressed something, and last scrolled themselves: the box grows at once after their own press,
// and we never pull the page while they are scrolling it (a smooth scroll fighting a finger or wheel feels like a jerk)
let lastInput = -1e9, lastScroll = -1e9;
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { lastInput = performance.now(); }, { capture: true, passive: true });
for (const t of ['wheel', 'touchmove']) addEventListener(t, () => { lastScroll = performance.now(); }, { capture: true, passive: true });
// motion v7: a button whose label turns into "Copied" holds both labels in one grid cell (components.css .swap), so it never changes size
function swapReady(b) { if (!b || b.querySelector(':scope > .swap')) return; b.innerHTML = `<span class="swap"><span class="swap__a">${b.innerHTML}</span><span class="swap__b" aria-hidden="true">${icon('i-check')}Copied</span></span>`; }
// Bring the working box into view when it changes below or above what you're looking at
function keepInView(el) {
  const top = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mast-h')) || 4.5) * parseFloat(getComputedStyle(document.documentElement).fontSize) + 56;
  const r = el.getBoundingClientRect();
  if (performance.now() - lastScroll < 800) return;
  if (r.top < top - 8 || r.top > innerHeight * 0.55) window.scrollTo({ top: scrollY + r.top - top, behavior: REDUCED() ? 'instant' : 'smooth' });
}
// Every tool that can take these items: best guesses first, then every other tool whose input accepts them.
function toolsFor(items) {
  const best = suggest(items), seen = new Set(best.map(j => j.id));
  const direct = [], via = [];
  for (const j of JOBS.values()) {
    if (seen.has(j.id) || !j.input || j.input.type === 'none') continue;
    const how = canAdapt(items, j); if (!how) continue;
    (how === 'same' ? direct : via).push(how === 'same' ? j : Object.assign(Object.create(j), { via: HOW[how](items) }));
  }
  return [...best, ...direct, ...via];
} // result carried into the next tool page
// framed: Flow.done draws the tick, headline, sub line and size change itself (the frame); this draws only the body
function resultHTML(r, live = false, framed = false) {
  let h = '';
  const v = views.pick(r, live), own = k => v?.consumes.has(k); // a result view shows these parts itself
  if (!live && !framed) h += r.preview ? `<span class="stage__icon">${icon('i-check')}</span>` : (mood('happy', 'mood mood--sm') || '');
  if (r.headline && !framed && !(live && own('headline-live'))) h += `<p class="stage__msg">${esc(r.headline)}</p>`; // the number view says it with the answer
  if (r.compare && !framed) h += `<p class="stage__compare num">${esc(lib.size(r.compare.before))} → ${esc(lib.size(r.compare.after))}</p>`;
  if (r.value != null && !own('value')) h += `<div class="result-value"><output class="num">${esc(r.value)}</output><button type="button" class="btn btn--secondary btn--sm press" data-copy-value>${icon('i-copy')}Copy</button></div>`;
  const subLast = live && own('value'); // a live number answer comes first: its notes go under it, so on a phone the answer is in view
  if (r.sub && !framed && !subLast) h += `<p class="meta">${esc(r.sub)}</p>`;
  if (v) h += views.slot(v);
  if (r.sub && !framed && subLast) h += `<p class="meta">${esc(r.sub)}</p>`;
  if (r.preview && !own('preview')) h += `<img class="result-pic" src="${r.preview}" alt="Preview of the result" decoding="async">`; // a big picture decodes off the frame: the done screen shows at once
  if (r.html && !own('html')) h += `<div class="result-html">${r.html}</div>`; // only tool-generated markup (e.g. a QR code SVG); never user text
  if (r.rows?.length && !own('rows')) h += `<dl class="result-rows">${r.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
  if (r.table && !own('table')) h += `<div class="result-table"><table><thead><tr>${r.table.head.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.table.rows.slice(0, 200).map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>${r.table.rows.length > 200 ? `<p class="meta">Showing the first 200 of ${r.table.rows.length.toLocaleString()} rows. Save it to get them all.</p>` : ''}</div>`;
  if (r.text != null && !own('text')) h += `<div class="paste"><textarea class="result-text" readonly aria-label="Result">${esc(r.text)}</textarea><button type="button" class="btn btn--secondary press" data-copy-text>${icon('i-copy')}Copy the text</button></div>`;
  if (live && r.files?.length) h += `<div class="actions"><button type="button" class="btn btn--primary press" data-save-live>${icon('i-save')}${esc(r.label?.save || 'Save it')}</button></div>`;
  return h;
}
// A result nobody has saved yet: ask before it is thrown away
// Never the browser's own alert/confirm boxes: our own dialog, in our style
function ask({ title, text = '', yes, no }) {
  return new Promise(done => {
    const d = document.createElement('dialog');
    d.className = 'ask';
    d.innerHTML = `<h2 class="ask__title">${esc(title)}</h2>${text ? `<p class="ask__text">${esc(text)}</p>` : ''}
      <div class="ask__actions"><button type="button" class="btn btn--primary press" data-a="no">${esc(no)}</button><button type="button" class="btn btn--secondary press" data-a="yes">${esc(yes)}</button></div>`;
    const end = v => { if (!d.open) return; d.close(); done(v); setTimeout(() => d.remove(), 200); }; // motion v7: closing fades out (150 ms, components.css), then it goes
    d.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) end(b.dataset.a === 'yes'); else if (e.target === d) end(false); });
    d.addEventListener('cancel', e => { e.preventDefault(); end(false); });
    document.body.append(d); d.showModal(); d.querySelector('[data-a="no"]').focus();
  });
}
// A result nobody has saved yet: ask before it is thrown away. `again` repeats what they were doing if they choose to leave.
function leaveOK(again) {
  if (!flow?.unsaved || !flow.el.querySelector('[data-state="done"]') || flow.el.closest('[hidden]')) return true;
  ask({ title: 'Your result isn’t saved yet', yes: 'Leave without saving', no: 'Go back' }).then(leave => {
    if (leave) { flow.unsaved = false; again?.(); }
    else flow.el.querySelector('[data-save], .btn--primary')?.focus();
  });
  return false;
}
addEventListener('beforeunload', e => { if (flow?.unsaved && flow.el.querySelector('[data-state="done"]')) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('click', e => {
  const away = e.target.closest('[data-restart], [data-back], [data-chip], [data-try], [data-settings], a[href^="#"], a[href^="/"], .logo');
  if (away && !away.closest('.chain, [data-chain]') && !leaveOK(() => away.click())) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
function wireResult(root, r, ctx = {}) {
  const mounted = views.mount(root, r, ctx);
  const copied = b => { swapReady(b); b.classList.add('is-done'); clearTimeout(b._done); b._done = setTimeout(() => b.classList.remove('is-done'), 1600); };
  root.querySelectorAll('[data-copy-text],[data-copy-value]').forEach(swapReady); // sized for both words before the first paint
  root.querySelector('[data-copy-value]')?.addEventListener('click', e => { const b = e.currentTarget; lib.copy(String(r.value)).then(() => copied(b)); }); // currentTarget is null once the click is over
  root.querySelector('[data-copy-text]')?.addEventListener('click', e => { const b = e.currentTarget; lib.copy(r.text).then(() => copied(b)); });
  root.querySelector('[data-save-live]')?.addEventListener('click', () => lib.saveAll(r.files));
  root.querySelectorAll('[data-copy-text],[data-copy-value]').forEach(b => b.addEventListener('click', () => { if (flow && !r.files?.length) flow.unsaved = false; }));
  return mounted; // resolves when the result view has drawn itself
}

// ══ Pages ══
let flow = null, chip = 'all', query = '', homePage = 'feed';
const VIEWS = ['home', 'tool', 'help'];
// Which sidebar item is the current page: home (Discover), recent, all, help, or none (a kind of tool, a tool)
function navNow(v) {
  if (v !== 'home') return v;
  if (query) return '';
  return { feed: 'home', recent: 'recent', all: 'all' }[homePage] || '';
}
// One h1 on the page: the shown view's. A hidden view keeps its title as an h2 until it is shown (search engines render the page too)
const retag = (h, tag) => { const n = document.createElement(tag); for (const a of h.attributes) n.setAttribute(a.name, a.value); n.append(...h.childNodes); h.replaceWith(n); return n; };
function heads(v) { for (const x of VIEWS) { const box = $(`#view-${x}`); if (x === v) box.querySelectorAll('h2[data-h1]').forEach(h => retag(h, 'h1').removeAttribute('data-h1')); else box.querySelectorAll('h1').forEach(h => retag(h, 'h2').setAttribute('data-h1', '')); } }
function show(v) { for (const x of VIEWS) $(`#view-${x}`).hidden = x !== v; heads(v); const h = navNow(v); document.querySelectorAll('[data-nav]').forEach(a => a.dataset.nav === h ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); }
function catAvatar(c) { return `<span class="guide__avatar" style="--c:${c.color}" aria-hidden="true">${icon(c.icon)}</span>`; }
function renderChrome(active = chip) {
  const all = [...JOBS.values()];
  const counts = allLoaded() ? {} : jobCounts(); if (allLoaded()) for (const j of all) counts[j.cat] = (counts[j.cat] || 0) + 1; // (before every file is in: from jobs/where.js)
  const cats = Object.entries(CATS).filter(([k]) => counts[k]);
  const bar = [['all', { name: 'All' }], ...cats].map(([k, c]) => `<li><button class="chip press" data-chip="${k}" aria-pressed="${active === k}">${esc(c.short || c.name)}</button></li>`).join('');
  document.querySelectorAll('[data-chipbar]').forEach(u => {
    // (measure the old pill only when it will move: reading its box forces a whole-page layout, ~30 ms on a phone on every page change;
    // the bar isn't shown under 720 px, see .chips--bar)
    const old = u.querySelector('.chip[aria-pressed="true"]'), was = old && old.dataset.chip !== active && !u.closest('[hidden]') && !matchMedia('(max-width: 719px)').matches ? { k: old.dataset.chip, r: old.getBoundingClientRect() } : null;
    u.innerHTML = bar;
    // motion v7: the pill slides from the last chip to the new one (220 ms ease-out, transform only); never on reduced motion
    const now = was && was.k !== active && !REDUCED() && u.querySelector('.chip[aria-pressed="true"]');
    if (!now) return;
    const r = now.getBoundingClientRect(); if (!r.width) return;
    now.style.zIndex = 1;
    // Next-door chip: the pill slides over. Further away it would pass over other labels, so it settles in place instead (160 ms).
    const chips = [...u.querySelectorAll('.chip')], gap = Math.abs(chips.indexOf(now) - chips.findIndex(c => c.dataset.chip === was.k));
    const a = gap === 1
      ? now.animate([{ transform: `translateX(${was.r.left - r.left}px) scaleX(${was.r.width / r.width})` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', pseudoElement: '::before' })
      : now.animate([{ opacity: 0, transform: 'scale(0.9)', transformOrigin: 'center' }, { opacity: 1, transform: 'none', transformOrigin: 'center' }], { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', pseudoElement: '::before' });
    a.onfinish = a.oncancel = () => { now.style.zIndex = ''; };
  });
  $('[data-guide-cats]').innerHTML = cats.map(([k, c]) => (P.on ? `<li><a class="guide__item press" href="${P.hub(k)}" data-chip="${k}"${chip === k ? ' aria-current="page"' : ''}>${catAvatar(c)}<span>${esc(c.name)}</span><span class="guide__count">${counts[k]}</span></a></li>` : `<li><button class="guide__item press" data-chip="${k}" aria-pressed="${chip === k}">${catAvatar(c)}<span>${esc(c.name)}</span><span class="guide__count">${counts[k]}</span></button></li>`)).join('');
  return { all, counts };
}

// The home view's pages: Discover ('feed'), 'recent', a kind of tool ('hub', with chip), 'all'. A search (query) shows results on any of them.
function renderHome({ page } = {}) {
  if (page) homePage = page;
  show('home');
  if (!P.on) document.title = 'CleverTools · Free tools for PDFs, photos, text and more'; // built pages keep their own title
  if (!flow || flow.el !== $('#home-flow') || (flow.job && !flow.fromHome)) { if (flow) flow.token++; flow = new Flow($('#home-flow')); }
  const { all, counts } = renderChrome(homePage === 'hub' ? chip : 'all');
  const now = query ? 'search' : homePage;
  const p = store.renderHome({ all, counts, page: now, cat: chip, query });
  if (p.grid !== false) {
    // The grid of rows: a kind, a search, or All tools. Built pages already hold it (same rows, same fingerprint): then nothing is redrawn.
    const list = search(query, homePage === 'hub' ? all.filter(j => j.cat === chip) : all);
    if (query) $('[data-all-title]').textContent = `${list.length ? list.length.toLocaleString() : 'No'} ${list.length === 1 ? 'tool' : 'tools'} for “${query}”`;
    // The first screenfuls now, the rest in small batches while the page is idle: drawing all 600 at once held a page change ~55 ms on a phone.
    const grid = $('[data-grid="all"]'), cards = list.slice(0, query ? 60 : 600).map(j => `<li>${card(j, { inCat: now === 'hub' })}</li>`), sig = store.sig(cards.join(''));
    if (grid.dataset.sig !== sig) {
      const FIRST = 36, token = grid._fill = (grid._fill || 0) + 1;
      grid.dataset.sig = sig; grid.innerHTML = cards.slice(0, FIRST).join('');
      const idle = window.requestIdleCallback ? f => requestIdleCallback(f, { timeout: 300 }) : f => setTimeout(f, 30);
      const more = (k = FIRST) => { if (grid._fill !== token || k >= cards.length) return; grid.insertAdjacentHTML('beforeend', cards.slice(k, k + 60).join('')); idle(() => more(k + 60)); };
      if (cards.length > FIRST) idle(() => more());
    }
    $('[data-empty]').hidden = !!list.length;
    $('[data-empty-text]').textContent = `We don’t have a tool for “${query}” yet.`;
  }
}

function renderTool(id, waited = false) {
  let j = JOBS.get(id);
  if (!waited && (!j || j.$stub) && (WHERE[id] || !allLoaded())) { const at = location.href; ensureJob(id).then(() => { if (at === location.href) renderTool(id, true); }); return; } // its file isn't in yet
  if (j?.$stub) j = null; // its file didn't load: "can't find that"
  if (!j) { if (P.on) go('/', true); else location.hash = ''; return; }
  renderChrome(j.cat);
  show('tool');
  if (!P.on) document.title = `${j.name} · CleverTools`; // built pages keep their own title
  const time = j.time === 'Instant' ? 'Instant' : `About ${j.time.toLowerCase().replace(/(\d+) (sec|min)\b/, (_, n, u) => `${n} ${u === 'sec' ? 'second' : 'minute'}${n === '1' ? '' : 's'}`)}`;
  const pre = P.on ? P.preset() : null; // a preset page has its own heading and line (the same as the built page)
  store.renderTool(j, pre?.tool === j.id ? { time, name: pre.name, sub: pre.sub } : { time, aka: P.aka(j.id) }); // header, About, Information (the same as the built page)
  const same = [...JOBS.values()].filter(x => x.id !== j.id && x.cat === j.cat);
  // (a built page already lists them from every tool; while only this tool's own file has loaded, the list here may be short: keep the page's)
  if (!(P.on && !renderTool.done && $('#next').dataset.sig)) store.put($('#next'), same.slice(0, 5).map(x => `<li>${card(x, { inCat: true })}</li>`).join(''));
  renderTool.done = true;
  if (flow) flow.token++; // a run still going on the page we left must not draw its result over this one
  flow = new Flow($('#tool-flow'), { job: j });
  if (pendingChain) { const { items } = pendingChain; pendingChain = null; flow.lastText = items[0]?.pasted ? items[0].text : flow.lastText; flow.useJob(j, items, false); }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function route() {
  if (P.on) return routePath();
  const h = decodeURIComponent(location.hash.slice(1));
  const q = new URLSearchParams(location.search).get('q');
  if (q != null && !h) { query = q; $('#q') && ($('#q').value = q); }
  if (h.startsWith('tool=')) { chip = 'all'; return renderTool(h.slice(5)); } // the sidebar marks a kind only on its own page
  if (h === 'help') { chip = 'all'; show('help'); document.title = 'Help · CleverTools'; return; }
  if (h.startsWith('cat=')) { chip = h.slice(4); return renderHome({ page: 'hub' }); }
  if (h === 'all') { chip = 'all'; return renderHome({ page: 'all' }); }
  if (h === 'recent') { chip = 'all'; return renderHome({ page: 'recent' }); }
  if (h === 'home') { chip = 'all'; query = ''; $('#q') && ($('#q').value = ''); } // Discover is the front page, not the last kind you looked at
  renderHome({ page: 'feed' });
}

// Built pages: the page comes from the address (/pdf/compress/), not from #tool=
function routePath() {
  const r = P.parse(), q = new URLSearchParams(location.search).get('q');
  if (q != null) { query = q; $('#q') && ($('#q').value = q); }
  if (r?.page === 'tool') { chip = 'all'; return renderTool(r.id); } // the sidebar marks a kind only on its own page (as built)
  chip = 'all';
  if (r?.page === 'help') { renderChrome(); return show('help'); }
  if (r?.page === 'hub') { chip = r.id; return renderHome({ page: 'hub' }); }
  if (r?.page === 'all') { chip = 'all'; return renderHome({ page: 'all' }); }
  if (r?.page === 'recent') { chip = 'all'; return renderHome({ page: 'recent' }); }
  if (r?.page === 'home') { chip = 'all'; return renderHome({ page: 'feed' }); }
  renderChrome(); show('none'); // the "can't find that page" page: its words are in the page itself
}
// Go to another page. Built pages: one history entry, the view changes here, and the head (title, canonical…) comes from the real page.
let navs = 0;
function go(href, replace = false) {
  if (!P.on) { location.hash = href.replace(/^#/, ''); return; }
  const u = new URL(href, location.href);
  if (u.href === location.href) return;
  if (!replace) history.replaceState({ ...(history.state || {}), y: scrollY }, ''); // remember where you were, for Back
  history[replace ? 'replaceState' : 'pushState'](null, '', u.pathname + u.search + u.hash);
  navigated(replace ? null : 0);
}
// y: where the new page starts. A new page starts at the top; Back/Forward goes back to where you were on that page.
function navigated(y = history.state?.y ?? 0) {
  const n = ++navs;
  transition(() => { route(); if (y != null) window.scrollTo({ top: y, behavior: 'instant' }); });
  P.swapHead(location.pathname, () => n === navs);
  dispatchEvent(new Event('ch:route'));
}

// ── Global wiring ──
document.addEventListener('click', e => {
  const c = e.target.closest('[data-chip]'); if (c && P.on) { e.preventDefault(); go(P.hub(c.dataset.chip)); return; }
  if (c) { e.preventDefault(); location.hash = c.dataset.chip === 'all' ? 'all' : `cat=${c.dataset.chip}`; return; } // the plain app: the hash router draws it
  const h = e.target.closest('a[data-nav="home"]'); if (h && !P.on && (location.hash === '#home' || !location.hash) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); chip = 'all'; query = ''; $('#q') && ($('#q').value = ''); transition(() => renderHome({ page: 'feed' })); window.scrollTo({ top: 0, behavior: 'instant' }); return; } // same address: no hashchange, so redraw here
  const t = e.target.closest('[data-try]'); if (t) { query = t.dataset.try; $('#q').value = query; renderHome(); return; }
  if (e.target.closest('[data-restart]') && flow) { flow.job = flow.fromHome ? null : flow.job; flow.fromHome = false; flow.start(); }
  if (e.target.closest('[data-back]') && flow?.fromHome) { const items = flow.items; flow.job = null; flow.fromHome = false; flow.suggestions({ items, summary: summarize(items), jobs: suggest(items) }); }
});
// Any link to a tool takes the file you already gave us along (no choosing it again)
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-tool], a[href*="#tool="]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const id = a.dataset.tool || decodeURIComponent(a.getAttribute('href').split('#tool=')[1] || ''), job = JOBS.get(id);
  const from = [flow].find(f => f?.items?.length && document.body.contains(f.el) && !f.el.closest('[hidden]'));
  if (job && from && canAdapt(from.items, job)) pendingChain = { items: from.items };
}, true);
// Pointing at or tabbing to a tool starts loading its parts, so the press itself starts working at once
const warmFrom = e => { const b = e.target.closest?.('[data-job],[data-chain],[data-tool]'); if (!b) return; const id = b.dataset.job || b.dataset.chain || b.dataset.tool; if (WHERE[id]) ensureJob(id); warm.forJob(JOBS.get(id)); }; // (its tool file too)
document.addEventListener('pointerover', warmFrom, { passive: true });
document.addEventListener('focusin', warmFrom);
document.addEventListener('input', e => { if (e.target.id === 'q') { query = e.target.value.trim(); if (!$('#view-home').hidden) renderHome(); } });
document.addEventListener('submit', e => {
  if (!e.target.matches('[data-search-form]')) return;
  e.preventDefault(); query = $('#q').value.trim();
  if (P.on ? $('#view-home').hidden : location.hash.startsWith('#tool=')) go(P.named('all')); else renderHome();
});
// Drop anywhere: the whole page says "let go", and the file goes into the box on this page
const takesFiles = () => flow && !flow.el.closest('[hidden]') && (flow.el.id === 'home-flow' || flow.job?.input?.type === 'files');
let dragDepth = 0;
const dropCover = () => $('.dropcover') || (document.body.insertAdjacentHTML('beforeend', `<div class="dropcover" aria-hidden="true"><div class="dropcover__card">${mood('happy', 'dropcover__mood')}<p class="dropcover__big">Let go to open it</p><p class="dropcover__small">${icon('i-lock')}It stays on this computer</p></div></div>`), $('.dropcover'));
function dragDone() { dragDepth = 0; document.documentElement.classList.remove('is-dragging'); }
document.addEventListener('dragenter', e => { if (!e.dataTransfer?.types?.includes('Files') || !takesFiles()) return; dragDepth++; dropCover(); document.documentElement.classList.add('is-dragging'); });
document.addEventListener('dragleave', e => { if (!e.dataTransfer?.types?.includes('Files')) return; if (--dragDepth <= 0 || !e.relatedTarget) dragDone(); });
document.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files') && takesFiles()) e.preventDefault(); });
document.addEventListener('drop', e => {
  dragDone();
  if (!e.dataTransfer?.files?.length || e.defaultPrevented || !takesFiles()) return;
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  const go = () => { if (flow.el.id === 'home-flow') { flow.job = null; flow.fromHome = false; } flow.take(files); flow.el.scrollIntoView({ block: 'start', behavior: REDUCED() ? 'instant' : 'smooth' }); };
  if (leaveOK(go)) go();
});
window.addEventListener('blur', dragDone);
document.addEventListener('paste', e => {
  if (e.target.closest('input,textarea,[contenteditable]')) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); if (flow?.job?.input?.type === 'files' || !flow?.job) flow.take(files); return; }
  const text = e.clipboardData?.getData('text');
  if (text && !flow?.job && !$('#view-home').hidden) { e.preventDefault(); flow.takeText(text); }
});
// Skip link: a button, because a #main link would go through the hash router
document.querySelector('[data-skip]')?.addEventListener('click', () => {
  const f = flow?.el; const t = [...(f?.querySelectorAll('button, input, textarea, select, a[href]') || [])].find(e => !e.disabled && e.tabIndex >= 0) || $('#main');
  f?.scrollIntoView({ block: 'start', behavior: REDUCED() ? 'instant' : 'smooth' }); t.focus({ preventScroll: true });
});
// Page changes cross-fade (View Transitions) instead of blinking
window.addEventListener('hashchange', e => {
  if (P.on) { const to = P.fromHash(); if (to) go(to, true); return; } // built pages: popstate does the routing; an old #tool= link moves to its address
  // The browser's Back button skips the click check: ask here, and stay (put the old address back) if they want to save first
  if (!leaveOK(() => { location.href = e.newURL; })) { history.pushState(null, '', e.oldURL); return; }
  transition(() => { route(); window.scrollTo({ top: 0, behavior: 'instant' }); }); // a new page starts at the top
});
function transition(fn) {
  if (!document.startViewTransition || REDUCED() || document.hidden) return fn();
  document.documentElement.classList.add('is-switching');
  // The page must change even if the browser never paints the transition (hidden or busy tab): run it once, whichever comes first
  let ran = false; const run = () => { if (!ran) { ran = true; fn(); } };
  const vt = document.startViewTransition(run); vt.ready.catch(() => {}); // a skipped transition is fine, not an error
  setTimeout(() => { if (!ran) { vt.skipTransition?.(); run(); document.documentElement.classList.remove('is-switching'); } }, 250);
  vt.finished.catch(() => {}).finally(() => document.documentElement.classList.remove('is-switching'));
}
// Built pages: links to our own pages change the page here (exactly one history entry per page, none on load)
document.addEventListener('click', e => {
  if (!P.on || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]'); if (!a || a.target || a.hasAttribute('download')) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !P.parse(u.pathname)) return; // somewhere else: a normal page load
  if (u.pathname === location.pathname && u.hash) return; // a place on this page (/#recent): the browser moves there, popstate routes it
  e.preventDefault(); go(u.pathname + u.search + u.hash);
});
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; // we put the page back ourselves, after it is drawn
addEventListener('popstate', () => { if (P.on) navigated(); });
// Back or Forward with a result nobody has saved: ask first (Navigation API; the address only changes if they choose to leave)
if (P.on && window.navigation) navigation.addEventListener('navigate', e => {
  if (e.navigationType !== 'traverse' || !e.cancelable) return;
  if (!leaveOK(() => navigation.traverseTo(e.destination.key))) e.preventDefault();
});
// Old addresses (/app/#tool=…, /#cat=…) move to their clean address with no extra history entry
if (P.on) {
  const to = P.fromHash() || (P.page === 'legacy' ? '/' : null);
  if (to && to === location.pathname) history.replaceState(null, '', to + location.search);
  else if (to) { location.replace(to + location.search); await new Promise(() => {}); } // the new page takes over from here
}

// Only what this page needs first: a tool page its own tool file, other pages the list of tools (jobs/manifest.js). Every other file loads when the page is idle.
{ const r = P.on ? P.parse() : null, h = !P.on && decodeURIComponent(location.hash.slice(1)), id = r?.page === 'tool' ? r.id : h && h.startsWith('tool=') ? h.slice(5) : null;
  await (id ? ensureJob(id) : loadList());
  const rest = () => loadAll().then(() => { document.documentElement.dataset.tools = JOBS.size; });
  // Not straight away (that fetched ~900 KB within 100 ms of load): on the person's first touch, key or scroll, or after 10 s, then when the page is idle.
  // Anything that needs every tool before that (files dropped, a search's suggestions, a result's next steps) loads them itself.
  const idleRest = () => { for (const t of GO) removeEventListener(t, idleRest, true); clearTimeout(late); (window.requestIdleCallback ? f => requestIdleCallback(f, { timeout: 4000 }) : f => setTimeout(f, 1500))(rest); };
  const GO = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'], late = setTimeout(idleRest, 10000);
  for (const t of GO) addEventListener(t, idleRest, { capture: true, passive: true, once: true }); }
document.documentElement.dataset.tools = Object.keys(WHERE).length;
store.init({ JOBS, CATS, esc, icon, pick, RECENT, when, mood, P, href: j => P.tool(j.id), counts: jobCounts() }); // counts: every tool, loaded or not
route();
warm.idle();
