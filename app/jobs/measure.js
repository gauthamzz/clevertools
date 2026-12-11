// Test & measure: ring sizes, screen sizes and a true-size ruler on the screen.
// The number work (ring size systems, screen width/height/ppi, pixels per mm from a bank card or a diagonal)
// runs in the CleverLang core cores/measure.clvr → app/cores/measure.mjs, in fixed-point units (µm, quarter sizes,
// half letters, hundredths of an inch), with proven laws.
import { register } from '../registry.js';
import * as lib from '../lib.js';

const core = () => lib.core('measure');
const tool = d => register({ cat: 'check', live: true, input: { type: 'none' }, ...d });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (x, dp = 1) => Number(x).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const mm = um => fmt(Number(um) / 1000, 1); // µm → "17.3"

// Typed numbers: "17,3" or "17.3"; fractions "7 1/2", "7½".
const FRAC = { '¼': 0.25, '½': 0.5, '¾': 0.75 };
function parseSize(s) {
  const t = String(s ?? '').trim().replace(',', '.');
  const m = t.match(/^(\d+(?:\.\d+)?)?\s*(?:([¼½¾])|(\d)\s*\/\s*(\d))?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return NaN;
  return Number(m[1] || 0) + (m[2] ? FRAC[m[2]] : m[3] ? Number(m[3]) / Number(m[4]) : 0);
}

// Anything inside [data-own] is driven by this file: keep its typing away from the tool's live form (it would redraw the tool).
document.addEventListener('input', e => { if (e.target.closest?.('[data-own]')) e.stopPropagation(); }, true);
document.addEventListener('change', e => { if (e.target.closest?.('[data-own]')) e.stopPropagation(); }, true);
// Run fn(el) once el is on the page (live results are put in place just after run() returns)
// (checked every few ms for up to 5 s: frames don't run in a hidden tab, and an older copy may still be on the page)
function whenShown(sel, fn) {
  let n = 0;
  const tick = () => { const el = [...document.querySelectorAll(sel)].find(e => !e.$shown); if (el) { el.$shown = true; fn(el); } else if (n++ < 300) setTimeout(tick, 16); };
  setTimeout(tick, 0);
}

// ── Screen calibration (shared by the ruler and the ring circle) ──
// Saved as the core's CSS pixels per mm × 10,000, with the pixel ratio and screen it was measured on.
// Zooming the page changes the pixel ratio; the physical pixels per mm stay the same, so the saved value is scaled by it.
const CAL_KEY = 'clevertools.screen-mm';
function loadCal() {
  try {
    const c = JSON.parse(localStorage.getItem(CAL_KEY) || 'null');
    if (!c || !(c.p > 0)) return null;
    const ppm = c.p / 10000 * (c.dpr || 1) / (devicePixelRatio || 1);
    const same = c.sw === screen.width * (devicePixelRatio || 1) / (c.dpr || 1) || (c.sw === screen.width && c.sh === screen.height);
    return { ...c, ppm, same };
  } catch { return null; }
}
function saveCal(p, how) {
  try { localStorage.setItem(CAL_KEY, JSON.stringify({ p, how, dpr: devicePixelRatio || 1, sw: screen.width, sh: screen.height, at: new Date().toISOString().slice(0, 10) })); } catch {}
}
const CARD_W = 85.6, CARD_H = 53.98, CARD_R = 3.18; // ISO/IEC 7810 ID-1, mm

// ══ Ring size ═════════════════════════════════════════════════
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ukName = h => LETTERS[h >> 1] + (h & 1 ? '½' : '');
const usName = q => `${q >= 4 || q === 0 ? Math.floor(q / 4) : ''}${['', '¼', '½', '¾'][q % 4]}`;
function parseUk(s) {
  const m = String(s ?? '').trim().toUpperCase().match(/^([A-Z])\s*(½|1\/2|\.5|\+|HALF|AND A HALF)?$/);
  return m ? LETTERS.indexOf(m[1]) * 2 + (m[2] ? 1 : 0) : -1;
}
const RING_FROM = [
  { value: 'diam', label: 'Across the inside of a ring (mm)', help: 'Measure a ring that fits, edge to edge' },
  { value: 'circ', label: 'Around the finger (mm)', help: 'From a strip of paper or a tape' },
  { value: 'us', label: 'A US or Canada size', help: 'Like 7 or 7½' },
  { value: 'uk', label: 'A UK or Australia size', help: 'A letter, like N or N½' },
  { value: 'eu', label: 'A European size', help: 'Like 54' },
  { value: 'jp', label: 'A Japanese size', help: 'Like 14' },
];
const RING_EXAMPLE = { diam: '17.3', circ: '54.4', us: '7', uk: 'N½', eu: '54', jp: '14' };

tool({
  id: 'measure-ring', name: 'Find your ring size', help: 'From a ring you have, or a size in another country', glyph: 'ring', isNew: true,
  words: 'ring size chart converter finger size us uk eu iso japan ring sizer mm diameter circumference jewellery jewelry',
  verified: 'Tested with CleverLang on many random sizes: a US, UK or Japanese size turns into millimetres and back to the same size, and a bigger finger never gets a smaller size in any system.',
  about: 'Best way: take a ring that fits the same finger and measure straight across the inside, edge to edge, in millimetres. Or wrap a strip of paper round the finger, mark where it meets, and measure the strip. Measure at the end of the day, when fingers are a little bigger, and make sure the ring will still go over the knuckle.',
  options: [
    { id: 'from', label: 'What do you know?', type: 'select', default: 'diam', choices: RING_FROM.map(({ value, label }) => ({ value, label })) },
    { id: 'v', label: 'The measurement or size', type: 'text', default: '17.3', help: 'For example 17.3 mm across, 54.4 mm around, US 7, UK N½, EU 54, Japan 14' },
  ],
  async run({ options: o }) {
    const api = await core(), from = o.from || 'diam', raw = String(o.v ?? '').trim();
    if (!raw) throw new Error(`Type ${from === 'uk' ? 'a letter, like N or N½' : `a number, like ${RING_EXAMPLE[from]}`}.`);
    let d, c; // µm across and around the inside
    if (from === 'uk' || parseUk(raw) >= 0) { // a letter is a UK size, whatever is chosen
      const h = parseUk(raw);
      if (h < 0) throw new Error('Type a UK size as a letter from A to Z, like N, or N½ for a half size.');
      c = api.ringCircFromUk(h); d = api.ringDiamFromCirc(c);
    } else {
      const x = parseSize(raw);
      if (!Number.isFinite(x)) throw new Error(`“${raw}” isn’t a size we can read. Type a number, like ${RING_EXAMPLE[from]}.`);
      if (from === 'diam') { if (x < 10 || x > 35) throw new Error(x > 35 && x <= 120 ? 'That looks like the distance around. Choose “Around the finger” above, or measure across the inside of a ring.' : 'Rings are about 12 to 25 mm across the inside. Check the number is in millimetres (1 cm is 10 mm).'); d = Math.round(x * 1000); c = api.ringCircFromDiam(d); }
      else if (from === 'circ') { if (x < 35 || x > 110) throw new Error(x >= 10 && x < 35 ? 'That looks like the distance across. Choose “Across the inside of a ring” above.' : 'A finger is about 40 to 80 mm around. Check the number is in millimetres (1 cm is 10 mm).'); c = Math.round(x * 1000); d = api.ringDiamFromCirc(c); }
      else if (from === 'us') { if (x < 0 || x > 20) throw new Error('US sizes go from 0 to 20. Type one like 7 or 7½.'); d = api.ringDiamFromUs(Math.round(x * 4)); c = api.ringCircFromDiam(d); }
      else if (from === 'eu') { if (x < 38 || x > 80) throw new Error('European sizes go from about 40 to 76. Type one like 54.'); c = Math.round(x) * 1000; d = api.ringDiamFromCirc(c); }
      else { if (x < 1 || x > 40 || x !== Math.round(x)) throw new Error('Japanese sizes are whole numbers from 1 to about 30. Type one like 14.'); d = api.ringDiamFromJp(x); c = api.ringCircFromDiam(d); }
    }
    const q = api.ringUsFromDiam(d), h = api.ringUkFromCirc(c), eu = api.ringEuFromCirc(c), jp = api.ringJpFromDiam(d);
    const us = d < 11630 - 101 ? 'Smaller than 0' : q > 80 ? 'Bigger than 20' : usName(q);
    const uk = c < 37500 - 312 ? 'Smaller than A' : c >= 69375 + 312 ? 'Bigger than Z½' : ukName(h);
    const japan = d < 13000 - 167 ? 'Smaller than 1' : String(jp);
    // Sizes around it, in US half sizes
    const mid = Math.round(q / 2) * 2, near = [];
    for (let k = mid - 4; k <= mid + 4; k += 2) {
      if (k < 0 || k > 80) continue;
      const dd = api.ringDiamFromUs(k), cc = api.ringCircFromDiam(dd);
      near.push([`${usName(k)}${k === q ? ' (yours)' : ''}`, ukName(api.ringUkFromCirc(cc)), String(api.ringEuFromCirc(cc)), String(api.ringJpFromDiam(dd)), `${mm(dd)} mm`, `${mm(cc)} mm`]);
    }
    const cal = loadCal(), dpx = cal ? Number(d) / 1000 * cal.ppm : 0;
    const circle = cal ? `<div class="ui-stack ui-stack--center wide"><p class="ui-label">At real size on your screen. Put your ring on the circle: it should sit on the line.</p>
        <svg width="${(dpx + 8).toFixed(1)}" height="${(dpx + 8).toFixed(1)}" viewBox="0 0 ${(dpx + 8).toFixed(2)} ${(dpx + 8).toFixed(2)}" role="img" aria-label="A circle ${mm(d)} mm across"><circle cx="${(dpx / 2 + 4).toFixed(2)}" cy="${(dpx / 2 + 4).toFixed(2)}" r="${(dpx / 2).toFixed(2)}" fill="none" stroke="currentColor" stroke-width="2"/></svg>
        <p class="meta">Not quite right? <a href="#tool=measure-ruler" data-tool="measure-ruler">Set up your screen size again</a>.</p></div>`
      : `<p class="meta">Want to see it at real size and check against a ring? <a href="#tool=measure-ruler" data-tool="measure-ruler">Set up your screen with a bank card</a> first.</p>`;
    return {
      headline: `US ${us} · UK ${uk} · EU ${eu}`,
      sub: 'Between two sizes? Choose the bigger one, especially for a wide band.',
      html: circle,
      rows: [['US and Canada', us], ['UK, Ireland, Australia, New Zealand', uk], ['Europe (EU and ISO)', String(eu)], ['Japan', japan],
        ['Across the inside', `${mm(d)} mm (${fmt(Number(d) / 25400, 2)} in)`], ['Around the inside', `${mm(c)} mm (${fmt(Number(c) / 25400, 2)} in)`]],
      table: { head: ['US', 'UK', 'EU', 'Japan', 'Across', 'Around'], rows: near },
    };
  },
});

// ══ Screen size ═══════════════════════════════════════════════
const ASPECTS = [['16:9', 'Widescreen 16:9 (most TVs and monitors)'], ['16:10', '16:10 (many laptops)'], ['3:2', '3:2 (Surface, some laptops)'], ['4:3', '4:3 (older screens, iPad)'], ['64:27', 'Ultra-wide 21:9'], ['auto', 'Work it out from the pixels']];
const gcd = (a, b) => b ? gcd(b, a % b) : a;
const devW = () => Math.round(screen.width * (devicePixelRatio || 1)), devH = () => Math.round(screen.height * (devicePixelRatio || 1));
tool({
  id: 'measure-screen', name: 'Work out a screen’s real size', help: 'Width and height from the size in inches, and how sharp it is', glyph: 'in', isNew: true,
  words: 'screen size calculator monitor tv dimensions diagonal inches aspect ratio width height ppi pixels per inch dpi pixel density display',
  verified: 'Tested with CleverLang: a 27-inch 16:9 screen is 597.7 × 336.2 mm, other known screens come out right, and on many random screens the width and height always make the diagonal you typed (Pythagoras), to the micrometre.',
  options: [
    { id: 'diag', label: 'Screen size, corner to corner', type: 'number', unit: 'inches', default: 27, min: 1, max: 1000 },
    { id: 'aspect', label: 'Shape', type: 'select', default: '16:9', choices: ASPECTS.map(([value, label]) => ({ value, label })) },
    { id: 'pw', label: 'Pixels across', type: 'number', default: 2560, min: 1, help: `Optional, for how sharp it is.${typeof screen !== 'undefined' && screen.width ? ` This screen is ${devW()} × ${devH()}.` : ''}` },
    { id: 'ph', label: 'Pixels down', type: 'number', default: 1440, min: 1 },
  ],
  run: async ({ options: o }) => {
    const help = (typeof screen !== 'undefined') ? ` This screen is ${devW()} × ${devH()} pixels.` : '';
    const api = await core(), diag = Number(o.diag);
    if (!(diag > 0)) throw new Error('Type the screen size in inches, measured from one corner to the opposite corner.');
    if (diag > 1000) throw new Error('Choose a screen smaller than 1,000 inches.');
    const dCin = Math.round(diag * 100);
    const pw = Math.round(Number(o.pw) || 0), ph = Math.round(Number(o.ph) || 0), hasPx = pw > 0 && ph > 0;
    if ((pw || ph) && (pw > 100000 || ph > 100000)) throw new Error('Choose fewer than 100,000 pixels each way.');
    let a, b;
    if (o.aspect === 'auto') {
      if (!hasPx) throw new Error('To work out the shape, type the pixels across and down.');
      const g = gcd(pw, ph); a = pw / g; b = ph / g;
    } else [a, b] = String(o.aspect || '16:9').split(':').map(Number);
    const w = Number(api.screenWidthUm(dCin, a, b)), h = Number(api.screenHeightUm(dCin, a, b));
    const cm = um => fmt(um / 10000, 1), inch = um => fmt(um / 25400, 1);
    const rows = [['Width', `${cm(w)} cm (${inch(w)} in)`], ['Height', `${cm(h)} cm (${inch(h)} in)`],
      ['Screen area', `${fmt(w * h / 1e8, 0)} cm² (${fmt(w * h / 25400 / 25400, 0)} sq in)`], ['Shape', o.aspect === 'auto' ? `${a}:${b}` : ASPECTS.find(x => x[0] === o.aspect)?.[1] || `${a}:${b}`]];
    let sub = 'The size of the picture, without the frame round it.';
    if (hasPx) {
      const ppi = api.screenPpi100(pw, ph, dCin) / 100;
      const sharp = ppi >= 250 ? 'Very sharp: like a good phone. You won’t see the dots.' : ppi >= 150 ? 'Sharp: like a good laptop. Hard to see the dots.' : ppi >= 90 ? 'Normal for a desk screen: fine from arm’s length.' : ppi >= 40 ? 'Soft up close: made to be seen from across a room, like a TV.' : 'Very soft: only right far away, like a big TV or projector.';
      rows.push(['Pixels per inch', `${fmt(ppi, 1)} (${fmt(ppi / 2.54, 1)} per cm)`], ['How sharp', sharp], ['Each pixel', `${fmt(25.4 / ppi, 3)} mm across`]);
      if (o.aspect !== 'auto' && Math.abs(pw / ph - a / b) > 0.02 * (a / b)) sub = `The pixels (${pw} × ${ph}) are a different shape from ${a}:${b}. Check the shape, or choose “Work it out from the pixels”.`;
    }
    // A picture of the shape (not to scale on screen: real-size drawing is in the ruler tool)
    const W = 320, H = Math.max(40, Math.round(W * h / w));
    const pic = `<svg viewBox="-24 -8 ${W + 48} ${H + 40}" width="${W + 48}" role="img" aria-label="The screen’s shape"><rect x="0" y="0" width="${W}" height="${H}" rx="4" fill="#F4F2EC" stroke="#141414" stroke-width="3"/>
      <line x1="0" y1="${H}" x2="${W}" y2="0" stroke="#141414" stroke-dasharray="6 6" stroke-width="1.5"/>
      <text x="${W / 2}" y="${H + 24}" text-anchor="middle" font-size="16" fill="#141414">${cm(w)} cm</text>
      <text x="-8" y="${H / 2}" text-anchor="middle" font-size="16" fill="#141414" transform="rotate(-90 -8 ${H / 2})">${cm(h)} cm</text>
      <text x="${W / 2}" y="${H / 2 - 8}" text-anchor="middle" font-size="18" font-weight="700" fill="#141414">${fmt(diag, diag % 1 ? 1 : 0)}″</text></svg>`;
    return { headline: `${cm(w)} × ${cm(h)} cm`, sub: sub + (hasPx ? '' : help), html: pic, rows };
  },
});

// ══ Ruler on the screen ═══════════════════════════════════════
const svgNS = 'http://www.w3.org/2000/svg';
function rulerSVG(width, ppm) {
  const W = Math.max(100, Math.floor(width)), H = 132, ppi = ppm * 25.4, t = [];
  const line = (x, y1, y2, w = 1) => t.push(`<line x1="${x.toFixed(2)}" y1="${y1}" x2="${x.toFixed(2)}" y2="${y2}" stroke="#141414" stroke-width="${w}"/>`);
  for (let i = 0; i * ppm <= W - 1; i++) {
    const x = 0.5 + i * ppm;
    line(x, 0, i % 10 === 0 ? 30 : i % 5 === 0 ? 22 : 13, i % 10 === 0 ? 1.5 : 1);
    if (i % 10 === 0 && i > 0 && x < W - 8) t.push(`<text x="${x.toFixed(2)}" y="48" text-anchor="middle" font-size="16" font-weight="700" fill="#141414">${i / 10}</text>`);
  }
  for (let i = 0; i * ppi / 16 <= W - 1; i++) {
    const x = 0.5 + i * ppi / 16;
    const len = i % 16 === 0 ? 30 : i % 8 === 0 ? 24 : i % 4 === 0 ? 18 : i % 2 === 0 ? 12 : 7;
    line(x, H, H - len, i % 16 === 0 ? 1.5 : 1);
    if (i % 16 === 0 && i > 0 && x < W - 8) t.push(`<text x="${x.toFixed(2)}" y="${H - 36}" text-anchor="middle" font-size="16" font-weight="700" fill="#141414">${i / 16}</text>`);
  }
  t.push(`<text x="6" y="48" font-size="14" fill="#141414">cm</text><text x="6" y="${H - 36}" font-size="14" fill="#141414">inches</text>`);
  return `<svg xmlns="${svgNS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="A ruler in centimetres and inches at real size"><rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>${t.join('')}</svg>`;
}

function rulerView(root, cal) {
  const how = cal.how === 'card' ? 'with a bank card' : 'from the screen size';
  root.innerHTML = `<div class="ui-stack ui-stack--tight wide" data-ruler-strip>${rulerSVG(root.clientWidth, cal.ppm)}</div>
    ${cal.same ? '' : '<div class="notice notice--bad"><span>This looks like a different screen from the one you set up. Check it again so the sizes are right.</span></div>'}
    <p class="meta">Hold something against the screen to measure it. 1 cm is ${fmt(cal.ppm * 10, 1)} dots on this screen, set ${esc(how)}.${matchMedia('(pointer: coarse)').matches ? ' Turn your phone sideways for a longer ruler.' : ''}</p>
    <div class="ui-row"><button type="button" class="btn btn--secondary press" data-recal>Check it again with a card</button></div>`;
  root.querySelector('[data-recal]').addEventListener('click', () => cardView(root));
  root.$redraw = () => { const s = root.querySelector('[data-ruler-strip]'); if (s) s.innerHTML = rulerSVG(root.clientWidth, cal.ppm); };
}

function cardView(root) {
  root.$redraw = null;
  const cal = loadCal();
  let px = cal ? CARD_W * cal.ppm : CARD_W * 96 / 25.4; // the card's long side in CSS pixels (a first guess: 96 dots an inch)
  root.innerHTML = `<p class="ui-big">Hold a bank card against the screen</p>
    <p>Any card that size works: a bank card, driving licence or library card. Hold it flat on the outline and make the outline exactly as big as the card.</p>
    <div class="ui-row wide" data-card-box></div>
    <div class="ui-row"><button type="button" class="btn btn--secondary btn--lg press" data-step="-1" aria-label="Make the outline smaller">− Smaller</button><button type="button" class="btn btn--secondary btn--lg press" data-step="1" aria-label="Make the outline bigger">+ Bigger</button></div>
    <p class="meta">Or drag the green dot. The arrow keys work too.</p>
    <button type="button" class="btn btn--primary btn--lg press" data-card-done>It matches: show the ruler</button>
    <details class="more wide"><summary>No card to hand? Use the screen size instead</summary><div class="more__body" data-own>
      <div class="field"><label for="msr-diag">Screen size, corner to corner (inches)</label><input id="msr-diag" type="number" inputmode="decimal" step="any" min="3" max="200" data-diag placeholder="For example 13.3">
      <span class="field__hint">It’s in the computer’s settings or on its box. Less exact than a card.</span></div>
      <button type="button" class="btn btn--secondary press" data-diag-go>Use this size</button><p class="ui-bad" data-diag-err hidden></p></div></details>`;
  const box = root.querySelector('[data-card-box]');
  const draw = () => {
    px = Math.min(1600, Math.max(120, px));
    const upright = box.clientWidth < px + 24, L = px, S = px * CARD_H / CARD_W, r = px * CARD_R / CARD_W;
    const w = upright ? S : L, h = upright ? L : S, hx = upright ? w / 2 : w, hy = upright ? h : h / 2;
    box.innerHTML = `<svg width="${(w + 34).toFixed(2)}" height="${(h + 34).toFixed(2)}" viewBox="-1 -1 ${(w + 34).toFixed(2)} ${(h + 34).toFixed(2)}" data-card tabindex="0" role="slider" aria-label="Card outline size" aria-valuenow="${Math.round(px)}" aria-valuemin="120" aria-valuemax="1600">
      <rect x="1" y="1" width="${(w - 2).toFixed(2)}" height="${(h - 2).toFixed(2)}" rx="${r.toFixed(2)}" fill="#F4F2EC" stroke="#141414" stroke-width="2"/>
      <text x="${w / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="middle" font-size="18" fill="#141414">Your card here</text>
      <circle cx="${hx}" cy="${hy}" r="15" fill="#A8D63C" stroke="#141414" stroke-width="2"/></svg>`;
    const svg = box.querySelector('svg');
    svg.addEventListener('pointerdown', e => {
      e.preventDefault(); try { svg.setPointerCapture(e.pointerId); } catch {}
      const start = upright ? e.clientY : e.clientX, from = px, up = upright;
      const move = ev => { px = from + ((up ? ev.clientY : ev.clientX) - start); redrawRect(); };
      const end = () => { svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', end); svg.removeEventListener('pointercancel', end); draw(); };
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    });
    // A finger dragging the outline must not scroll the page (no touch-action class in the design system: stop it here)
    for (const t of ['touchstart', 'touchmove']) svg.addEventListener(t, e => e.preventDefault(), { passive: false });
    svg.addEventListener('keydown', e => {
      const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!k) return;
      e.preventDefault(); px += k * (e.shiftKey ? 5 : 0.5); draw(); box.querySelector('svg').focus();
    });
  };
  // While dragging: move the rectangle without rebuilding (the pointer stays captured)
  const redrawRect = () => {
    px = Math.min(1600, Math.max(120, px));
    const svg = box.querySelector('svg'), upright = svg.getAttribute('height') > svg.getAttribute('width');
    const L = px, S = px * CARD_H / CARD_W, w = upright ? S : L, h = upright ? L : S;
    svg.setAttribute('width', (w + 34).toFixed(2)); svg.setAttribute('height', (h + 34).toFixed(2)); svg.setAttribute('viewBox', `-1 -1 ${(w + 34).toFixed(2)} ${(h + 34).toFixed(2)}`);
    const rect = svg.querySelector('rect'), c = svg.querySelector('circle'), t = svg.querySelector('text');
    rect.setAttribute('width', (w - 2).toFixed(2)); rect.setAttribute('height', (h - 2).toFixed(2)); rect.setAttribute('rx', (px * CARD_R / CARD_W).toFixed(2));
    c.setAttribute('cx', upright ? w / 2 : w); c.setAttribute('cy', upright ? h : h / 2); t.setAttribute('x', w / 2); t.setAttribute('y', h / 2);
    svg.setAttribute('aria-valuenow', Math.round(px));
  };
  draw();
  root.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { px += Number(b.dataset.step) * 0.5; redrawRect(); }));
  root.querySelector('[data-card-done]').addEventListener('click', async () => {
    const api = await core(), p = api.pxPerMmFromCard(Math.round(px * 100));
    saveCal(p, 'card'); rulerView(root, loadCal());
  });
  const useDiag = async () => {
    const err = root.querySelector('[data-diag-err]'), d = Number(String(root.querySelector('[data-diag]').value).replace(',', '.'));
    if (!(d >= 3 && d <= 200)) { err.textContent = 'Type the screen size in inches, from 3 to 200.'; err.hidden = false; return; }
    const api = await core(), p = api.pxPerMmFromDiagonal(screen.width, screen.height, Math.round(d * 100));
    if (!p) { err.textContent = 'That size didn’t work. Try a bank card instead.'; err.hidden = false; return; }
    saveCal(p, 'size'); rulerView(root, loadCal());
  };
  root.querySelector('[data-diag-go]').addEventListener('click', useDiag);
  root.querySelector('[data-diag]').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); useDiag(); } });
}
addEventListener('resize', () => { const r = document.querySelector('[data-ruler]'); r?.$redraw?.(); });

tool({
  id: 'measure-ruler', name: 'Use your screen as a ruler', help: 'A real-size ruler in centimetres and inches', glyph: 'cm', isNew: true,
  words: 'online ruler actual size real size screen ruler cm mm inches measure on screen calibrate credit card',
  verified: 'Tested with CleverLang on many random screens: the card outline and the ruler agree to a hundredth of a dot, so what you match is what you measure with.',
  about: 'Screens are all different sizes, so the ruler is set up once with a bank card: every bank card in the world is 85.60 mm wide. It is remembered on this device. Nothing is sent anywhere.',
  async run() {
    whenShown('[data-ruler]', root => { const cal = loadCal(); if (cal) rulerView(root, cal); else cardView(root); });
    return { html: '<div class="ui-stack ui-stack--center wide" data-ruler></div>' };
  },
});
