// Test & measure: typing speed and reaction time.
// Scoring runs in the CleverLang core cores/skill.clvr → app/cores/skill.mjs: mistakes by edit distance against the
// (possibly unfinished) passage, words per minute ×100, accuracy in hundredths of a percent, slowest keys, and
// reaction statistics. Packings are described at the top of the core.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const core = () => lib.core('skill');
const tool = d => register({ cat: 'check', live: true, input: { type: 'none' }, ...d });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (x, dp = 0) => Number(x).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const u32s = b => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), o = []; for (let i = 0; i + 4 <= b.byteLength; i += 4) o.push(v.getUint32(i, true)); return o; };
// Run fn(el) once el is on the page (live results are put in place just after run() returns)
// (checked every few ms for up to 5 s: frames don't run in a hidden tab, and an older copy may still be on the page)
function whenShown(sel, fn) {
  let n = 0;
  const tick = () => { const el = [...document.querySelectorAll(sel)].find(e => !e.$shown); if (el) { el.$shown = true; fn(el); } else if (n++ < 300) setTimeout(tick, 16); };
  setTimeout(tick, 0);
}

// ══ Typing speed ══════════════════════════════════════════════
const PASSAGES = [
  'The garden was quiet in the early morning. A robin sang from the top of the old apple tree, and the grass was still wet with dew. I made a cup of tea and sat on the bench to watch the sun come up over the hedge.',
  'Every Sunday we walk down to the harbour and buy fresh bread from the little bakery on the corner. The boats rock gently on the water, the gulls call overhead, and the smell of the sea follows us all the way home.',
  'My grandmother kept her recipes in a blue tin on the kitchen shelf. Each card was written in her neat hand, with notes in the margins about what to change. Her apple pie still tastes just the way I remember it.',
  'The train left the city a little after ten. Fields of yellow and green rolled past the window, and now and then a church spire rose above the trees. By lunchtime we could see the hills, and the air felt cooler.',
  'A good book and a warm blanket are all you need on a rainy afternoon. Put the kettle on, find a comfortable chair by the window, and let the story take you somewhere new while the rain taps on the glass.',
  'The village fair opens at ten on Saturday. There will be a cake stall, a raffle, games for the children and a brass band on the green. Bring a friend, wear good shoes, and do not forget to try the homemade jam.',
];
// The core compares ASCII: curly quotes become plain ones, dashes a hyphen, any other non-ASCII 127 (never a passage character).
const plain = s => s.replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[–—]/g, '-').replace(/ /g, ' ');
const asciiBytes = s => Uint8Array.from(plain(s), ch => { const c = ch.codePointAt(0); return c < 127 ? c : 127; });
function pair(a, b) {
  const A = asciiBytes(a), B = asciiBytes(b), p = new Uint8Array(4 + A.length + B.length);
  new DataView(p.buffer).setUint32(0, A.length, true); p.set(A, 4); p.set(B, 4 + A.length);
  return p;
}
const keyName = k => k === 39 ? 'apostrophe (\')' : k === 44 ? 'comma (,)' : k === 46 ? 'full stop (.)' : String.fromCharCode(k);

function typingView(root, pick) {
  const passage = PASSAGES[pick];
  const st = { passage, pick, prev: '', t0: 0, last: 0, keys: 0, fixed: 0, rec: [], done: false };
  root.$st = st;
  root.innerHTML = `<p class="ui-label">Type this. The clock starts at your first key.</p>
    <p class="ui-panel ui-panel--soft ui-diff wide" data-passage aria-label="The passage to type">${esc(passage)}</p>
    <textarea class="result-text" data-typing rows="4" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Type the passage here" placeholder="Start typing here"></textarea>
    <p class="ui-big" data-live aria-live="off">Ready when you are</p>
    <div class="ui-row"><button type="button" class="btn btn--secondary press" data-finish hidden>Stop and see my score</button><button type="button" class="btn btn--tonal press" data-other>A different passage</button></div>
    <div class="ui-stack wide" data-result aria-live="polite"></div>`;
  paint(root);
  root.querySelector('[data-finish]').addEventListener('click', () => finish(root));
  root.querySelector('[data-other]').addEventListener('click', () => typingView(root, (st.pick + 1 + lib.randomInt(PASSAGES.length - 1)) % PASSAGES.length));
}
// Lines the typed text up with the passage for the colours: the fewest changes that turn it into the start of the passage
// (the same measure the core scores with), traced back so a missed letter or space marks just that one place.
// → { at: passage index for each typed character (-1: an extra one), mark: 'ok' | 'bad' for each passage character, cursor, end }
function align(p, t) {
  const n = t.length, m = Math.min(p.length, n + 64), W = m + 1, D = new Uint16Array((n + 1) * W);
  for (let j = 0; j <= m; j++) D[j] = j;
  for (let i = 1; i <= n; i++) {
    D[i * W] = i;
    for (let j = 1; j <= m; j++) D[i * W + j] = Math.min(D[(i - 1) * W + j - 1] + (t[i - 1] === p[j - 1] ? 0 : 1), D[(i - 1) * W + j] + 1, D[i * W + j - 1] + 1);
  }
  let j = 0; for (let k = 1; k <= m; k++) if (D[n * W + k] < D[n * W + j] || (D[n * W + k] === D[n * W + j] && Math.abs(k - n) < Math.abs(j - n))) j = k;
  const cursor = j, at = new Array(n).fill(-1), mark = [];
  for (let i = n; i > 0 || j > 0;) {
    const here = D[i * W + j];
    if (i > 0 && j > 0 && here === D[(i - 1) * W + j - 1] + (t[i - 1] === p[j - 1] ? 0 : 1)) { at[i - 1] = j - 1; if (mark[j - 1] !== 'bad') mark[j - 1] = t[i - 1] === p[j - 1] ? 'ok' : 'bad'; i--; j--; }
    else if (j > 0 && here === D[i * W + j - 1] + 1) { mark[j - 1] = 'bad'; j--; } // left out
    else { if (j > 0) mark[j - 1] = 'bad'; i--; } // typed in addition
  }
  return { at, mark, cursor, end: cursor === p.length && n > 0 };
}
function paint(root) {
  const st = root.$st, p = st.passage, { mark, cursor } = align(p, st.prev);
  let h = '';
  for (let i = 0; i < p.length; i++) {
    const c = esc(p[i]);
    h += mark[i] === 'ok' ? `<ins>${c}</ins>` : mark[i] === 'bad' ? `<del>${p[i] === ' ' ? '&nbsp;' : c}</del>` : i === cursor ? `<mark>${c}</mark>` : c;
  }
  root.querySelector('[data-passage]').innerHTML = h;
}
function onType(root, el, ev) {
  const st = root.$st; if (st.done) return;
  const now = ev.timeStamp || performance.now(), v = plain(el.value).replace(/\n/g, ' '), was = st.prev;
  if (!st.t0 && v.length) { st.t0 = now; st.last = now; root.querySelector('[data-finish]').hidden = false; }
  // What changed: characters added at the end are key presses; characters taken away that were wrong are mistakes put right
  let k = 0; while (k < was.length && k < v.length && was[k] === v[k]) k++;
  const before = align(st.passage, was), now2 = align(st.passage, v);
  for (let i = k; i < was.length; i++) { const j = before.at[i]; if (j < 0 || was[i] !== st.passage[j]) st.fixed++; }
  const added = v.length - k;
  st.keys += added;
  // One new key that is right: how long it took, for "slowest keys"
  if (added === 1) { const j = now2.at[k], c = v.charCodeAt(k); if (j >= 0 && v[k] === st.passage[j] && c > 32 && c < 127) st.rec.push([c, Math.round(now - st.last)]); }
  if (added > 0) st.last = now;
  st.prev = v;
  paint(root);
  const secs = (now - st.t0) / 1000, live = root.querySelector('[data-live]');
  if (secs > 2) live.textContent = `${fmt(v.length / 5 / (secs / 60))} words a minute`;
  if (now2.end) finish(root, now);
}
async function finish(root, at) {
  const st = root.$st; if (st.done || !st.t0) return;
  const area = root.querySelector('[data-typing]'), typed = plain(area.value).replace(/\n/g, ' ');
  const ms = Math.max(1, Math.round((at ?? st.last) - st.t0));
  if (at == null && (typed.length < 25 || ms < 4000)) { // stopped after a word or two: the speed would mean nothing yet
    root.querySelector('[data-result]').innerHTML = '<p>Keep going a little longer for a fair score: a sentence or two is enough.</p>';
    area.focus(); return;
  }
  st.done = true;
  area.readOnly = true;
  root.querySelector('[data-result]').innerHTML = '';
  const api = await core();
  const [errs, n, , gross, net, acc, fixed] = u32s(api.typingScore(pair(st.passage, typed), st.keys, st.fixed, ms));
  const rec = new Uint8Array(st.rec.length * 5), dv = new DataView(rec.buffer);
  st.rec.forEach(([c, t], i) => { rec[i * 5] = c; dv.setUint32(i * 5 + 1, Math.min(t, 60000), true); });
  const slow = u32s(api.slowKeys(rec, 2, 3)), slowest = [];
  for (let i = 0; i + 2 < slow.length; i += 3) slowest.push(`${keyName(slow[i])} (${fmt(slow[i + 2] / 1000, 2)} s)`);
  const wpm = net / 100;
  const say = wpm >= 70 ? 'Very fast: like a professional typist.' : wpm >= 50 ? 'Fast: well above average.' : wpm >= 35 ? 'About average for someone who types often.' : wpm >= 20 ? 'A steady pace. Practice a few minutes a day and it will grow.' : 'A gentle start. Accuracy first: speed comes with practice.';
  const rows = [['Accuracy', `${fmt(acc / 100, acc % 100 ? 1 : 0)}%`], ['Mistakes left in', fmt(errs)], ['Mistakes you put right', fmt(fixed)],
    ['Time', `${fmt(ms / 1000, 1)} seconds`], ['Characters typed', `${fmt(n)} of ${fmt(st.passage.length)}`], ['Speed before mistakes', `${fmt(gross / 100)} words a minute`]];
  if (slowest.length) rows.push(['Slowest keys', slowest.join(', ')]);
  root.querySelector('[data-live]').hidden = true;
  root.querySelector('[data-finish]').hidden = true; root.querySelector('[data-other]').hidden = true;
  root.querySelector('[data-result]').innerHTML = `<p class="ui-display">${fmt(wpm)} <span class="ui-label">words a minute</span></p><p>${esc(say)} Each mistake left in takes off a word.</p>
    <dl class="result-rows">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <div class="ui-row"><button type="button" class="btn btn--primary btn--lg press" data-again>Try again</button></div>`;
  root.querySelector('[data-again]').addEventListener('click', () => typingView(root, (st.pick + 1) % PASSAGES.length));
  root.querySelector('[data-again]').focus({ preventScroll: true });
}
// The text box sits inside the tool's live form: its typing is handled here and kept from the form (it would redraw the tool).
document.addEventListener('input', e => {
  const el = e.target.closest?.('[data-typing]'); if (!el) return;
  e.stopPropagation();
  const root = el.closest('[data-type-test]'); if (root?.$st) onType(root, el, e);
}, true);
document.addEventListener('change', e => { if (e.target.closest?.('[data-typing]')) e.stopPropagation(); }, true);
document.addEventListener('paste', e => { if (e.target.closest?.('[data-typing]')) e.preventDefault(); }, true);
document.addEventListener('beforeinput', e => { if (e.target.closest?.('[data-typing]') && /LineBreak|Paragraph/.test(e.inputType)) e.preventDefault(); }, true);

tool({
  id: 'skill-typing', name: 'Test your typing speed', help: 'Type a short passage and see your words a minute', glyph: 'wpm', isNew: true,
  words: 'typing test typing speed test wpm words per minute keyboard accuracy touch typing practice',
  verified: 'Proven for every number: accuracy stays between 0 and 100%. Tested on many random results: typing more in the same time never lowers your speed, and mistakes never raise it.',
  about: 'Speed counts 5 letters or spaces as one word. Mistakes are counted the fair way: a missed letter is one mistake, not one for every letter after it. Nothing you type leaves this page.',
  async run() {
    whenShown('[data-type-test]', root => typingView(root, lib.randomInt(PASSAGES.length)));
    return { html: '<div class="ui-stack wide" data-type-test></div>' };
  },
});

// ══ Reaction time ═════════════════════════════════════════════
const TRIES = 5;
const COL = { wait: '--bg-sample:#B42318;--fg-sample:#FFFFFF', go: '--bg-sample:#1E6B3C;--fg-sample:#FFFFFF' };
const rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
function reactView(root) {
  root.$r = { state: 'ready', times: [], early: 0, timer: 0, at: 0 };
  root.innerHTML = `<button type="button" class="ui-sample ui-sample--tall ui-sample--center wide" data-react-box aria-live="assertive"></button>
    <p class="meta" data-react-note>Click, tap, or press the space bar. ${TRIES} tries.</p>
    <div class="ui-stack wide" data-react-result aria-live="polite"></div>`;
  show(root, 'ready', 'Click or tap here to start', 'When the box turns green, press as fast as you can.');
}
function show(root, state, big, small = '') {
  const b = root.querySelector('[data-react-box]'), r = root.$r;
  r.state = state;
  if (COL[state]) b.setAttribute('style', COL[state]); else b.removeAttribute('style'); // only the colour custom properties
  b.innerHTML = `<span class="ui-display ui-display--sm">${esc(big)}</span>${small ? `<span>${esc(small)}</span>` : ''}`;
}
function arm(root) {
  const r = root.$r;
  show(root, 'wait', 'Wait for green…', 'Get ready.');
  const delay = 1500 + rnd(3000); // 1.5 to 4.5 seconds, not guessable
  r.timer = setTimeout(() => {
    if (!root.isConnected || r.state !== 'wait') return;
    show(root, 'go', 'Now!');
    requestAnimationFrame(() => { r.at = performance.now(); }); // the moment the green is drawn
  }, delay);
}
function press(root, t) {
  const r = root.$r;
  if (r.state === 'ready' || r.state === 'shown' || r.state === 'early') return arm(root);
  if (r.state === 'wait') {
    clearTimeout(r.timer); r.early++;
    return show(root, 'early', 'A little early', 'That one doesn’t count. Wait for green. Click or tap to try again.');
  }
  if (r.state === 'go') {
    if (!r.at) r.at = performance.now() - 8; // pressed within the same frame the green was drawn
    const ms = Math.max(1, Math.round(t - r.at));
    r.at = 0; r.times.push(ms);
    root.querySelector('[data-react-note]').textContent = `Try ${r.times.length} of ${TRIES}: ${r.times.map(x => `${x} ms`).join(', ')}`;
    if (r.times.length < TRIES) return show(root, 'shown', `${ms} ms`, 'Click or tap for the next try.');
    r.state = 'end';
    return results(root);
  }
}
async function results(root) {
  const r = root.$r, api = await core();
  const v = new Uint8Array(r.times.length * 4), dv = new DataView(v.buffer); r.times.forEach((t, i) => dv.setUint32(i * 4, t, true));
  const [, mean, median, best, worst, trimmed] = u32s(api.reactStats(v));
  show(root, 'end', `${median} ms`, 'Your typical time');
  const say = median < 200 ? 'Very quick.' : median < 300 ? 'Quick: about the same as most adults.' : median < 400 ? 'Good: a little slower than the young, which is normal as we get older.' : 'On the slow side today. Tiredness, the screen and the mouse all add time, so try again later.';
  root.querySelector('[data-react-result]').innerHTML = `<p>${esc(say)} Most people are between 200 and 300 ms (a quarter of a second).</p>
    <dl class="result-rows">${[['Typical (the middle one)', `${median} ms`], ['Average', `${mean} ms`], ['Average without the best and worst', `${trimmed} ms`], ['Best', `${best} ms`], ['Slowest', `${worst} ms`],
      ...(r.early ? [['Pressed too early', `${r.early} (not counted)`]] : [])].map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>
    <div class="ui-row"><button type="button" class="btn btn--primary btn--lg press" data-react-again>Try again</button></div>`;
  root.querySelector('[data-react-again]').addEventListener('click', () => reactView(root));
}
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('[data-react-box]'); if (!b || e.button > 0) return;
  e.preventDefault(); press(b.closest('[data-react]'), e.timeStamp || performance.now());
}, true);
document.addEventListener('keydown', e => {
  if (e.key !== ' ' && e.key !== 'Enter') return;
  const root = document.querySelector('[data-react]'); if (!root?.$r || root.$r.state === 'end') return;
  if (e.target.closest?.('input,textarea,select,[contenteditable]') || (e.target.closest?.('button,a') && !e.target.closest('[data-react-box]'))) return;
  e.preventDefault(); if (e.repeat) return;
  press(root, e.timeStamp || performance.now());
}, true);
// A press on the box by keyboard (Enter/space on the focused button) arrives as a click with no pointer: the keydown above handles it
document.addEventListener('click', e => { if (e.target.closest?.('[data-react-box]')) e.preventDefault(); }, true);

tool({
  id: 'skill-reaction', name: 'Test your reaction time', help: 'Press when the box turns green, five times', glyph: 'ms', isNew: true,
  words: 'reaction time test reflex test reaction speed human benchmark click speed milliseconds',
  verified: 'Tested on many random sets of times: the typical time and every average always lie between your best and slowest, whatever order the tries came in.',
  about: 'The wait before green is random each time, so it can’t be guessed. Your screen and mouse add a little time of their own, so compare results on the same device.',
  async run() {
    whenShown('[data-react]', reactView);
    return { html: '<div class="ui-stack ui-stack--center wide" data-react></div>' };
  },
});
