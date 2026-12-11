// Test & measure: is my keyboard, mouse, screen, game controller or microphone working, and how well?
// The number work runs in the CleverLang cores cores/devices.clvr (refresh rates, frame stats, key chatter,
// double clicks, mouse report rate) and cores/sound.clvr (loudness, pitch, notes, stick drift and roundness).
// Every tool here is live: run() returns the markup, and listeners on the page drive it while it is on screen.
// Nothing is recorded, saved or sent anywhere. The microphone is only opened after a button press, and it is
// stopped as soon as the tool leaves the page.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const devCore = () => lib.core('devices');
const sndCore = () => lib.core('sound');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const tool = d => register({ cat: 'check', live: true, input: { type: 'none' }, time: 'Instant', isNew: true, ...d });
const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const notice = (text, kind = 'ok') => `<div class="notice notice--${kind}">${icon(kind === 'bad' ? 'i-alert' : kind === 'ok' ? 'i-check' : 'i-info')}<span>${text}</span></div>`;
const rows = list => `<dl class="result-rows">${list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
const btn = (label, attr, kind = 'secondary', ic = '') => `<button type="button" class="btn btn--${kind} press" ${attr}>${ic ? icon(ic) : ''}${esc(label)}</button>`;
const now = () => performance.now();
// Times for the core: whole microseconds as a BigInt.
const micros = ms => BigInt(Math.max(0, Math.round(ms * 1000)));

// A live result is put on the page after run() returns: run fn(root) once its markup is there.
let mounts = 0;
function mount(fn) {
  const id = `ck${++mounts}`;
  let tries = 0;
  const look = () => {
    const el = document.querySelector(`[data-ck="${id}"]`);
    if (el) fn(el); else if (++tries < 400) setTimeout(look, 25);
  };
  setTimeout(look, 0);
  return id;
}
// Calls fn every `ms` until the tool has left the page, then calls done once.
function whileOn(root, ms, fn, done) {
  const t = setInterval(() => { if (!root.isConnected) { clearInterval(t); done?.(); } else fn(); }, ms);
  return () => clearInterval(t);
}

// ── Packing numbers for the cores ───────────────────────────
// presses: [U32 key][U64 µs], 12 bytes each
function packPresses(list) {
  const b = new Uint8Array(list.length * 12), v = new DataView(b.buffer);
  list.forEach((p, i) => { v.setUint32(i * 12, p.k, true); v.setBigUint64(i * 12 + 4, p.t, true); });
  return b;
}
function packU32(list) {
  const b = new Uint8Array(list.length * 4), v = new DataView(b.buffer);
  list.forEach((x, i) => v.setUint32(i * 4, Math.max(0, Math.min(0xFFFFFFFF, Math.round(x))), true));
  return b;
}
const readU32 = (b, n) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: n }, (_, i) => v.getUint32(i * 4, true)); };
const readU16 = (b, n) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: n }, (_, i) => v.getUint16(i * 2, true)); };
// Which presses came twice by themselves (flagged by the core), as indexes into the list.
async function flagged(list, thrMicros) {
  if (list.length < 2) return [];
  const f = (await devCore()).flagPresses(packPresses(list), thrMicros), out = [];
  for (let i = 0; i < f.length; i++) if (f[i]) out.push(i);
  return out;
}
// The gap before press i to the previous press of the same key, in ms.
function gapBefore(list, i) {
  for (let j = i - 1; j >= 0; j--) if (list[j].k === list[i].k) return Number(list[i].t - list[j].t) / 1000;
  return 0;
}

// ══ Keyboard ═════════════════════════════════════════════════
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const CHATTER_MS = 50; // the same key twice within 50 ms is the key bouncing, not a person
const US = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\' };
const K = (code, label, w = 1, h = 1) => [code, label, w, h];
const letters = s => [...s].map(c => K(`Key${c}`, c));
function kbdKeys(iso, pad) {
  const keys = [], add = (y, x0, list) => {
    let x = x0;
    for (const k of list) { if (typeof k === 'number') { x += k; continue; } const [code, label, w, h] = k; keys.push({ code, label, x, y, w, h }); x += w; }
  };
  const r = i => 1.25 + i, fs = n => Array.from({ length: 4 }, (_, i) => K(`F${n + i}`, `F${n + i}`));
  add(0, 0, [K('Escape', 'Esc'), 1, ...fs(1), 0.5, ...fs(5), 0.5, ...fs(9)]);
  add(r(0), 0, [K('Backquote', '`'), ...'1234567890'.split('').map(d => K(`Digit${d}`, d)), K('Minus', '-'), K('Equal', '='), K('Backspace', 'Back', 2)]);
  add(r(1), 0, [K('Tab', 'Tab', 1.5), ...letters('QWERTYUIOP'), K('BracketLeft', '['), K('BracketRight', ']'), ...(iso ? [] : [K('Backslash', '\\', 1.5)])]);
  add(r(2), 0, [K('CapsLock', 'Caps', 1.75), ...letters('ASDFGHJKL'), K('Semicolon', ';'), K('Quote', '\''), ...(iso ? [K('Backslash', '#')] : [K('Enter', 'Enter', 2.25)])]);
  add(r(3), 0, [...(iso ? [K('ShiftLeft', 'Shift', 1.25), K('IntlBackslash', '\\')] : [K('ShiftLeft', 'Shift', 2.25)]), ...letters('ZXCVBNM'), K('Comma', ','), K('Period', '.'), K('Slash', '/'), K('ShiftRight', 'Shift', 2.75)]);
  add(r(4), 0, MAC
    ? [K('ControlLeft', 'Ctrl', 1.25), K('AltLeft', 'Option', 1.25), K('MetaLeft', 'Cmd', 1.25), K('Space', 'Space', 6.25), K('MetaRight', 'Cmd', 1.25), K('AltRight', 'Option', 1.25), 1.25, K('ControlRight', 'Ctrl', 1.25)]
    : [K('ControlLeft', 'Ctrl', 1.25), K('MetaLeft', 'Win', 1.25), K('AltLeft', 'Alt', 1.25), K('Space', 'Space', 6.25), K('AltRight', 'Alt', 1.25), K('MetaRight', 'Win', 1.25), K('ContextMenu', 'Menu', 1.25), K('ControlRight', 'Ctrl', 1.25)]);
  if (iso) keys.push({ code: 'Enter', label: 'Enter', x: 13.5, y: r(1), w: 1.5, h: 2, iso: true });
  // Under the main keys, so the picture stays big enough to read: the editing keys on the left, the arrows on the right
  const y1 = r(5) + 0.25, y2 = y1 + 1;
  add(y1, 0, [K('Insert', 'Ins'), K('Home', 'Home'), K('PageUp', 'PgUp'), 0.5, K('PrintScreen', 'PrtSc'), K('ScrollLock', 'ScrLk'), K('Pause', 'Pause')]);
  add(y2, 0, [K('Delete', 'Del'), K('End', 'End'), K('PageDown', 'PgDn')]);
  add(y1, 13, [K('ArrowUp', '↑')]);
  add(y2, 12, [K('ArrowLeft', '←'), K('ArrowDown', '↓'), K('ArrowRight', '→')]);
  if (pad) {
    const px = 15.5;
    add(r(0), px, [K('NumLock', 'Num'), K('NumpadDivide', '/'), K('NumpadMultiply', '*'), K('NumpadSubtract', '-')]);
    add(r(1), px, [K('Numpad7', '7'), K('Numpad8', '8'), K('Numpad9', '9'), K('NumpadAdd', '+', 1, 2)]);
    add(r(2), px, [K('Numpad4', '4'), K('Numpad5', '5'), K('Numpad6', '6')]);
    add(r(3), px, [K('Numpad1', '1'), K('Numpad2', '2'), K('Numpad3', '3'), K('NumpadEnter', 'Enter', 1, 2)]);
    add(r(4), px, [K('Numpad0', '0', 2), K('NumpadDecimal', '.')]);
  }
  return { keys, w: pad ? 19.5 : 15, h: y2 + 1 };
}
const U = 48, GAP = 4;
function kbdSVG(st) {
  const { keys, w, h } = kbdKeys(st.iso, st.pad);
  const body = keys.map(k => {
    const x = k.x * U + GAP / 2, y = k.y * U + GAP / 2, kw = k.w * U - GAP, kh = k.h * U - GAP;
    const label = st.labels[k.code] || k.label, size = label.length > 4 ? 14 : label.length > 2 ? 16 : 21;
    const shape = k.iso
      ? `<path d="M${x} ${y}h${kw}v${kh}h${-(1.25 * U - GAP)}v${-(U)}h${-(0.25 * U)}z"/>`
      : `<rect x="${x}" y="${y}" width="${kw}" height="${kh}" rx="6"/>`;
    const tx = k.iso ? x + kw - (1.25 * U - GAP) / 2 : x + kw / 2, ty = k.iso ? y + U * 0.75 : y + kh / 2;
    return `<g data-code="${esc(k.code)}">${shape}<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="700">${esc(label)}</text></g>`;
  }).join('');
  return `<svg class="ui-figure wide" viewBox="0 0 ${w * U} ${h * U}" role="img" aria-label="A picture of a keyboard. Keys light up when you press them.">${body}</svg>`;
}
const PAINT = {
  idle: ['var(--soft)', 'var(--line-strong)', 'var(--ink)', 1.5],
  ok: ['var(--ok-soft)', 'var(--ok)', 'var(--ink)', 2.5],
  bad: ['var(--bad-soft)', 'var(--bad)', 'var(--bad)', 4],
  down: ['var(--sprout)', 'var(--sprout-deep)', '#141414', 3],
};
function paintKey(g, state) {
  const [fill, stroke, ink, sw] = PAINT[state], shape = g.firstElementChild, t = g.lastElementChild;
  shape.setAttribute('fill', fill); shape.setAttribute('stroke', stroke); shape.setAttribute('stroke-width', sw); t.setAttribute('fill', ink);
}
const KB = new WeakMap();
function kbdState(code, st) { return st.down.has(code) ? 'down' : st.bad.has(code) ? 'bad' : st.ok.has(code) ? 'ok' : 'idle'; }
function kbdPaint(root, st, only) {
  for (const g of root.querySelectorAll(only ? `[data-code="${CSS.escape(only)}"]` : '[data-code]')) paintKey(g, kbdState(g.dataset.code, st));
}
function kbdDraw(root, st) {
  root.querySelector('[data-kbd-pad]').innerHTML = kbdSVG(st);
  kbdPaint(root, st);
  kbdSummary(root, st);
}
const keyName = (st, code, key) => {
  const l = st.labels[code];
  if (l && l.length === 1) return `the ${l} key`;
  if (/^Key[A-Z]$|^Digit\d$/.test(code)) return `the ${code.slice(-1)} key`;
  const nice = { Space: 'Space bar', Enter: 'Enter', Backspace: 'Backspace', ShiftLeft: 'left Shift', ShiftRight: 'right Shift', ControlLeft: 'left Ctrl', ControlRight: 'right Ctrl', AltLeft: MAC ? 'left Option' : 'left Alt', AltRight: MAC ? 'right Option' : 'right Alt', MetaLeft: MAC ? 'left Cmd' : 'left Windows key', MetaRight: MAC ? 'right Cmd' : 'right Windows key', CapsLock: 'Caps Lock', Escape: 'Esc', ArrowUp: 'up arrow', ArrowDown: 'down arrow', ArrowLeft: 'left arrow', ArrowRight: 'right arrow' }[code];
  if (nice) return `the ${nice}${/key$|bar$/.test(nice) ? '' : ' key'}`;
  return `the ${key && key.length === 1 ? key.toUpperCase() : (code || key).replace(/^Numpad/, 'number pad ')} key`;
};
function kbdSummary(root, st) {
  const onPic = new Set([...root.querySelectorAll('[data-code]')].map(g => g.dataset.code));
  const extra = [...st.ok].filter(c => !onPic.has(c));
  root.querySelector('[data-kbd-rows]').innerHTML = rows([
    ['Keys that work', st.ok.size ? plural(st.ok.size, 'key') : 'None pressed yet'],
    ['Keys that typed twice by themselves', st.bad.size ? plural(st.bad.size, 'key') : 'None'],
  ]);
  root.querySelector('[data-kbd-extra]').innerHTML = extra.length
    ? `<p class="ui-label">Other keys that work</p><div class="chips">${extra.map(c => `<span class="chip" aria-pressed="true">${esc(st.names[c] || c)}</span>`).join('')}</div>` : '';
  root.querySelector('[data-kbd-bad]').innerHTML = st.bad.size
    ? notice(`${[...st.bad.entries()].map(([c, ms]) => `<strong>${esc(keyName(st, c, st.names[c]).replace(/^the/, 'The'))} typed twice by itself, ${ms < 1 ? 'less than 1' : Math.round(ms)} ms apart.</strong>`).join('')}A key that does this is usually dirty or worn. Blowing out crumbs or dust often helps.`, 'bad')
    : '';
}
async function kbdDown(root, st, e) {
  const code = e.code || `key:${e.key}`;
  st.names[code] = e.key === ' ' ? 'Space' : e.key?.length === 1 ? e.key.toUpperCase() : (e.key || code).replace(/([a-z])([A-Z])/g, '$1 $2');
  const fresh = !st.ok.has(code);
  st.down.add(code); st.ok.add(code);
  if (!st.labels[code] && e.key?.length === 1 && /^(Key|Digit|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)/.test(code) && e.key.trim()) st.labels[code] = e.key.toUpperCase();
  if (/^Numpad|^NumLock/.test(code) && !st.pad) { st.pad = true; kbdDraw(root, st); }
  if (code === 'IntlBackslash' && !st.iso) { st.iso = true; kbdDraw(root, st); }
  const last = root.querySelector('[data-kbd-last]');
  last.textContent = st.names[code] === 'Space' ? 'Space bar' : st.names[code];
  root.querySelector('[data-kbd-said]').textContent = fresh ? 'Works' : 'Works (pressed before)';
  if (!e.repeat) {
    if (!st.index.has(code)) st.index.set(code, st.index.size);
    st.presses.push({ k: st.index.get(code), t: micros(e.timeStamp || now()), code });
    if (st.presses.length > 4000) st.presses.splice(0, 1000);
    const f = await flagged(st.presses, CHATTER_MS * 1000);
    for (const i of f) { const c = st.presses[i].code, ms = gapBefore(st.presses, i); if (!st.bad.has(c) || ms < st.bad.get(c)) st.bad.set(c, ms); }
  }
  kbdPaint(root, st, code);
  if (st.bad.has(code)) kbdPaint(root, st, code);
  kbdSummary(root, st);
}
function kbdUp(root, st, e) {
  const code = e.code || `key:${e.key}`;
  st.down.delete(code);
  if (!st.ok.has(code)) { st.ok.add(code); st.names[code] = e.key || code; } // keys like Print Screen only say when they come up
  if (/^Meta/.test(code)) { const was = [...st.down]; st.down.clear(); was.forEach(c => kbdPaint(root, st, c)); } // a Mac hides the other keys going up while Cmd is held
  kbdPaint(root, st, code);
  kbdSummary(root, st);
}
const kbdRoot = () => { const r = document.querySelector('[data-ck-kbd]'); return r && KB.has(r) ? r : null; };
document.addEventListener('keydown', e => {
  const root = kbdRoot(); if (!root) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (e.target.closest?.('[data-kbd-pad]')) e.preventDefault(); // Tab, Space and the arrows are being tested, not used
  kbdDown(root, KB.get(root), e);
}, true);
document.addEventListener('keyup', e => {
  const root = kbdRoot(); if (!root) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (e.target.closest?.('[data-kbd-pad]')) e.preventDefault();
  kbdUp(root, KB.get(root), e);
}, true);
addEventListener('blur', () => { const root = kbdRoot(); if (!root) return; const st = KB.get(root); st.down.clear(); kbdPaint(root, st); });

tool({
  id: 'check-keyboard', name: 'Test every key on your keyboard', help: 'Press each key: it lights up if it works', glyph: 'KEY',
  words: 'keyboard tester keyboard test key test dead key broken key not working stuck key chatter double typing keys typing twice ghosting keyboard checker',
  verified: 'Tested on thousands of random typing patterns: the check for keys that type twice finds exactly what comparing every pair of presses finds, and keys pressed further apart are never flagged.',
  async run() {
    await devCore();
    const lang = (navigator.language || 'en-US').toLowerCase();
    const id = mount(async root => {
      const st = { iso: !/^en-(us|ca|ph|au|nz)|^(ja|ko|zh|th)/.test(lang), pad: false, labels: {}, names: {}, down: new Set(), ok: new Set(), bad: new Map(), presses: [], index: new Map() };
      try { // the person's own keyboard layout, when the browser shares it (letters on French, German… keyboards)
        const map = await navigator.keyboard?.getLayoutMap?.();
        map?.forEach((v, code) => { if (v && v.trim() && /^(Key|Digit|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)/.test(code)) st.labels[code] = v.toUpperCase(); });
      } catch {}
      KB.set(root, st);
      kbdDraw(root, st);
      const pad = root.querySelector('[data-kbd-pad]'), hint = root.querySelector('[data-kbd-hint]');
      const say = () => { hint.textContent = document.activeElement === pad ? 'Ready. Press each key one at a time.' : 'Click the keyboard picture first, so keys like Tab and Space are tested instead of moving the page.'; };
      pad.addEventListener('focus', say); pad.addEventListener('blur', say); pad.addEventListener('pointerdown', () => pad.focus());
      pad.focus({ preventScroll: true }); say();
      root.addEventListener('click', e => {
        if (e.target.closest('[data-kbd-reset]')) { Object.assign(st, { down: new Set(), ok: new Set(), bad: new Map(), presses: [], index: new Map(), names: {} }); root.querySelector('[data-kbd-last]').textContent = 'Press any key'; root.querySelector('[data-kbd-said]').textContent = ''; kbdDraw(root, st); pad.focus(); }
        if (e.target.closest('[data-kbd-shape]')) { st.iso = !st.iso; kbdDraw(root, st); pad.focus(); }
        if (e.target.closest('[data-kbd-numpad]')) { st.pad = !st.pad; kbdDraw(root, st); pad.focus(); }
      });
    });
    return {
      html: `<div class="ui-stack ui-stack--center wide" data-ck="${id}" data-ck-kbd>
        <p class="ui-display ui-display--sm" data-kbd-last aria-live="polite">Press any key</p>
        <p class="ui-ok" data-kbd-said></p>
        <div class="ui-panel wide" data-kbd-pad tabindex="0" aria-label="Keyboard test. Press keys here."></div>
        <p class="meta" data-kbd-hint></p>
        <p class="meta">Keys turn <strong>green</strong> once they work and <strong>red</strong> if they type twice by themselves. A key that never lights up may be broken, or your keyboard may not have it.</p>
        <div data-kbd-bad class="wide"></div>
        <div data-kbd-rows class="wide"></div>
        <div data-kbd-extra class="ui-stack ui-stack--tight"></div>
        <div class="ui-row">${btn('Start again', 'data-kbd-reset', 'secondary', 'i-again')}${btn('Change the Enter key shape', 'data-kbd-shape', 'tonal')}${btn('Show or hide the number pad', 'data-kbd-numpad', 'tonal')}</div>
      </div>`,
    };
  },
});

// ══ Mouse ════════════════════════════════════════════════════
const DOUBLE_MS = 80; // two clicks of one button within 80 ms: the switch bounced, a person can't click that fast
const BUTTONS = ['Left button', 'Wheel button (press the wheel down)', 'Right button', 'Back button (on the side)', 'Forward button (on the side)'];
const MS = new WeakMap();
function mouseSVG() {
  return `<svg class="ui-figure ui-figure--sm" viewBox="0 0 300 330" role="img" aria-label="A picture of a mouse. Its buttons light up when you press them.">
    <rect x="40" y="10" width="200" height="310" rx="100" fill="var(--soft)" stroke="var(--line-strong)" stroke-width="3"/>
    <path data-mb="0" d="M137 14 V140 H44 V110 A96 96 0 0 1 137 14 Z" fill="var(--soft)" stroke="var(--line-strong)" stroke-width="3"/>
    <path data-mb="2" d="M143 14 V140 H236 V110 A96 96 0 0 0 143 14 Z" fill="var(--soft)" stroke="var(--line-strong)" stroke-width="3"/>
    <rect data-mb="1" x="125" y="48" width="30" height="64" rx="15" fill="var(--bg)" stroke="var(--line-strong)" stroke-width="3"/>
    <rect data-mb="4" x="22" y="160" width="20" height="44" rx="6" fill="var(--soft)" stroke="var(--line-strong)" stroke-width="3"/>
    <rect data-mb="3" x="22" y="212" width="20" height="44" rx="6" fill="var(--soft)" stroke="var(--line-strong)" stroke-width="3"/>
    <path data-wheel="up" d="M275 70 l-18 26 h36 z" fill="var(--line)"/>
    <path data-wheel="down" d="M275 136 l-18 -26 h36 z" fill="var(--line)"/>
  </svg>`;
}
function mousePaint(root, st) {
  for (const el of root.querySelectorAll('[data-mb]')) {
    const b = +el.dataset.mb, down = st.down.has(b), bad = st.bad.has(b), ok = st.count[b] > 0;
    el.setAttribute('fill', down ? 'var(--sprout)' : bad ? 'var(--bad-soft)' : ok ? 'var(--ok-soft)' : b === 1 ? 'var(--bg)' : 'var(--soft)');
    el.setAttribute('stroke', down ? 'var(--sprout-deep)' : bad ? 'var(--bad)' : ok ? 'var(--ok)' : 'var(--line-strong)');
  }
}
function mouseRows(root, st) {
  const clicks = n => n ? plural(n, 'press', 'presses') : 'Not pressed yet';
  const rate = st.rate ? `About ${st.rate.toLocaleString('en-GB')} times a second (${st.rate.toLocaleString('en-GB')} Hz)` : 'Move the mouse around inside the box';
  root.querySelector('[data-ms-rows]').innerHTML = rows([
    ...BUTTONS.map((n, b) => [n, clicks(st.count[b])]),
    ['Scroll wheel', st.up || st.downs ? `Up ${st.up.toLocaleString('en-GB')}, down ${st.downs.toLocaleString('en-GB')}` : 'Not scrolled yet'],
    ['How often it reports where it is', rate],
  ]);
  root.querySelector('[data-ms-bad]').innerHTML = st.bad.size
    ? notice(`${[...st.bad.entries()].map(([b, v]) => `<strong>The ${esc(BUTTONS[b].split(' (')[0].toLowerCase())} clicked twice by itself ${v.n === 1 ? 'once' : `${v.n} times`} (${v.ms < 1 ? 'less than 1' : Math.round(v.ms)} ms apart).</strong>`).join('')}A worn button switch does this. It can open things you meant to select, or drop things you are dragging.`, 'bad')
    : st.count[0] >= 20 ? notice('No unwanted double clicks so far.') : '';
}
// The test box is [data-ck-mouse]; the tool's state hangs on the whole tool ([data-ck]).
const msRoot = t => { const r = t?.closest?.('[data-ck-mouse]')?.closest('[data-ck]'); return r && MS.has(r) ? r : null; };
document.addEventListener('mousedown', async e => {
  const root = msRoot(e.target); if (!root || e.target.closest('button')) return;
  if (e.button === 1 || e.button > 2) e.preventDefault(); // no auto-scroll on the wheel button
  const st = MS.get(root), b = e.button;
  if (b < 0 || b > 4) return;
  st.down.add(b); st.count[b] = (st.count[b] || 0) + 1;
  st.presses.push({ k: b, t: micros(e.timeStamp || now()) });
  if (st.presses.length > 4000) st.presses.splice(0, 1000);
  const f = await flagged(st.presses, DOUBLE_MS * 1000);
  st.bad.clear();
  for (const i of f) { const p = st.presses[i], ms = gapBefore(st.presses, i), v = st.bad.get(p.k) || { n: 0, ms: Infinity }; v.n++; v.ms = Math.min(v.ms, ms); st.bad.set(p.k, v); }
  mousePaint(root, st); mouseRows(root, st);
}, true);
addEventListener('mouseup', e => {
  for (const box of document.querySelectorAll('[data-ck-mouse]')) {
    const root = box.closest('[data-ck]'), st = MS.get(root); if (!st) continue;
    st.down.delete(e.button); mousePaint(root, st);
  }
  if (msRoot(e.target) && e.button > 2) e.preventDefault(); // the side buttons would go back a page
}, true);
document.addEventListener('auxclick', e => { if (msRoot(e.target)) e.preventDefault(); }, true);
document.addEventListener('contextmenu', e => { if (msRoot(e.target)) e.preventDefault(); }, true);
document.addEventListener('wheel', e => {
  const root = msRoot(e.target); if (!root || !e.deltaY) return;
  e.preventDefault();
  const st = MS.get(root), up = e.deltaY < 0, t = now();
  // a trackpad sends a stream of small steps: count a new scroll only after a short pause or a change of direction
  if (t - st.lastWheel > 120 || up !== st.lastUp) { if (up) st.up++; else st.downs++; }
  st.lastWheel = t; st.lastUp = up;
  const arrow = root.querySelector(`[data-wheel="${up ? 'up' : 'down'}"]`);
  arrow.setAttribute('fill', 'var(--sprout-deep)'); clearTimeout(arrow._t); arrow._t = setTimeout(() => arrow.setAttribute('fill', 'var(--line)'), 160);
  mouseRows(root, st);
}, { capture: true, passive: false });
document.addEventListener('pointermove', e => {
  const root = msRoot(e.target); if (!root) return;
  const st = MS.get(root), co = e.getCoalescedEvents?.(), list = co?.length ? co : [e];
  for (const p of list) {
    const t = p.timeStamp;
    if (st.lastMove && t > st.lastMove) st.gaps.push((t - st.lastMove) * 1000);
    st.lastMove = t;
  }
  if (st.gaps.length > 600) st.gaps.splice(0, st.gaps.length - 600);
  st.kind = e.pointerType;
  const n = now();
  if (n - st.lastRate > 300 && st.gaps.length >= 8) {
    st.lastRate = n;
    devCore().then(d => { const r = d.pollRate(packU32(st.gaps)); if (r) { st.rate = r; mouseRows(root, st); } });
  }
}, true);

tool({
  id: 'check-mouse', name: 'Test your mouse buttons and wheel', help: 'Click, scroll and move: see that every part works', glyph: 'CLIK',
  words: 'mouse tester mouse test click test double click test mouse double clicking by itself left click right click middle click side buttons scroll wheel test polling rate report rate hz mouse checker',
  verified: 'Tested on thousands of random click patterns: the double-click check finds exactly what comparing every pair of clicks finds, and the report rate is never made up from pauses (gaps of 40 ms or more are left out).',
  async run() {
    await devCore();
    const id = mount(root => {
      MS.set(root, { down: new Set(), count: [0, 0, 0, 0, 0], bad: new Map(), presses: [], up: 0, downs: 0, lastWheel: 0, lastUp: null, gaps: [], lastMove: 0, lastRate: 0, rate: 0 });
      mouseRows(root, MS.get(root));
      root.addEventListener('click', e => {
        if (!e.target.closest('[data-ms-reset]')) return;
        MS.set(root, { down: new Set(), count: [0, 0, 0, 0, 0], bad: new Map(), presses: [], up: 0, downs: 0, lastWheel: 0, lastUp: null, gaps: [], lastMove: 0, lastRate: 0, rate: 0 });
        mousePaint(root, MS.get(root)); mouseRows(root, MS.get(root));
      });
    });
    return {
      html: `<div class="ui-stack ui-stack--center wide" data-ck="${id}">
        <div class="ui-panel ui-stack ui-stack--center wide" data-ck-mouse>
          <p class="ui-big">Click, right-click and scroll in this box</p>
          ${mouseSVG()}
          <p class="meta">Try every button, including the wheel (press it down) and any buttons on the side. Then move the mouse around in here.</p>
        </div>
        <div data-ms-bad class="wide"></div>
        <div data-ms-rows class="wide"></div>
        <p class="meta">Most office mice report 125 times a second. Gaming mice report 500 to 1,000 times or more.</p>
        <div class="ui-row">${btn('Start again', 'data-ms-reset', 'secondary', 'i-again')}</div>
      </div>`,
    };
  },
});

// ══ Screen refresh rate ══════════════════════════════════════
const MEASURE_MS = 3000, RF = new WeakMap(); // RF: which measurement is the latest, so an older one never writes
async function refreshMeasure(root) {
  const run = (RF.get(root) || 0) + 1; RF.set(root, run);
  const D = await devCore(), out = root.querySelector('[data-rf-out]'), big = root.querySelector('[data-rf-big]'), sub = root.querySelector('[data-rf-sub]');
  const dot = root.querySelector('[data-rf-dot]'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const again = root.querySelector('[data-rf-again]');
  again.disabled = true; out.innerHTML = ''; big.textContent = 'Measuring…'; sub.textContent = 'Keep this page in front for 3 seconds.';
  const gaps = [];
  let last = 0, frames = 0, start = 0, over = false;
  const result = await new Promise(finish => {
    const done = v => { if (!over) { over = true; finish(v); } };
    const step = t => {
      if (over) return;
      if (!root.isConnected || RF.get(root) !== run) return done(null);
      if (document.hidden) { gaps.length = 0; last = 0; frames = 0; start = 0; }
      frames++;
      if (frames > 10) { // let the page settle first
        if (last) gaps.push((t - last) * 1000);
        if (!start) start = t;
      }
      last = t;
      if (!still && dot) dot.setAttribute('cx', String(20 + ((t / 4) % 560)));
      if (start && t - start >= MEASURE_MS) return done(gaps);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(() => done(root.isConnected ? gaps : null), MEASURE_MS + 5000); // frames stopped coming (a hidden window)
  });
  if (!result || RF.get(root) !== run) return;
  again.disabled = false;
  if (result.length < 20) { big.textContent = 'Couldn’t measure'; sub.textContent = 'Keep this page in front, then measure again.'; return; }
  const [count, med, mean, jitter, late, missed] = readU32(D.frameStats(packU32(result)), 8);
  const c = D.rateOf(med), snap = D.snapRate(c), hz = (c / 100).toLocaleString('en-GB', { maximumFractionDigits: 1 });
  big.textContent = `${snap || hz} Hz`;
  sub.textContent = `Your screen shows ${snap || hz} new pictures every second.`;
  const steady = jitter / med, secs = Math.round((result.reduce((a, b) => a + b, 0)) / 1e6);
  const smooth = steady < 0.03 ? 'Very smooth' : steady < 0.1 ? 'Smooth' : 'Uneven: something is keeping the computer busy';
  let note = '';
  if (snap === 30 || (snap && snap <= 50)) note = notice('That is low. Your computer may be saving battery: plug it in, turn off battery saver, and measure again.', 'info');
  else if (missed > count * 0.05) note = notice('More frames were skipped than usual. Close other programs or browser tabs, then measure again.', 'info');
  out.innerHTML = rows([
    ['Measured', `${hz} times a second`],
    ['Skipped frames', missed ? `${missed.toLocaleString('en-GB')} in ${secs} seconds` : 'None'],
    ['Smoothness', smooth],
    ['Time between pictures', `${(med / 1000).toLocaleString('en-GB', { maximumFractionDigits: 2 })} ms`],
  ]) + note + `<p class="meta">If you have more than one screen, this measures the one this window is on. Moving it to another screen? Measure again there.</p>`;
}

tool({
  id: 'check-refresh', name: 'Find your screen’s refresh rate', help: 'How many times a second your screen redraws (Hz)', glyph: 'Hz',
  words: 'refresh rate test monitor hz test 60hz 120hz 144hz 165hz 240hz fps test screen frame rate frame skipping test display hertz checker',
  verified: 'Proven for every possible reading: the rate shown is always a standard screen rate, it is the closest one to what was measured, and it is within 4% of it. Anything further off is shown exactly as measured.',
  async run() {
    await devCore();
    const id = mount(root => {
      refreshMeasure(root);
      root.addEventListener('click', e => { if (e.target.closest('[data-rf-again]')) refreshMeasure(root); });
    });
    return {
      html: `<div class="ui-stack ui-stack--center wide" data-ck="${id}">
        <p class="ui-display" data-rf-big aria-live="polite">Measuring…</p>
        <p class="meta" data-rf-sub></p>
        <svg class="ui-figure" viewBox="0 0 600 40" role="img" aria-label="A dot gliding across while it measures"><rect x="0" y="12" width="600" height="16" rx="8" fill="var(--soft)"/><circle data-rf-dot cx="20" cy="20" r="14" fill="var(--sprout)" stroke="var(--sprout-deep)" stroke-width="3"/></svg>
        <div data-rf-out class="ui-stack wide"></div>
        <div class="ui-row">${btn('Measure again', 'data-rf-again', 'secondary', 'i-again')}</div>
      </div>`,
    };
  },
});

// ══ Game controller ══════════════════════════════════════════
const STICK_R = 52;
const LEFT = [165, 160], RIGHT = [345, 262];
const s16 = v => Math.max(-32768, Math.min(32767, Math.round((Number(v) || 0) * 32767)));
function faceLabels(id) {
  if (/054c|DualSense|DualShock|PlayStation|PS[345]/i.test(id)) return ['✕', '○', '□', '△'];
  if (/057e|Nintendo|Switch|Joy-Con|Pro Controller/i.test(id)) return ['B', 'A', 'Y', 'X'];
  return ['A', 'B', 'X', 'Y'];
}
function padSVG(gpId) {
  const [a, b, x, y] = faceLabels(gpId);
  const circ = (n, cx, cy, r, label) => `<g data-gb="${n}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--bg)" stroke="var(--line-strong)" stroke-width="3"/><text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="${r > 14 ? 18 : 12}" font-weight="700" fill="var(--ink)">${esc(label)}</text></g>`;
  const box = (n, bx, by, w, h, label) => `<g data-gb="${n}"><rect x="${bx}" y="${by}" width="${w}" height="${h}" rx="8" fill="var(--bg)" stroke="var(--line-strong)" stroke-width="3"/><text x="${bx + w / 2}" y="${by + h / 2}" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="700" fill="var(--ink)">${esc(label)}</text></g>`;
  const trig = (n, bx, label) => `<g data-gt="${n}"><rect x="${bx}" y="6" width="90" height="28" rx="8" fill="var(--bg)" stroke="var(--line-strong)" stroke-width="3"/><rect data-fill x="${bx + 3}" y="9" width="0" height="22" rx="6" fill="var(--sprout)"/><text x="${bx + 45}" y="20" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="700" fill="var(--ink)">${label}</text></g>`;
  const stick = (n, [cx, cy], press) => `<g data-stick="${n}"><circle data-gb="${press}" cx="${cx}" cy="${cy}" r="${STICK_R + 8}" fill="var(--bg)" stroke="var(--line-strong)" stroke-width="3"/>
    <path d="M${cx - STICK_R} ${cy}H${cx + STICK_R}M${cx} ${cy - STICK_R}V${cy + STICK_R}" stroke="var(--line)" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="${STICK_R}" fill="none" stroke="var(--line)" stroke-width="2" stroke-dasharray="4 4"/>
    <polygon data-edge points="" fill="none" stroke="var(--ok)" stroke-width="2.5"/>
    <circle data-dot cx="${cx}" cy="${cy}" r="13" fill="var(--sprout)" stroke="var(--sprout-deep)" stroke-width="3"/></g>`;
  return `<svg class="ui-figure" viewBox="0 0 560 340" role="img" aria-label="A picture of a game controller. Buttons light up and the sticks move with yours.">
    <rect x="30" y="50" width="500" height="284" rx="120" fill="var(--soft)" stroke="var(--line-strong)" stroke-width="3"/>
    ${trig(6, 70, 'LT')}${trig(7, 400, 'RT')}
    ${box(4, 70, 38, 90, 24, 'LB')}${box(5, 400, 38, 90, 24, 'RB')}
    ${stick('L', LEFT, 10)}${stick('R', RIGHT, 11)}
    ${box(12, 180, 230, 30, 30, '↑')}${box(13, 180, 290, 30, 30, '↓')}${box(14, 150, 260, 30, 30, '←')}${box(15, 210, 260, 30, 30, '→')}
    ${circ(3, 420, 108, 20, y)}${circ(2, 385, 143, 20, x)}${circ(1, 455, 143, 20, b)}${circ(0, 420, 178, 20, a)}
    ${box(8, 232, 120, 34, 22, '◂')}${box(9, 294, 120, 34, 22, '▸')}${circ(16, 280, 175, 14, '⌂')}
  </svg>`;
}
const GP = new WeakMap();
function stickEdge(root, n, far) {
  const [cx, cy] = n === 'L' ? LEFT : RIGHT, el = root.querySelector(`[data-stick="${n}"] [data-edge]`);
  if (!el) return;
  const pts = far.map((r, s) => { const a = (s + 0.5) * Math.PI / 16, k = Math.min(r / 32767, 1.4) * STICK_R; return `${(cx + k * Math.cos(a)).toFixed(1)},${(cy + k * Math.sin(a)).toFixed(1)}`; });
  el.setAttribute('points', far.some(Boolean) ? pts.join(' ') : '');
}
const pct = (v, dp = 1) => `${(v / 327.67).toLocaleString('en-GB', { maximumFractionDigits: dp })}%`;
function ring() { return { buf: new Int16Array(12000), n: 0, i: 0 }; }
function ringPush(r, x, y) { r.buf[r.i * 2] = x; r.buf[r.i * 2 + 1] = y; r.i = (r.i + 1) % 6000; r.n = Math.min(r.n + 1, 6000); }
const ringBytes = r => new Uint8Array(r.buf.buffer, 0, r.n * 4);
async function roundness(root, st) {
  const S = await sndCore(), say = [];
  for (const n of ['L', 'R']) {
    const r = st.edge[n];
    const c = S.circle(ringBytes(r)), v = readU16(c, 34), far = v.slice(0, 32), hit = v[32], err = v[33];
    stickEdge(root, n, far);
    const name = n === 'L' ? 'Left stick' : 'Right stick';
    if (hit < 28) say.push([`${name} roundness`, r.n ? `Keep rolling it round the edge: ${hit} of 32 directions so far` : 'Roll it slowly round its edge a few times']);
    else {
      const reached = far.filter(f => f > 16384), reach = reached.reduce((a, b) => a + b, 0) / reached.length / 32767;
      const why = err <= 50 ? 'round' : err <= 100 ? 'nearly round' : reach < 0.9 ? `it only reaches about ${Math.round(reach * 100)}% of the way out` : reach > 1.1 ? 'it reaches past the circle in some directions (a square-ish edge)' : 'not round, it reaches further in some directions than others';
      say.push([`${name} roundness`, `${(err / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 })}% off a perfect circle: ${why}`]);
    }
  }
  root.querySelector('[data-gp-round]').innerHTML = rows(say);
}
async function driftCheck(root, st) {
  const S = await sndCore(), out = root.querySelector('[data-gp-drift]'), go = root.querySelector('[data-gp-driftgo]');
  go.disabled = true;
  out.innerHTML = notice('<strong>Let go of both sticks.</strong>Checking where they rest, for 3 seconds…', 'info');
  st.rest = { L: [], R: [] };
  await new Promise(ok => setTimeout(ok, 3000));
  go.disabled = false;
  const rest = st.rest; st.rest = null;
  if (!root.isConnected) return;
  if (!rest.L.length) { out.innerHTML = notice('No controller answered. Press a button on it, then try again.', 'bad'); return; }
  const lines = [], bad = [];
  for (const n of ['L', 'R']) {
    const xy = new Int16Array(rest[n].flat()), d = readU16(S.drift(new Uint8Array(xy.buffer)), 5);
    const off = d[2], noise = d[3], name = n === 'L' ? 'Left stick' : 'Right stick';
    const word = off <= 655 ? 'No drift' : off <= 1966 ? 'A little drift. Most games ignore this much' : 'Drift: games may move by themselves';
    if (off > 1966) bad.push(name.toLowerCase());
    lines.push([name, `${word} (rests ${pct(off)} from the centre, wobbles ${pct(noise)})`]);
  }
  out.innerHTML = rows(lines) + (bad.length ? notice(`The ${bad.join(' and the ')} ${bad.length > 1 ? 'do' : 'does'} not come back to the centre. Cleaning round the stick, or a repair, often fixes this. Some games let you set a larger “dead zone” to ignore it.`, 'bad') : notice('Both sticks come back to the centre.'));
}
function gpLoop(root) {
  const st = GP.get(root), status = root.querySelector('[data-gp-status]'), pic = root.querySelector('[data-gp-pic]'), extra = root.querySelector('[data-gp-extra]');
  let lastRound = 0;
  const step = () => {
    if (!root.isConnected) return;
    requestAnimationFrame(step);
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    if (!pads.length) {
      if (st.id !== null) { st.id = null; pic.innerHTML = ''; extra.innerHTML = ''; root.querySelector('[data-gp-tools]').hidden = true; }
      status.textContent = 'Connect your controller, then press any button on it.';
      return;
    }
    const gp = pads.find(p => p.index === st.pick) || pads[0];
    const key = `${gp.index}:${gp.id}:${gp.mapping}`;
    if (st.id !== key) {
      st.id = key; st.pick = gp.index; st.edge = { L: ring(), R: ring() };
      const name = gp.id.replace(/\s*\(.*?(Vendor|STANDARD).*?\)\s*/i, ' ').replace(/\s+/g, ' ').trim() || 'Game controller';
      status.textContent = `${name}${pads.length > 1 ? ` (one of ${pads.length})` : ''}`;
      root.querySelector('[data-gp-tools]').hidden = gp.mapping !== 'standard';
      pic.innerHTML = gp.mapping === 'standard' ? padSVG(gp.id) : '';
      root.querySelector('[data-gp-round]').innerHTML = '';
      root.querySelector('[data-gp-drift]').innerHTML = '';
      root.querySelector('[data-gp-rumble]').hidden = !gp.vibrationActuator;
      extra.innerHTML = `${pads.length > 1 ? `<div class="chips">${pads.map(p => `<button type="button" class="chip" data-gp-pick="${p.index}" aria-pressed="${p.index === gp.index}">Controller ${p.index + 1}</button>`).join('')}</div>` : ''}
        ${gp.mapping === 'standard' ? '' : `<p class="meta">This controller doesn’t use the usual button layout, so its buttons and sticks are shown by number.</p>`}
        ${gp.mapping === 'standard' ? '' : `<div class="chips" data-gp-btns>${gp.buttons.map((_, i) => `<span class="chip" data-gpb="${i}" aria-pressed="false">Button ${i + 1}</span>`).join('')}</div>
        <div class="ui-stack ui-stack--tight wide">${gp.axes.map((_, i) => `<div class="meter"><span class="ui-label">Stick or slider ${i + 1}</span><div class="meter__bar"><div class="meter__fill" data-gpa="${i}"></div></div></div>`).join('')}</div>`}`;
    }
    gp.buttons.forEach((b, i) => {
      const on = b.pressed || b.value > 0.5;
      const chip = extra.querySelector(`[data-gpb="${i}"]`); if (chip && chip.getAttribute('aria-pressed') !== String(on)) chip.setAttribute('aria-pressed', String(on));
      const g = pic.querySelector(`[data-gb="${i}"]`);
      if (g) {
        const shape = g.tagName === 'circle' ? g : g.firstElementChild, txt = g.querySelector('text');
        shape.setAttribute('fill', on ? 'var(--sprout)' : 'var(--bg)');
        txt?.setAttribute('fill', on ? '#141414' : 'var(--ink)');
      }
      const t = pic.querySelector(`[data-gt="${i}"] [data-fill]`); if (t) t.setAttribute('width', String(Math.round(84 * Math.max(0, Math.min(1, b.value)))));
    });
    gp.axes.forEach((v, i) => { const f = extra.querySelector(`[data-gpa="${i}"]`); if (f) f.style.setProperty('--value', `${Math.round((v + 1) * 50)}%`); });
    if (gp.mapping !== 'standard') return;
    for (const [n, ax, [cx, cy]] of [['L', 0, LEFT], ['R', 2, RIGHT]]) {
      const x = gp.axes[ax] || 0, y = gp.axes[ax + 1] || 0, dot = pic.querySelector(`[data-stick="${n}"] [data-dot]`);
      dot?.setAttribute('cx', (cx + Math.max(-1.3, Math.min(1.3, x)) * STICK_R).toFixed(1));
      dot?.setAttribute('cy', (cy + Math.max(-1.3, Math.min(1.3, y)) * STICK_R).toFixed(1));
      const sx = s16(x), sy = s16(y);
      if (st.rest) st.rest[n].push([sx, sy]);
      if (Math.hypot(x, y) > 0.5) ringPush(st.edge[n], sx, sy);
    }
    const t = now();
    if (t - lastRound > 300 && (st.edge.L.n || st.edge.R.n || !root.querySelector('[data-gp-round]').childElementCount)) { lastRound = t; roundness(root, st); }
  };
  requestAnimationFrame(step);
}

tool({
  id: 'check-gamepad', name: 'Test a game controller', help: 'Buttons, sticks and stick drift, live', glyph: 'PAD',
  words: 'gamepad tester controller test joystick test stick drift test xbox controller playstation ps5 ps4 dualsense dualshock switch pro controller deadzone circularity test vibration rumble',
  verified: 'Proven: every direction a stick points falls in exactly one of 32 slices, and a perfectly round stick scores under 0.2% off. Tested: the opposite direction is always exactly half a turn round.',
  async run() {
    await sndCore();
    if (!navigator.getGamepads) throw new Error('This browser can’t see game controllers. Try the newest Chrome, Edge, Firefox or Safari.');
    const id = mount(root => {
      GP.set(root, { id: undefined, pick: 0, edge: { L: ring(), R: ring() }, rest: null });
      gpLoop(root);
      root.addEventListener('click', e => {
        const st = GP.get(root);
        const pick = e.target.closest('[data-gp-pick]'); if (pick) { st.pick = +pick.dataset.gpPick; st.id = undefined; }
        if (e.target.closest('[data-gp-driftgo]')) driftCheck(root, st);
        if (e.target.closest('[data-gp-reset]')) { st.edge = { L: ring(), R: ring() }; roundness(root, st); }
        if (e.target.closest('[data-gp-rumble]')) {
          const gp = [...navigator.getGamepads()].filter(Boolean).find(p => p.index === st.pick);
          gp?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 600, strongMagnitude: 1, weakMagnitude: 1 }).catch(() => {});
        }
      });
    });
    return {
      html: `<div class="ui-stack ui-stack--center wide" data-ck="${id}">
        <p class="ui-big" data-gp-status aria-live="polite">Connect your controller, then press any button on it.</p>
        <div data-gp-pic class="wide ui-stack ui-stack--center"></div>
        <div data-gp-extra class="ui-stack ui-stack--center wide"></div>
        <div data-gp-tools class="ui-stack ui-stack--center wide" hidden>
          <p class="meta">Buttons light up as you press them. To check the sticks are round, roll each one slowly round its edge: the green line shows how far it reaches.</p>
          <div data-gp-round class="wide"></div>
          <div data-gp-drift class="ui-stack wide"></div>
          <div class="ui-row">${btn('Check for stick drift', 'data-gp-driftgo', 'primary')}${btn('Clear the roundness test', 'data-gp-reset', 'secondary', 'i-again')}${btn('Make it vibrate', 'data-gp-rumble hidden', 'tonal')}</div>
        </div>
        <p class="meta">Wired or Bluetooth controllers both work. Nothing you do here is saved or sent.</p>
      </div>`,
    };
  },
});

// ══ Microphone tools ═════════════════════════════════════════
function micError(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'We weren’t allowed to use the microphone. Click the sign at the left of the address bar, choose Allow, then press the button again.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'We couldn’t find a microphone. Check one is plugged in or turned on, then try again.';
  if (e?.name === 'NotReadableError') return 'The microphone is being used by another app. Close that app, then try again.';
  return `We couldn’t start the microphone. ${esc(e?.message || '')}`.trim();
}
// Opens the microphone and an analyser holding the last `seconds` of sound. lowpass: Hz, to keep high hiss out of pitch work.
async function openMic(seconds, lowpass = 0) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t use a microphone. Try the newest Chrome, Edge, Firefox or Safari.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
  await ctx.resume().catch(() => {});
  let node = ctx.createMediaStreamSource(stream);
  for (let i = 0; lowpass && i < 2; i++) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; f.Q.value = 0.707; node.connect(f); node = f; }
  const an = ctx.createAnalyser();
  an.fftSize = Math.min(32768, 2 ** Math.ceil(Math.log2(ctx.sampleRate * seconds)));
  an.smoothingTimeConstant = 0;
  node.connect(an);
  let stopped = false;
  const stop = () => { if (stopped) return; stopped = true; stream.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); };
  return { ctx, an, rate: ctx.sampleRate, buf: new Float32Array(an.fftSize), stop, stream };
}
// Float samples → 16-bit PCM bytes, averaging every `f` samples (a simple step down to a lower rate).
function toPcm(buf, f = 1) {
  const n = Math.floor(buf.length / f), out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; for (let j = 0; j < f; j++) s += buf[i * f + j];
    out[i] = Math.max(-32768, Math.min(32767, Math.round((s / f) * 32767)));
  }
  return new Uint8Array(out.buffer);
}
// Start / stop wiring shared by the tuner and the sound meter. tick(mic) runs 10 times a second while listening.
function micTool(root, { seconds, lowpass, tick, started, stopped }) {
  let mic = null, cancel = null;
  const startBtn = root.querySelector('[data-mic-start]'), stopBtn = root.querySelector('[data-mic-stop]'), msg = root.querySelector('[data-mic-msg]');
  const end = why => {
    cancel?.(); cancel = null; mic?.stop(); mic = null;
    startBtn.hidden = false; stopBtn.hidden = true;
    removeEventListener('pagehide', onHide);
    stopped?.(why);
  };
  const onHide = () => end('left');
  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true; msg.innerHTML = '';
    try { mic = await openMic(seconds, lowpass); }
    catch (e) { msg.innerHTML = notice(e instanceof DOMException ? micError(e) : esc(e.message), 'bad'); startBtn.disabled = false; return; }
    startBtn.disabled = false;
    if (!root.isConnected) { mic.stop(); mic = null; return; }
    startBtn.hidden = true; stopBtn.hidden = false; stopBtn.focus({ preventScroll: true });
    addEventListener('pagehide', onHide);
    mic.stream.getTracks().forEach(t => t.addEventListener('ended', () => { if (mic) { end('ended'); msg.innerHTML = notice('The microphone stopped. Press the button to start again.', 'info'); } }));
    started?.(mic);
    cancel = whileOn(root, 100, () => { if (mic) tick(mic); }, () => end('left'));
  });
  stopBtn.addEventListener('click', () => end('stop'));
}
const micButtons = what => `<div data-mic-msg class="wide"></div>
  <div class="ui-row">${btn(what, 'data-mic-start', 'primary', 'i-go').replace('btn--primary', 'btn--primary btn--lg')}${btn('Stop listening', 'data-mic-stop hidden', 'secondary', 'i-x')}</div>`;
const PRIVATE = 'It listens through your microphone. The sound stays on this computer: nothing is recorded, saved or sent. The microphone turns off when you press Stop or leave this page.';

// ── Tuner ──
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const SAY = { 'C♯': 'C sharp', 'E♭': 'E flat', 'F♯': 'F sharp', 'A♭': 'A flat', 'B♭': 'B flat' };
const noteName = m => NAMES[((m % 12) + 12) % 12];
const STRINGS = [[40, 'Low E'], [45, 'A'], [50, 'D'], [55, 'G'], [59, 'B'], [64, 'High E']];
const midiHz = m => 440 * 2 ** ((m - 69) / 12);
function needleSVG() {
  const cx = 200, cy = 200, R = 160, pt = (c, r) => { const a = (c / 50) * 60 * Math.PI / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; };
  const ticks = [];
  for (let c = -50; c <= 50; c += 10) { const [x1, y1] = pt(c, R), [x2, y2] = pt(c, c % 50 === 0 ? R - 26 : R - 16); ticks.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--line-strong)" stroke-width="${c === 0 ? 5 : 3}" stroke-linecap="round"/>`); }
  const [ax, ay] = pt(-5, R + 10), [bx, by] = pt(5, R + 10), [ix, iy] = pt(5, R - 30), [jx, jy] = pt(-5, R - 30);
  return `<svg class="ui-figure ui-figure--sm" viewBox="0 0 400 240" role="img" aria-label="A needle: left is too low, right is too high, straight up is in tune">
    <path d="M${ax.toFixed(1)} ${ay.toFixed(1)} A${R + 10} ${R + 10} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)} L${ix.toFixed(1)} ${iy.toFixed(1)} A${R - 30} ${R - 30} 0 0 0 ${jx.toFixed(1)} ${jy.toFixed(1)} Z" fill="var(--ok-soft)" stroke="var(--ok)" stroke-width="2"/>
    ${ticks.join('')}
    <text x="40" y="232" font-size="20" font-weight="700" fill="var(--ink)">Too low</text>
    <text x="360" y="232" font-size="20" font-weight="700" fill="var(--ink)" text-anchor="end">Too high</text>
    <g data-needle transform="rotate(0 ${cx} ${cy})" opacity="0.25"><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - R + 6}" stroke="var(--ink)" stroke-width="6" stroke-linecap="round"/></g>
    <circle cx="${cx}" cy="${cy}" r="12" fill="var(--ink)"/>
  </svg>`;
}
async function tunerTick(root, mic, st) {
  const S = await sndCore();
  mic.an.getFloatTimeDomainData(mic.buf);
  // A first guess at about 12,000 samples a second. Then the core's YIN search is run again at the rate where one
  // period of that note is at most 80 samples long (48,000 down to 4,000 a second): its fit between samples is
  // most exact there (within about 2.5 cents, for pure tones and for rich ones like a guitar).
  const f1 = Math.max(1, Math.round(mic.rate / 12000)), pcm = toPcm(mic.buf, f1);
  const loud = S.rmsDown(pcm) < 5000; // louder than -50 dB below full scale
  let p = loud ? S.pitch(pcm, Math.round(mic.rate / f1)) : 0;
  if (p) {
    const hz = p / 100, k = Math.max(1, Math.min(Math.floor(mic.rate / 4000), Math.ceil(mic.rate / (80 * hz)))), R = mic.rate / k;
    const n = Math.min(4096, Math.max(256, 2 * Math.ceil(2.5 * R / hz) + 2), Math.floor(mic.buf.length / k));
    const p2 = S.pitch(toPcm(mic.buf.subarray(mic.buf.length - n * k), k), Math.round(R));
    if (p2 && Math.abs(Math.log2(p2 / p)) < 0.05) p = p2;
  }
  const t = now();
  if (p) {
    st.hist.push(p); if (st.hist.length > 3) st.hist.shift();
    const sorted = [...st.hist].sort((a, b) => a - b), mid = sorted[Math.floor(sorted.length / 2)];
    if (Math.abs(Math.log2(sorted[sorted.length - 1] / sorted[0])) * 1200 > 60) { st.hist = [p]; } // a new note: follow it at once
    const use = Math.abs(Math.log2(sorted[sorted.length - 1] / sorted[0])) * 1200 > 60 ? p : mid;
    const n = S.note(use);
    if (n) { st.last = t; tunerShow(root, n >> 8, (n & 255) - 50, use / 100); }
  } else {
    st.hist = [];
    if (t - st.last > 1500) tunerShow(root, null);
  }
}
function tunerShow(root, midi, cents, hz) {
  const big = root.querySelector('[data-tn-note]'), sub = root.querySelector('[data-tn-sub]'), word = root.querySelector('[data-tn-word]'), needle = root.querySelector('[data-needle]');
  for (const c of root.querySelectorAll('[data-tn-string]')) c.setAttribute('aria-pressed', String(midi != null && +c.dataset.tnString === midi));
  if (midi == null) {
    big.textContent = '–'; sub.textContent = 'Play or sing one note, near the microphone.'; word.textContent = ''; word.className = 'ui-big';
    needle.setAttribute('opacity', '0.25'); needle.setAttribute('transform', 'rotate(0 200 200)');
    return;
  }
  const name = noteName(midi), oct = Math.floor(midi / 12) - 1, ok = Math.abs(cents) <= 5;
  big.textContent = name;
  sub.textContent = `${name}${oct} · ${hz.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Hz · ${cents === 0 ? 'exactly on the note' : `${Math.abs(cents)} cent${Math.abs(cents) === 1 ? '' : 's'} ${cents < 0 ? 'low' : 'high'}`}`;
  word.textContent = ok ? 'In tune' : cents < 0 ? 'Too low: tighten the string a little, or sing higher' : 'Too high: loosen the string a little, or sing lower';
  word.className = ok ? 'ui-big ui-ok' : 'ui-big';
  big.setAttribute('aria-label', `${SAY[name] || name}, ${word.textContent}`);
  needle.setAttribute('opacity', '1');
  needle.setAttribute('transform', `rotate(${(Math.max(-50, Math.min(50, cents)) / 50 * 60).toFixed(1)} 200 200)`);
}
// A reference note to tune to by ear: a soft tone for 2 seconds.
let refCtx = null;
function playNote(midi) {
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  refCtx ??= new AC(); refCtx.resume?.();
  const t = refCtx.currentTime, o = refCtx.createOscillator(), g = refCtx.createGain();
  o.type = 'triangle'; o.frequency.value = midiHz(midi);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
  o.connect(g).connect(refCtx.destination); o.start(t); o.stop(t + 2.05);
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-tn-play]'); if (b) playNote(+b.dataset.tnPlay); });

tool({
  id: 'check-tuner', name: 'Tune an instrument', help: 'Play a note: see its name and if it’s too high or too low', glyph: 'TUNE',
  words: 'tuner guitar tuner online chromatic tuner ukulele tuner violin tuner bass tuner pitch detector note finder what note am i singing sing in tune vocal pitch microphone frequency hz cents',
  verified: 'Proven: A at 440 Hz is named A4 exactly, and the cents shown always say how far you are from the nearest note, never more than 50 either way.',
  async run() {
    await sndCore();
    const id = mount(root => {
      const st = { hist: [], last: 0 };
      micTool(root, {
        seconds: 0.18, lowpass: 4500,
        started: () => { root.querySelector('[data-tn-live]').hidden = false; tunerShow(root, null); },
        stopped: () => { root.querySelector('[data-tn-live]').hidden = true; },
        tick: mic => tunerTick(root, mic, st),
      });
    });
    return {
      html: `<div class="ui-stack ui-stack--center wide" data-ck="${id}">
        <div data-tn-live class="ui-stack ui-stack--center wide" hidden>
          <p class="ui-display" data-tn-note aria-live="polite">–</p>
          <p class="meta" data-tn-sub></p>
          ${needleSVG()}
          <p class="ui-big" data-tn-word></p>
        </div>
        <p class="meta">${PRIVATE}</p>
        ${micButtons('Start listening')}
        <div class="ui-stack ui-stack--center ui-stack--tight">
          <p class="ui-label">Guitar strings: tap one to hear its note</p>
          <div class="chips">${STRINGS.map(([m, l]) => `<button type="button" class="chip" data-tn-string="${m}" data-tn-play="${m}" aria-pressed="false">${l} (${noteName(m)}${Math.floor(m / 12) - 1})</button>`).join('')}</div>
        </div>
      </div>`,
    };
  },
});

// ── Sound level ──
const levelWords = db => db >= -12 ? 'Very loud: near the most your microphone can take' : db >= -30 ? 'Loud' : db >= -50 ? 'Medium' : db >= -70 ? 'Quiet' : 'Very quiet';
async function levelTick(root, mic, st) {
  const S = await sndCore();
  mic.an.getFloatTimeDomainData(mic.buf);
  const pcm = toPcm(mic.buf), rms = -S.rmsDown(pcm) / 100, peak = -S.peakDown(pcm) / 100;
  const p = 10 ** (rms / 10);
  st.sum += p; st.n++;
  st.shown = st.shown == null ? p : st.shown * 0.6 + p * 0.4; // a little smoothing so the number can be read
  st.max = Math.max(st.max, rms);
  if (peak > -0.5) st.clipped = now(); // the loudest sample hit the top: the microphone is overloaded
  const db = Math.max(-120, 10 * Math.log10(st.shown || 1e-12)), avg = 10 * Math.log10(st.sum / st.n || 1e-12);
  const f = v => `${v <= -119.5 ? 'Below −120' : Math.round(v).toLocaleString('en-GB').replace('-', '−')} dB`;
  root.querySelector('[data-lv-big]').textContent = f(db);
  root.querySelector('[data-lv-word]').textContent = levelWords(db);
  root.querySelector('[data-lv-fill]').style.setProperty('--value', `${Math.max(0, Math.min(100, (db + 80) / 80 * 100)).toFixed(0)}%`);
  root.querySelector('[data-lv-rows]').innerHTML = rows([['Loudest moment', f(st.max)], ['Average since you started', f(avg)], ['Listening for', `${Math.round(st.n / 10)} seconds`]]) +
    (now() - (st.clipped || -1e9) < 3000 ? notice('That was louder than your microphone can take, so the real sound may be louder still. Move further away to compare.', 'info') : '');
}

tool({
  id: 'check-sound-level', name: 'See how loud it is around you', help: 'A sound level meter that also tests your microphone', glyph: 'dB',
  words: 'sound level meter decibel meter db meter noise meter noise level loudness meter microphone test mic test mic level check is my microphone working',
  verified: 'Tested on thousands of random sounds: the average level of a sound is never measured above its loudest peak, silence always reads as the quietest possible, and full volume reads as 0 dB.',
  async run() {
    await sndCore();
    const id = mount(root => {
      let st;
      micTool(root, {
        seconds: 0.1,
        started: () => { st = { sum: 0, n: 0, shown: null, max: -120, clipped: 0 }; root.querySelector('[data-lv-live]').hidden = false; },
        stopped: () => {},
        tick: mic => levelTick(root, mic, st),
      });
    });
    return {
      html: `<div class="ui-stack ui-stack--center wide" data-ck="${id}">
        <div data-lv-live class="ui-stack ui-stack--center wide" hidden>
          <p class="ui-display" data-lv-big aria-live="off">…</p>
          <p class="ui-big" data-lv-word></p>
          <div class="meter"><div class="meter__bar"><div class="meter__fill" data-lv-fill></div></div></div>
          <div data-lv-rows class="wide"></div>
        </div>
        <p class="meta">${PRIVATE}</p>
        ${micButtons('Start listening')}
        ${notice('<strong>How to read it</strong>0 dB is the loudest your microphone can pick up. The further below 0, the quieter. Every 10 dB sounds about twice as loud or half as loud. Microphones differ, so this can’t give the exact loudness a proper sound meter would. Use it to compare: one room with another, or before and after.', 'info')}
      </div>`,
    };
  },
});
